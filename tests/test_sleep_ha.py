"""Home Assistant tests of the sleep services and the Sleep State sensor.

These use real Home Assistant (the ``real_ha`` marker), so they run in the first pytest
process. The pure rules are tested in ``tests/unit/test_sleep.py``.
"""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from homeassistant.core import Context  # noqa: E402
from homeassistant.exceptions import ServiceValidationError  # noqa: E402
from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402

from custom_components.pawsistant.const import DOMAIN  # noqa: E402
from custom_components.pawsistant.store import PawsistantStore  # noqa: E402

TZ = "America/New_York"
STATE = "sensor.biscuit_sleep_state"


async def _setup(hass) -> MockConfigEntry:
    await hass.config.async_set_time_zone(TZ)
    hass.states.async_set("person.alex", "home", {"user_id": "user-alex", "friendly_name": "Alex"})
    entry = MockConfigEntry(domain=DOMAIN, data={"initial_dog": {"name": "Biscuit"}})
    entry.add_to_hass(hass)
    hass.config.components.add("http")
    hass.config.components.add("frontend")
    with patch("custom_components.pawsistant._ensure_frontend_registered", new=AsyncMock()):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    return entry


def _local(text: str) -> str:
    """An ISO time in the test time zone, from 'YYYY-MM-DD HH:MM'."""
    naive = dt_util.parse_datetime(text.replace(" ", "T"))
    return naive.replace(tzinfo=dt_util.get_default_time_zone()).isoformat()


async def _call(hass, service, data, context=None, response=False):
    return await hass.services.async_call(
        DOMAIN, service, {"dog": "Biscuit", **data}, blocking=True,
        context=context, return_response=response,
    )


async def _sleeps(entry) -> list[dict]:
    store = entry.runtime_data.store
    dog_id = store.get_dog_by_name("Biscuit")[0]
    return sorted(
        (e for e in await store.get_events(dog_id) if e["event_type"] == "sleep"),
        key=lambda e: e["timestamp"],
    )


@pytest.mark.asyncio
async def test_the_full_first_day(hass, enable_custom_integrations):
    """Asleep 9:15 PM, awake 6:00 AM, asleep 7:30 AM, awake 10:00 AM."""
    entry = await _setup(hass)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-30 21:15")})
    await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 06:00")})
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 07:30")})
    await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 10:00")})

    night, nap = await _sleeps(entry)
    assert (night["value"], night["sleep_kind"]) == (525, "night")  # 8h 45m
    assert (nap["value"], nap["sleep_kind"]) == (150, "nap")  # 2h 30m
    assert night["timestamp"] == _local("2026-12-30 21:15")
    assert nap["timestamp"] == _local("2026-12-31 07:30")
    assert hass.states.get(STATE).state == "awake"


@pytest.mark.asyncio
async def test_wake_up_refused_without_a_sleep_or_before_it(hass, enable_custom_integrations):
    entry = await _setup(hass)
    with pytest.raises(ServiceValidationError, match="not marked asleep"):
        await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 06:00")})

    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 07:30")})
    with pytest.raises(ServiceValidationError, match="after the start"):
        await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 07:00")})
    with pytest.raises(ServiceValidationError, match="after the start"):
        await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 07:30")})
    assert await _sleeps(entry) == []
    # The sleep in progress is still there.
    assert hass.states.get(STATE).state == "asleep"


@pytest.mark.asyncio
async def test_a_time_in_the_future_is_refused(hass, enable_custom_integrations):
    entry = await _setup(hass)
    future = (dt_util.now() + timedelta(minutes=5)).isoformat()
    with pytest.raises(ServiceValidationError, match="future"):
        await _call(hass, "start_sleep", {"timestamp": future})
    assert hass.states.get(STATE).state == "awake"

    await _call(hass, "start_sleep", {"timestamp": (dt_util.now() - timedelta(hours=1)).isoformat()})
    with pytest.raises(ServiceValidationError, match="future"):
        await _call(hass, "end_sleep", {"timestamp": future})
    assert await _sleeps(entry) == []
    # 30 seconds ahead is clock drift, and allowed.
    await _call(hass, "end_sleep", {"timestamp": (dt_util.now() + timedelta(seconds=30)).isoformat()})
    assert len(await _sleeps(entry)) == 1


@pytest.mark.asyncio
async def test_fell_asleep_again_replaces_the_start(hass, enable_custom_integrations):
    entry = await _setup(hass)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 13:00")})
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 13:20")})
    assert hass.states.get(STATE).attributes["sleeping_since"] == _local("2026-12-31 13:20")
    await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 14:00")})
    (nap,) = await _sleeps(entry)
    assert (nap["value"], nap["timestamp"]) == (40, _local("2026-12-31 13:20"))


@pytest.mark.asyncio
async def test_cancel_clears_the_sleep_and_logs_nothing(hass, enable_custom_integrations):
    entry = await _setup(hass)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 13:00")})
    assert hass.states.get(STATE).state == "asleep"
    await _call(hass, "cancel_sleep", {})
    assert hass.states.get(STATE).state == "awake"
    assert await _sleeps(entry) == []
    # A second cancel does nothing.
    await _call(hass, "cancel_sleep", {})


@pytest.mark.asyncio
async def test_the_person_who_started_the_sleep_logged_it(hass, enable_custom_integrations):
    entry = await _setup(hass)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 13:00")},
                context=Context(user_id="user-alex"))
    state = hass.states.get(STATE)
    assert state.state == "asleep"
    assert state.attributes["started_by_name"] == "Alex"
    assert state.attributes["pawsistant_sensor"] == "sleep_state"
    assert state.attributes["dog"] == "Biscuit"
    result = await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 14:00")},
                         context=Context(user_id="user-sam"), response=True)
    (nap,) = await _sleeps(entry)
    assert result == {"event_id": nap["id"]}
    assert nap["created_by"] == "user-alex"
    assert hass.states.get(STATE).attributes["awake_since"] == _local("2026-12-31 14:00")


@pytest.mark.asyncio
async def test_a_restart_keeps_the_sleep_in_progress(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 21:00")})
    # A new store reads the same files, as after a restart.
    store = PawsistantStore(hass)
    await store.load()
    dog_id = store.get_dog_by_name("Biscuit")[0]
    assert store.get_active_sleep(dog_id)["since"] == _local("2026-12-31 21:00")


@pytest.mark.asyncio
async def test_night_hours_are_a_setting(hass, enable_custom_integrations):
    entry = await _setup(hass)
    store = entry.runtime_data.store
    await store.set_night_hours(22, 6)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 21:00")})
    await _call(hass, "end_sleep", {"timestamp": _local("2026-12-31 21:45")})
    (sleep,) = await _sleeps(entry)
    assert sleep["sleep_kind"] == "nap"
    attrs = hass.states.get(STATE).attributes
    assert (attrs["night_start"], attrs["night_end"]) == (22, 6)


@pytest.mark.asyncio
async def test_a_logged_past_sleep_gets_its_kind(hass, enable_custom_integrations):
    """log_event for a sleep sets nap or night from the start, when none is given."""
    entry = await _setup(hass)
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 13:00")})
    for ts, value in (("2026-12-30 22:00", 480), ("2026-12-31 09:00", 45)):
        await hass.services.async_call(
            DOMAIN, "log_event",
            {"dog": "Biscuit", "event_type": "sleep", "timestamp": _local(ts), "value": value},
            blocking=True,
        )
    night, nap = await _sleeps(entry)
    assert (night["sleep_kind"], nap["sleep_kind"]) == ("night", "nap")
    # A past sleep does not touch the sleep in progress.
    assert hass.states.get(STATE).attributes["sleeping_since"] == _local("2026-12-31 13:00")
    # A kind that is given, or read from an old note, wins.
    await hass.services.async_call(
        DOMAIN, "log_event",
        {"dog": "Biscuit", "event_type": "sleep", "timestamp": _local("2026-12-29 10:00"),
         "value": 556, "note": "Night sleep 9h 16m, Alex"},
        blocking=True,
    )
    assert (await _sleeps(entry))[0]["sleep_kind"] == "night"


@pytest.mark.asyncio
async def test_removing_the_dog_drops_its_sleep(hass, enable_custom_integrations):
    entry = await _setup(hass)
    store = entry.runtime_data.store
    await _call(hass, "start_sleep", {"timestamp": _local("2026-12-31 13:00")})
    dog_id = store.get_dog_by_name("Biscuit")[0]
    await store.remove_dog(dog_id)
    assert store.get_active_sleeps() == {}


@pytest.mark.asyncio
async def test_unknown_dog_is_refused(hass, enable_custom_integrations):
    await _setup(hass)
    with pytest.raises(ServiceValidationError, match="not known"):
        await hass.services.async_call(DOMAIN, "start_sleep", {"dog": "Nobody"}, blocking=True)
