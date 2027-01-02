"""Home Assistant tests of the chart history (charts.py), with a real recorder database."""

from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from homeassistant.components.recorder import get_instance  # noqa: E402
from homeassistant.components.recorder.statistics import (  # noqa: E402
    statistics_during_period,
)
from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402
from pytest_homeassistant_custom_component.components.recorder.common import (  # noqa: E402
    async_wait_recording_done,
    do_adhoc_statistics,
)

from custom_components.pawsistant.const import DOMAIN  # noqa: E402

FOOD = "sensor.biscuit_daily_food_amount"
WEIGHT = "sensor.biscuit_weight"


@pytest.fixture(autouse=True)
def _no_frontend():
    with patch("custom_components.pawsistant._ensure_frontend_registered", new=AsyncMock()):
        yield


@pytest.fixture
def mock_recorder_before_hass(async_test_recorder):
    """Make the database before hass starts."""


async def _setup(hass) -> MockConfigEntry:
    await hass.config.async_set_time_zone("America/New_York")
    entry = MockConfigEntry(domain=DOMAIN, data={"initial_dog": {"name": "Biscuit"}})
    entry.add_to_hass(hass)
    hass.config.components.add("http")
    hass.config.components.add("frontend")
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _ago(days: int, hour: int = 12) -> datetime:
    day = dt_util.now().date() - timedelta(days=days)
    return dt_util.start_of_local_day(day) + timedelta(hours=hour)


async def _log(hass, event_type: str, value: float, when: datetime | None = None) -> str:
    data = {"dog": "Biscuit", "event_type": event_type, "value": value}
    if when:
        data["timestamp"] = when.isoformat()
    result = await hass.services.async_call(
        DOMAIN, "log_event", data, blocking=True, return_response=True
    )
    await hass.async_block_till_done()
    return result["event_id"]


async def _compile(hass) -> None:
    """Write the statistics of the last 5 minutes, as Home Assistant does."""
    await async_wait_recording_done(hass)
    now = dt_util.utcnow()
    start = now.replace(minute=now.minute - now.minute % 5, second=0, microsecond=0)
    do_adhoc_statistics(hass, start=start)
    await async_wait_recording_done(hass)


async def _days(hass, entity_id: str, kind: str) -> dict[int, float]:
    """Return the value of each past day as a graph shows it, keyed by the days ago.

    Today is left out. Home Assistant writes the hourly row of today only in the last 5 minutes
    of an hour, so a test that expects it, or expects none, depends on the clock.
    """
    await async_wait_recording_done(hass)
    found = await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, _ago(40), None, {entity_id}, "day", None, {kind}
    )
    today = dt_util.now().date()
    return {
        (today - dt_util.as_local(dt_util.utc_from_timestamp(row["start"])).date()).days:
            round(row[kind], 2)
        for row in found.get(entity_id, [])
        if row.get(kind) is not None and row["start"] < _ago(0, 0).timestamp()
    }


@pytest.mark.asyncio
async def test_food_of_earlier_days(recorder_mock, hass, enable_custom_integrations, caplog):
    entry = await _setup(hass)
    sync = entry.runtime_data.charts.sync
    await _log(hass, "food", 1.0)
    await _compile(hass)

    await _log(hass, "food", 2.0, _ago(2))
    meal = await _log(hass, "food", 1.5, _ago(5))
    await _log(hass, "food", 0.5, _ago(5, 18))
    await sync()
    assert await _days(hass, FOOD, "change") == {5: 2.0, 2: 2.0}

    await sync()  # A second run changes nothing.
    assert await _days(hass, FOOD, "change") == {5: 2.0, 2: 2.0}

    await hass.services.async_call(
        DOMAIN, "update_event", {"event_id": meal, "value": 3.0}, blocking=True
    )
    await sync()
    assert await _days(hass, FOOD, "change") == {5: 3.5, 2: 2.0}

    await hass.services.async_call(DOMAIN, "delete_event", {"event_id": meal}, blocking=True)
    await sync()
    assert await _days(hass, FOOD, "change") == {5: 0.5, 2: 2.0}
    assert "cannot correct" not in caplog.text
    assert "calling async_import_statistics" not in caplog.text


@pytest.mark.asyncio
async def test_today_goes_on_after_a_correction(recorder_mock, hass, enable_custom_integrations):
    """The sum of today must go on from the corrected sum, with no jump in the graph."""
    entry = await _setup(hass)
    await _compile(hass)
    await _log(hass, "food", 2.0, _ago(3))
    await entry.runtime_data.charts.sync()
    await async_wait_recording_done(hass)

    def latest():
        found = statistics_during_period(
            hass, _ago(0, 0), None, {FOOD}, "5minute", None, {"sum"}
        )
        return found[FOOD][-1]["sum"]

    assert await get_instance(hass).async_add_executor_job(latest) == pytest.approx(2.0)


@pytest.mark.asyncio
async def test_weight_of_earlier_days(recorder_mock, hass, enable_custom_integrations, caplog):
    entry = await _setup(hass)
    sync = entry.runtime_data.charts.sync
    await _log(hass, "weight", 30.0)
    await _compile(hass)
    old = await _log(hass, "weight", 25.0, _ago(4))
    await _log(hass, "weight", 27.0, _ago(2))
    await sync()
    assert await _days(hass, WEIGHT, "mean") == {4: 25.0, 3: 25.0, 2: 27.0, 1: 27.0}
    assert hass.states.get(WEIGHT).state == "30.0"

    await hass.services.async_call(DOMAIN, "delete_event", {"event_id": old}, blocking=True)
    await sync()
    assert await _days(hass, WEIGHT, "mean") == {2: 27.0, 1: 27.0}
    assert "cannot correct" not in caplog.text
    assert "calling async_import_statistics" not in caplog.text


@pytest.mark.asyncio
async def test_no_statistic_is_made(recorder_mock, hass, enable_custom_integrations):
    """A sensor that Home Assistant does not record gets no history."""
    entry = await _setup(hass)
    await _log(hass, "food", 2.0, _ago(3))
    await entry.runtime_data.charts.sync()
    assert await _days(hass, FOOD, "change") == {}


@pytest.mark.asyncio
async def test_looks_again_for_a_new_statistic(recorder_mock, hass, enable_custom_integrations):
    """Home Assistant makes the statistic some minutes after the sensor."""
    entry = await _setup(hass)
    charts = entry.runtime_data.charts
    await _log(hass, "food", 2.0, _ago(3))
    await charts.sync()
    await _compile(hass)
    entry.runtime_data.async_update_listeners()
    assert charts._timer is not None
    charts.stop()
    await charts.sync()
    assert await _days(hass, FOOD, "change") == {3: 2.0}
    await charts.sync()
    charts._timer = None
    entry.runtime_data.async_update_listeners()
    assert charts._timer is None  # It does not look again for ever.


@pytest.mark.asyncio
async def test_works_with_no_recorder(hass, enable_custom_integrations):
    entry = await _setup(hass)
    await _log(hass, "food", 2.0, _ago(3))
    assert entry.runtime_data.charts._timer is None
