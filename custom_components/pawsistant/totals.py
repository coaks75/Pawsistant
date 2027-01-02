"""The totals of a day: food, walks and sleep.

* Food: the ``value`` of a food event is the cups eaten. ``0`` means that the pet did not
  eat, so it is not a meal. A food event with no amount is a meal of unknown size.
* Walks: the ``value`` of a walk event is its length in minutes.
* Sleep: the ``value`` of a sleep event is its length in minutes. A sleep counts on the day
  of the wake-up, so the sleep of last night is in the total of today. A sleep with no
  length has no known wake-up, so it does not count.

An event counts on the day of its own timestamp, in the time zone of Home Assistant. The
time of the log does not matter.

This module is pure. It imports no Home Assistant code, so the unit tests can load it
alone.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta, tzinfo
from typing import Any

from .sleep import parse_time, sleep_kind_for

# The days in the ``days`` attribute of the food sensor, today included.
FOOD_DAYS = 7


def _amount(event: Mapping[str, Any]) -> float | None:
    """Return the value of *event* as a number that is not negative, or None."""
    value = event.get("value")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) and value >= 0 else None


def _of_type(
    events: Iterable[Mapping[str, Any]], event_type: str, tz: tzinfo
) -> Iterable[tuple[datetime, float | None]]:
    """Give the local start time and the amount of each event of a type."""
    for event in events:
        if event.get("event_type") != event_type:
            continue
        start = parse_time(event.get("timestamp"), tz)
        if start is not None:
            yield start.astimezone(tz), _amount(event)


def _sleep_end(start: datetime, minutes: float, tz: tzinfo) -> datetime:
    """Return the wake-up. Absolute time, so a clock change does not move it."""
    return datetime.fromtimestamp(start.timestamp() + minutes * 60, tz)


def totals_by_day(
    events: Iterable[Mapping[str, Any]], event_type: str, tz: tzinfo
) -> dict[date, tuple[float, datetime]]:
    """Return the total and the time of the last event of each day that has an event.

    The unit and the rounding are those of the sensor: cups for food, minutes for walks and
    hours for sleep.
    """
    days: dict[date, tuple[float, datetime]] = {}
    for when, amount in _of_type(events, event_type, tz):
        if event_type == "sleep":
            if not amount:
                continue
            when = _sleep_end(when, amount, tz)
        total, last = days.get(when.date(), (0.0, when))
        days[when.date()] = (total + (amount or 0.0), max(last, when))
    rounded = {
        "food": lambda total: round(total, 2),
        "walk": round,
        "sleep": lambda total: round(total / 60, 1),
    }[event_type]
    return {day: (float(rounded(total)), last) for day, (total, last) in days.items()}


def weights(events: Iterable[Mapping[str, Any]], tz: tzinfo) -> list[tuple[datetime, float]]:
    """Return the time and the pounds of each weight, oldest first."""
    found = [(when, amount) for when, amount in _of_type(events, "weight", tz) if amount]
    return sorted(found, key=lambda item: item[0])


def food_by_day(
    events: Iterable[Mapping[str, Any]], today: date, tz: tzinfo, days: int = FOOD_DAYS
) -> list[dict[str, Any]]:
    """Return ``{"date", "cups", "meals"}`` for each of the last *days*, today first."""
    wanted = [today - timedelta(days=back) for back in range(days)]
    cups = dict.fromkeys(wanted, 0.0)
    meals = dict.fromkeys(wanted, 0)
    for start, amount in _of_type(events, "food", tz):
        day = start.date()
        if day not in cups:
            continue
        cups[day] += amount or 0.0
        if amount is None or amount > 0:
            meals[day] += 1
    return [
        {"date": day.isoformat(), "cups": round(cups[day], 2), "meals": meals[day]}
        for day in wanted
    ]


def walks_on(events: Iterable[Mapping[str, Any]], day: date, tz: tzinfo) -> dict[str, int]:
    """Return the ``minutes`` and the number of ``walks`` of *day*."""
    amounts = [amount or 0.0 for start, amount in _of_type(events, "walk", tz) if start.date() == day]
    return {"minutes": round(sum(amounts)), "walks": len(amounts)}


def sleep_on(
    events: Iterable[Mapping[str, Any]], day: date, tz: tzinfo, hours: tuple[int, int]
) -> dict[str, Any]:
    """Return the ``hours`` and the number of ``naps`` of the sleeps that ended on *day*.

    *hours* are the night hours. They give the kind of a sleep that has none.
    """
    minutes = 0.0
    naps = 0
    for event in events:
        for start, amount in _of_type((event,), "sleep", tz):
            if not amount:
                continue
            if _sleep_end(start, amount, tz).date() != day:
                continue
            minutes += amount
            kind = event.get("sleep_kind") or sleep_kind_for(start, hours)
            naps += kind == "nap"
    return {"hours": round(minutes / 60, 1), "naps": naps}
