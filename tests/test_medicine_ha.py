"""Home Assistant tests of the medicine services and the Medicine Next Due sensor.

These use real Home Assistant (the ``real_ha`` marker), so they run in the first pytest
process. The pure rules are tested in ``tests/unit/test_medicines.py``.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from freezegun.api import freeze_time  # noqa: E402
from homeassistant.exceptions import ServiceValidationError  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402

from custom_components.pawsistant.const import DOMAIN  # noqa: E402

TZ = "America/New_York"
DUE = "sensor.biscuit_medicine_next_due"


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


async def _call(hass, service, data, response=False):
    return await hass.services.async_call(
        DOMAIN, service, data, blocking=True, return_response=response
    )


async def _add(hass, name="Heartworm", repeat="monthly") -> str:
    result = await _call(
        hass, "add_medicine", {"dog": "Biscuit", "name": name, "repeat": repeat}, response=True
    )
    return result["medicine_id"]


async def _dose(hass, medicine, timestamp):
    await _call(
        hass,
        "log_event",
        {"dog": "Biscuit", "event_type": "medicine", "medicine": medicine, "timestamp": timestamp},
    )


@pytest.mark.asyncio
async def test_monthly_due_and_overdue(hass, enable_custom_integrations):
    with freeze_time("2027-01-13T15:00:00+00:00"):
        entry = await _setup(hass)
        med_id = await _add(hass)
        state = hass.states.get(DUE)
        assert state.state == "unknown"
        assert state.attributes["medicines"][0]["name"] == "Heartworm"

        await _dose(hass, "heartworm", "2026-12-12T04:00:00+00:00")
        await hass.async_block_till_done()
        state = hass.states.get(DUE)
        assert state.state == "2027-01-11"
        item = state.attributes["medicines"][0]
        assert item["id"] == med_id and item["days_left"] == -2
        assert state.attributes["pawsistant_sensor"] == "medicines"

        store = entry.runtime_data.store
        dog_id = store.get_dog_by_name("Biscuit")[0]
        events = [e for e in await store.get_events(dog_id) if e["event_type"] == "medicine"]
        assert events[0]["medicine_id"] == med_id
        last = hass.states.get("sensor.biscuit_most_recent_medicine")
        assert last.attributes["medicine"] == "Heartworm"
        assert last.attributes["medicine_id"] == med_id


@pytest.mark.asyncio
async def test_the_earliest_due_day_is_the_state(hass, enable_custom_integrations):
    with freeze_time("2027-01-02T15:00:00+00:00"):
        await _setup(hass)
        await _add(hass, "Heartworm", "monthly")
        await _add(hass, "Ear drops", "weekly")
        await _add(hass, "Antibiotic", "once")
        await _dose(hass, "Heartworm", "2026-12-20T15:00:00+00:00")
        await _dose(hass, "Ear drops", "2026-12-30T15:00:00+00:00")
        await _dose(hass, "Antibiotic", "2027-01-01T15:00:00+00:00")
        await hass.async_block_till_done()
        assert hass.states.get(DUE).state == "2027-01-06"


@pytest.mark.asyncio
async def test_unknown_medicine_is_refused(hass, enable_custom_integrations):
    await _setup(hass)
    with pytest.raises(ServiceValidationError):
        await _dose(hass, "Nothing", "2026-12-20T15:00:00+00:00")


@pytest.mark.asyncio
async def test_duplicate_name_is_refused(hass, enable_custom_integrations):
    await _setup(hass)
    await _add(hass)
    with pytest.raises(ServiceValidationError):
        await _add(hass, " HEARTWORM ")


@pytest.mark.asyncio
async def test_rename_reschedule_and_remove(hass, enable_custom_integrations):
    with freeze_time("2027-01-02T15:00:00+00:00"):
        entry = await _setup(hass)
        med_id = await _add(hass)
        await _dose(hass, med_id, "2026-12-20T15:00:00+00:00")
        await _call(hass, "update_medicine", {"medicine_id": med_id, "name": "3-in-1", "repeat": "quarterly"})
        await hass.async_block_till_done()
        assert hass.states.get(DUE).state == "2027-03-20"

        await _call(hass, "remove_medicine", {"medicine_id": med_id})
        await hass.async_block_till_done()
        assert hass.states.get(DUE).attributes["medicines"] == []
        # The past dose keeps the name.
        assert entry.runtime_data.store.medicine_names()[med_id] == "3-in-1"
        # A new medicine can take the removed name.
        await _add(hass, "3-in-1")


@pytest.mark.asyncio
async def test_update_event_links_an_old_dose(hass, enable_custom_integrations):
    entry = await _setup(hass)
    med_id = await _add(hass)
    await _call(
        hass, "log_event",
        {"dog": "Biscuit", "event_type": "medicine", "timestamp": "2026-12-11T23:00:00+00:00"},
    )
    store = entry.runtime_data.store
    dog_id = store.get_dog_by_name("Biscuit")[0]
    event = next(e for e in await store.get_events(dog_id) if e["event_type"] == "medicine")
    assert "medicine_id" not in event

    await _call(hass, "update_event", {"event_id": event["id"], "medicine": "Heartworm"})
    assert (await store.get_event(event["id"]))["medicine_id"] == med_id
    await _call(hass, "update_event", {"event_id": event["id"], "medicine": ""})
    assert "medicine_id" not in await store.get_event(event["id"])


@pytest.mark.asyncio
async def test_rows_carry_the_name(hass, enable_custom_integrations):
    with freeze_time("2026-12-20T20:00:00+00:00"):
        await _setup(hass)
        await _add(hass)
        await _dose(hass, "Heartworm", "2026-12-20T15:00:00+00:00")
        await hass.async_block_till_done()
        rows = [
            r for r in hass.states.get("sensor.biscuit_recent_timeline").attributes["events"]
            if r["type"] == "medicine"
        ]
        assert rows[0]["medicine"] == "Heartworm"
        assert rows[0]["medicine_id"]


@pytest.mark.asyncio
async def test_export_and_import_keep_medicines(hass, enable_custom_integrations):
    entry = await _setup(hass)
    med_id = await _add(hass)
    await _dose(hass, "Heartworm", "2026-12-20T15:00:00+00:00")
    export = await _call(hass, "export_data", {}, response=True)
    assert export["data"]["medicines"][0]["id"] == med_id

    store = entry.runtime_data.store
    await store.update_medicine(med_id, name="Changed")
    result = await _call(hass, "import_data", {"document": export}, response=True)
    assert result
    assert store.get_medicines()[med_id]["name"] == "Heartworm"
