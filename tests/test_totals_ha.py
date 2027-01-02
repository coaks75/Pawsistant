"""Home Assistant tests of the sensors that add up the events of today.

These use real Home Assistant (the ``real_ha`` marker), so they run in the first pytest
process. The pure rules are tested in ``tests/unit/test_totals.py``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from freezegun.api import freeze_time  # noqa: E402
from pytest_homeassistant_custom_component.common import (  # noqa: E402
    MockConfigEntry,
    async_fire_time_changed,
)

from custom_components.pawsistant.const import DOMAIN  # noqa: E402

TZ = "America/New_York"
FOOD = "sensor.biscuit_daily_food_amount"
WALK = "sensor.biscuit_daily_walk_minutes"
SLEEP = "sensor.biscuit_daily_sleep_hours"


async def _setup(hass) -> MockConfigEntry:
    await hass.config.async_set_time_zone(TZ)
    entry = MockConfigEntry(domain=DOMAIN, data={"initial_dog": {"name": "Biscuit"}})
    entry.add_to_hass(hass)
    hass.config.components.add("http")
    hass.config.components.add("frontend")
    with patch("custom_components.pawsistant._ensure_frontend_registered", new=AsyncMock()):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    return entry


async def _log(hass, event_type, timestamp, **data) -> None:
    await hass.services.async_call(
        DOMAIN,
        "log_event",
        {"dog": "Biscuit", "event_type": event_type, "timestamp": timestamp, **data},
        blocking=True,
    )
    await hass.async_block_till_done()


@pytest.mark.asyncio
async def test_empty_day(hass, enable_custom_integrations):
    with freeze_time("2027-01-13T20:00:00+00:00"):
        await _setup(hass)
        for entity, detail in ((FOOD, "meals"), (WALK, "walks"), (SLEEP, "naps")):
            state = hass.states.get(entity)
            assert float(state.state) == 0
            assert state.attributes[detail] == 0
            assert state.attributes["state_class"] == "total"
            # Local midnight in New York.
            assert state.attributes["last_reset"] == "2027-01-13T00:00:00-05:00"


@pytest.mark.asyncio
async def test_totals_follow_the_events(hass, enable_custom_integrations):
    with freeze_time("2027-01-13T20:00:00+00:00"):
        entry = await _setup(hass)
        await _log(hass, "food", "2027-01-13T13:00:00+00:00", value=0.75)
        await _log(hass, "food", "2027-01-13T17:00:00+00:00", value=0.75)
        await _log(hass, "walk", "2027-01-13T15:00:00+00:00", value=21)
        # A late log for yesterday counts yesterday.
        await _log(hass, "food", "2027-01-12T17:00:00+00:00", value=2)
        await _log(hass, "sleep", "2027-01-13T02:15:00+00:00", value=525, sleep_kind="night")
        await _log(hass, "sleep", "2027-01-13T12:30:00+00:00", value=150, sleep_kind="nap")

        food = hass.states.get(FOOD)
        assert (food.state, food.attributes["meals"]) == ("1.5", 2)
        assert food.attributes["days"][1] == {"date": "2027-01-12", "cups": 2.0, "meals": 1}
        assert food.attributes["pawsistant_sensor"] == "daily_food_amount"
        walk = hass.states.get(WALK)
        assert (walk.state, walk.attributes["walks"]) == ("21", 1)
        sleep = hass.states.get(SLEEP)
        assert (sleep.state, sleep.attributes["naps"]) == ("11.2", 1)

        # A delete takes the amount out again.
        store = entry.runtime_data.store
        dog_id = store.get_dog_by_name("Biscuit")[0]
        walk_id = next(e["id"] for e in await store.get_events(dog_id) if e["event_type"] == "walk")
        await hass.services.async_call(DOMAIN, "delete_event", {"event_id": walk_id}, blocking=True)
        await hass.async_block_till_done()
        assert hass.states.get(WALK).state == "0"


@pytest.mark.asyncio
async def test_totals_start_again_at_midnight(hass, enable_custom_integrations):
    with freeze_time("2027-01-14T04:58:00+00:00") as clock:
        await _setup(hass)
        await _log(hass, "walk", "2027-01-13T15:00:00+00:00", value=21)
        assert hass.states.get(WALK).state == "21"

        midnight = datetime(2027, 1, 14, 5, 0, 0, 500000, tzinfo=timezone.utc)
        clock.move_to(midnight)
        async_fire_time_changed(hass, midnight)
        await hass.async_block_till_done()
        state = hass.states.get(WALK)
        assert state.state == "0"
        assert state.attributes["last_reset"] == "2027-01-14T00:00:00-05:00"
