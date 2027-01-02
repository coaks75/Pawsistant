"""Keep the chart history of Home Assistant equal to the events.

The long-term statistics of a sensor show what the sensor was, hour by hour. A meal that is
logged for yesterday does not change them, so the graph of yesterday stays wrong. After each
change of an event, and once a day, this module corrects the days before today. The rules are
in chart_math.py.

It uses only the functions that Home Assistant has for this: an import of hourly rows, and a
change of the sum from a time on. It creates no statistic. If Home Assistant records none for
a sensor, there is nothing to correct.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import DurationConverter, MassConverter

from . import chart_math, totals
from .const import DOMAIN

if TYPE_CHECKING:
    from .coordinator import PawsistantCoordinator

_LOGGER = logging.getLogger(__name__)

# A few seconds after a change, so that an import of many events gives 1 correction.
DELAY = 5
# Home Assistant writes the last hour of a day just after midnight. Wait for it.
SAFE_AFTER_MIDNIGHT = timedelta(minutes=15)
# Home Assistant makes the statistic of a new sensor within 5 minutes. Look again this often, at
# the refresh of the coordinator. A sensor that the user does not record never gets one.
MAX_TRIES = 3
EPOCH = datetime(1970, 1, 1, tzinfo=dt_util.UTC)

WEIGHT = "weight"
# The sensor of each total: the event type and the unit of totals.totals_by_day.
SUMS = {
    "daily_food_amount": ("food", "cups"),
    "daily_walk_minutes": ("walk", "min"),
    "daily_sleep_hours": ("sleep", "h"),
}
CONVERTERS = {"lb": MassConverter, "min": DurationConverter, "h": DurationConverter}


def _factor(native: str, unit: str | None) -> float | None:
    """Return the factor from the unit of the events to the unit of the statistic."""
    if unit == native:
        return 1.0
    converter = CONVERTERS.get(native)
    if converter is None or unit not in converter.VALID_UNITS:
        return None
    return converter.convert(1.0, native, unit)


class ChartHistory:
    """Correct the statistics of the weight, food, walk and sleep sensors."""

    def __init__(self, hass: HomeAssistant, coordinator: PawsistantCoordinator) -> None:
        self._hass = hass
        self._coordinator = coordinator
        self._unsubs: list[CALLBACK_TYPE] = []
        self._timer: CALLBACK_TYPE | None = None
        self._lock = asyncio.Lock()
        # The events and the day of the last correction.
        self._done: tuple[int, date] | None = None
        self._tries = 0
        # A sensor had no statistic yet.
        self._again = False

    @callback
    def start(self) -> None:
        """Correct the history now, and after each change. Needs the recorder."""
        if "recorder" not in self._hass.config.components:
            return
        self._unsubs.append(async_at_started(self._hass, self._started))

    @callback
    def stop(self) -> None:
        if self._timer:
            self._timer()
            self._timer = None
        while self._unsubs:
            self._unsubs.pop()()

    @callback
    def _started(self, _hass: HomeAssistant) -> None:
        self._unsubs.append(self._coordinator.async_add_listener(self._changed))
        self._changed()

    def _state(self) -> tuple[int, date]:
        return self._coordinator.store.revision, dt_util.now().date()

    @callback
    def _changed(self) -> None:
        """Plan a correction if the events or the day changed."""
        if self._timer or (self._done == self._state() and not self._again):
            return
        now = dt_util.now()
        safe = dt_util.start_of_local_day() + SAFE_AFTER_MIDNIGHT
        delay = max(DELAY, (safe - now).total_seconds())
        self._timer = async_call_later(self._hass, delay, self._on_timer)

    async def _on_timer(self, _now: Any) -> None:
        self._timer = None
        await self.sync()

    async def sync(self) -> None:
        """Correct each sensor of each pet. A problem with 1 sensor does not stop the next."""
        async with self._lock:
            # Before the work: an event that comes during the work needs a new correction.
            if self._done != self._state():
                self._tries = 0
            self._done = self._state()
            waiting = False
            for dog_id in list(self._coordinator.store.get_dogs()):
                events = await self._coordinator.store.get_all_events(dog_id)
                for key in (*SUMS, WEIGHT):
                    try:
                        waiting |= not await self._sync_sensor(dog_id, key, events)
                    except Exception:  # noqa: BLE001 - a graph must not stop the integration
                        _LOGGER.exception("Pawsistant: cannot correct the history of %s", key)
            self._tries += 1
            self._again = waiting and self._tries < MAX_TRIES

    async def _sync_sensor(self, dog_id: str, key: str, events: list[dict[str, Any]]) -> bool:
        """Correct 1 sensor. Return False if Home Assistant has no statistic of it yet."""
        from homeassistant.components.recorder import get_instance
        from homeassistant.components.recorder.statistics import get_metadata

        entity_id = er.async_get(self._hass).async_get_entity_id(
            "sensor", DOMAIN, f"pawsistant_{dog_id}_{key}"
        )
        if entity_id is None:
            return True
        recorder = get_instance(self._hass)
        # Everything that waits must be in the database before the read.
        await recorder.async_block_till_done()
        found = await recorder.async_add_executor_job(
            lambda: get_metadata(self._hass, statistic_ids={entity_id})
        )
        if entity_id not in found:
            return False
        metadata = dict(found[entity_id][1])
        unit = metadata["unit_of_measurement"]
        factor = _factor("lb" if key == WEIGHT else SUMS[key][1], unit)
        if factor is None:
            return True
        tz = dt_util.get_default_time_zone()
        if key == WEIGHT:
            weights = [(when, value * factor) for when, value in totals.weights(events, tz)]
            first = weights[0][0].date() if weights else None
        else:
            wanted = {
                day: (amount * factor, last)
                for day, (amount, last) in totals.totals_by_day(events, SUMS[key][0], tz).items()
            }
            first = min(wanted, default=None)
        today = dt_util.now().date()
        first = await self._first_day(dog_id, key, first, today)
        if first is None or first > today:
            return True
        rows = await recorder.async_add_executor_job(self._read, entity_id, unit, key)
        if key == WEIGHT:
            changed = self._write_means(metadata, rows, weights, first, today)
        else:
            changed = self._write_sums(metadata, rows, wanted, first, today)
        if changed:
            await recorder.async_block_till_done()
            _LOGGER.info("Pawsistant: corrected the history of %s (%d changes)", entity_id, changed)
        return True

    async def _first_day(
        self, dog_id: str, key: str, first: date | None, today: date
    ) -> date | None:
        """Return the first day to correct, and keep it.

        The days before the first event can have the history of an older install, so they stay.
        If the first event is deleted or moved later, the days from the old first day still
        need a correction. That is why the store keeps the day.
        """
        store = self._coordinator.store
        known = store.get_chart_start(dog_id, key)
        days = [day for day in (first, known) if day is not None]
        if not days:
            return None
        start = min(days)
        if start != known:
            await store.set_chart_start(dog_id, key, start)
        if key != WEIGHT:
            # The store deletes old events. Their days must keep their total.
            start = max(start, today - timedelta(days=store.retention_days - 1))
        return start

    def _read(self, entity_id: str, unit: str | None, key: str) -> list[tuple[datetime, Any]]:
        """Read all hourly rows. Runs in the executor of the recorder."""
        from homeassistant.components.recorder.statistics import statistics_during_period

        kind = "mean" if key == WEIGHT else "sum"
        units = {"mass": unit, "duration": unit} if unit else None
        found = statistics_during_period(
            self._hass, EPOCH, None, {entity_id}, "hour", units, {kind}
        )
        rows = [
            (dt_util.utc_from_timestamp(row["start"]), row.get(kind))
            for row in found.get(entity_id, [])
        ]
        return rows if key == WEIGHT else [row for row in rows if row[1] is not None]

    def _write_sums(self, metadata, rows, wanted, first, today) -> int:
        from homeassistant.components.recorder import get_instance
        from homeassistant.components.recorder.statistics import async_import_statistics

        plan = chart_math.plan_sums(rows, wanted, first, today, dt_util.start_of_local_day)
        if plan.rows:
            async_import_statistics(
                self._hass,
                metadata,
                [
                    {
                        "start": start,
                        "sum": total,
                        "state": amount,
                        "last_reset": dt_util.start_of_local_day(dt_util.as_local(start)),
                    }
                    for start, total, amount in plan.rows
                ],
            )
        for start, amount in plan.steps:
            get_instance(self._hass).async_adjust_statistics(
                metadata["statistic_id"], start, amount, metadata["unit_of_measurement"]
            )
        return len(plan.rows) + len(plan.steps)

    def _write_means(self, metadata, rows, weights, first, today) -> int:
        from homeassistant.components.recorder.statistics import async_import_statistics

        changes = chart_math.plan_means(rows, weights, first, today, dt_util.start_of_local_day)
        if changes:
            async_import_statistics(
                self._hass,
                metadata,
                [
                    {"start": row.start, "mean": row.mean, "min": row.low, "max": row.high}
                    for row in changes
                ],
            )
        return len(changes)
