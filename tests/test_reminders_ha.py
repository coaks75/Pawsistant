"""Home Assistant tests of the medicine reminders on phones (reminders.py)."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from freezegun.api import freeze_time  # noqa: E402
from homeassistant.core import Context  # noqa: E402
from homeassistant.data_entry_flow import FlowResultType  # noqa: E402
from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import (  # noqa: E402
    MockConfigEntry,
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.pawsistant.const import DOMAIN  # noqa: E402

PHONES = ["mobile_app_phone_a", "mobile_app_phone_b"]
TAP = "mobile_app_notification_action"


@pytest.fixture(autouse=True)
def _no_frontend():
    with patch("custom_components.pawsistant._ensure_frontend_registered", new=AsyncMock()):
        yield


async def _setup(hass) -> MockConfigEntry:
    await hass.config.async_set_time_zone("America/New_York")
    entry = MockConfigEntry(domain=DOMAIN, data={"initial_dog": {"name": "Biscuit"}})
    entry.add_to_hass(hass)
    hass.config.components.add("http")
    hass.config.components.add("frontend")
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _medicine(hass, repeat="monthly", dose="2026-12-11T20:00:00+00:00") -> str:
    result = await hass.services.async_call(
        DOMAIN, "add_medicine", {"dog": "Biscuit", "name": "Heartworm", "repeat": repeat},
        blocking=True, return_response=True,
    )
    if dose:
        await hass.services.async_call(
            DOMAIN, "log_event",
            {"dog": "Biscuit", "event_type": "medicine", "medicine": "Heartworm", "timestamp": dose},
            blocking=True,
        )
    return result["medicine_id"]


async def _doses(entry) -> list[dict]:
    store = entry.runtime_data.store
    events = await store.get_events(store.get_dog_by_name("Biscuit")[0])
    return [e for e in events if e["event_type"] == "medicine"]


async def _tick(hass, when: str) -> None:
    async_fire_time_changed(hass, dt_util.parse_datetime(when))
    await hass.async_block_till_done()


@pytest.mark.asyncio
async def test_reminds_each_day_until_given(hass, enable_custom_integrations, hass_admin_user):
    with freeze_time("2027-01-10T13:00:00+00:00") as clock:
        calls = [async_mock_service(hass, "notify", phone) for phone in PHONES]
        entry = await _setup(hass)
        med_id = await _medicine(hass)
        await entry.runtime_data.store.set_reminders(phones=PHONES, time="09:00", path="/dog/home")
        entry.runtime_data.reminders.schedule()

        clock.move_to("2027-01-10T14:00:00+00:00")
        await _tick(hass, "2027-01-10T14:00:00+00:00")
        assert [len(c) for c in calls] == [0, 0]  # The day before the due day.

        clock.move_to("2027-01-11T14:00:00+00:00")
        await _tick(hass, "2027-01-11T14:00:00+00:00")
        assert [len(c) for c in calls] == [1, 1]
        sent = calls[0][0].data
        assert sent["title"] == "Biscuit: Heartworm"
        assert sent["message"] == "Due today. Last dose: December 11."
        assert sent["data"]["url"] == sent["data"]["clickAction"] == "/dog/home"
        [button] = sent["data"]["actions"]
        assert button["title"] == "Given"

        clock.move_to("2027-01-12T14:00:00+00:00")
        await _tick(hass, "2027-01-12T14:00:00+00:00")
        assert calls[1][1].data["message"] == "Was due on January 11. Last dose: December 11."
        assert calls[1][1].data["data"]["tag"] == sent["data"]["tag"]

        # Both people tap: 1 dose, for the person who was first, at the time of the tap.
        for user_id in (hass_admin_user.id, "another-user"):
            hass.bus.async_fire(
                TAP, {"action": button["action"]}, context=Context(user_id=user_id)
            )
        await hass.async_block_till_done()
        doses = await _doses(entry)
        assert len(doses) == 2
        newest = max(doses, key=lambda e: e["timestamp"])
        assert newest["medicine_id"] == med_id
        assert newest["created_by"] == hass_admin_user.id
        assert dt_util.parse_datetime(newest["timestamp"]) == dt_util.utcnow()
        # The notification goes away on both phones.
        for phone in calls:
            assert phone[-1].data["message"] == "clear_notification"
            assert phone[-1].data["data"]["tag"] == sent["data"]["tag"]

        count = len(calls[0])
        clock.move_to("2027-01-13T14:00:00+00:00")
        await _tick(hass, "2027-01-13T14:00:00+00:00")
        assert len(calls[0]) == count


@pytest.mark.asyncio
async def test_no_reminder_without_a_due_day(hass, enable_custom_integrations):
    with freeze_time("2027-01-11T14:00:00+00:00"):
        calls = async_mock_service(hass, "notify", PHONES[0])
        entry = await _setup(hass)
        await entry.runtime_data.store.set_reminders(phones=PHONES[:1])
        await _medicine(hass, repeat="once")
        await entry.runtime_data.reminders.send_due()
        assert calls == []


@pytest.mark.asyncio
async def test_a_phone_that_is_gone_does_not_stop_the_other(
    hass, enable_custom_integrations, caplog
):
    with freeze_time("2027-01-11T14:00:00+00:00"):
        calls = async_mock_service(hass, "notify", PHONES[1])
        entry = await _setup(hass)
        await entry.runtime_data.store.set_reminders(phones=PHONES)
        await _medicine(hass)
        await entry.runtime_data.reminders.send_due()
        assert len(calls) == 1
        assert f"did not reach notify.{PHONES[0]}" in caplog.text


@pytest.mark.asyncio
async def test_sends_after_a_restart_past_the_time(hass, enable_custom_integrations):
    with freeze_time("2027-01-11T16:00:00+00:00"):
        calls = async_mock_service(hass, "notify", PHONES[0])
        entry = await _setup(hass)
        await _medicine(hass)
        store = entry.runtime_data.store
        await store.set_reminders(phones=PHONES[:1], last_sent="2027-01-10")
        for _ in range(2):  # The second start of the same day sends nothing.
            await hass.config_entries.async_reload(entry.entry_id)
            await hass.async_block_till_done()
        assert len(calls) == 1


@pytest.mark.asyncio
async def test_options_flow(hass, enable_custom_integrations):
    calls = async_mock_service(hass, "notify", PHONES[0])
    async_mock_service(hass, "notify", "persistent_notification")
    entry = await _setup(hass)
    flow = hass.config_entries.options

    async def submit(**data):
        result = await flow.async_init(entry.entry_id)
        result = await flow.async_configure(
            result["flow_id"], {"action": "medicine_reminders"}
        )
        assert result["step_id"] == "medicine_reminders"
        return await flow.async_configure(
            result["flow_id"], {"phones": [], "time": "09:00:00", **data}
        )

    assert (await submit(path="http://x"))["errors"] == {"path": "invalid_path"}
    assert (await submit(path="//x"))["errors"] == {"path": "invalid_path"}
    assert (await submit(send_test=True))["errors"] == {"phones": "phone_required"}
    result = await submit(
        phones=PHONES[:1], time="08:30:00", path="/dog/home", send_test=True
    )
    assert result["type"] == FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.runtime_data.store.get_reminders() == {
        "phones": PHONES[:1], "time": "08:30", "path": "/dog/home", "last_sent": None,
    }
    assert len(calls) == 1 and "test" in calls[0].data["message"]
