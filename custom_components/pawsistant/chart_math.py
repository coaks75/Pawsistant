"""What the chart history of a sensor must be, from the events.

Home Assistant draws a long-term graph from hourly rows that it wrote at that time. An
event that is added, changed or deleted later does not change these rows. The functions
here compare the rows with the events, and return only the differences. charts.py reads
and writes the rows.

This module is pure. It imports no Home Assistant code, so the unit tests can load it
alone.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

HOUR = timedelta(hours=1)
# A smaller difference is rounding.
TOLERANCE = 0.005

DayStart = Callable[[date], datetime]


@dataclass
class SumPlan:
    """The changes of a sensor that adds up. Add the *rows* first, then do the *steps*."""

    # (start of the hour, sum, amount of the day) of each new row.
    rows: list[tuple[datetime, float, float]] = field(default_factory=list)
    # (start, amount) to add to the sum of each row from that start.
    steps: list[tuple[datetime, float]] = field(default_factory=list)


@dataclass(frozen=True)
class MeanRow:
    """The new values of 1 hour of a measurement. None means that there is no value."""

    start: datetime
    mean: float | None
    low: float | None = None
    high: float | None = None


def _hour_in_day(moment: datetime, day_start: datetime) -> datetime:
    """Return the hour of *moment* in UTC, and not an hour that starts on the day before."""
    hour = moment.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return hour if hour >= day_start else hour + HOUR


def _days(first: date, today: date) -> Iterable[date]:
    """Give each day from *first* to the day before *today*."""
    for offset in range((today - first).days):
        yield first + timedelta(days=offset)


def _rows_by_day(starts: Sequence[datetime], tz_of: DayStart, first: date) -> dict[date, list[int]]:
    """Return the row numbers of each day from *first*."""
    zone = tz_of(first).tzinfo
    result: dict[date, list[int]] = {}
    for index, start in enumerate(starts):
        day = start.astimezone(zone).date()
        if day >= first:
            result.setdefault(day, []).append(index)
    return result


def plan_sums(
    rows: Sequence[tuple[datetime, float]],
    wanted: Mapping[date, tuple[float, datetime]],
    first: date,
    today: date,
    day_start: DayStart,
) -> SumPlan:
    """Compare the total of each past day with the rows.

    *rows* are ``(start, sum)``, oldest first, and include the rows before *first* and of
    today. *wanted* gives the amount and the time of the last event of a day. A day that is
    not in it has the amount 0. The days before *first*, and today, keep their amount.
    """
    plan = SumPlan()
    by_day = _rows_by_day([start for start, _ in rows], day_start, first)
    before = [total for start, total in rows if start < day_start(first)]
    level = before[-1] if before else 0.0
    seen = bool(before)
    added = 0.0  # The amounts of the days before the first row of all.

    def first_row(start: datetime) -> None:
        nonlocal seen
        seen = True
        if added > TOLERANCE:
            plan.steps.append((start, round(added, 4)))

    for day in _days(first, today):
        amount, last = wanted.get(day, (0.0, None))
        numbers = by_day.get(day)
        if numbers:
            if not seen:
                first_row(rows[numbers[0]][0])
            start, total = rows[numbers[-1]]
            missing = amount - (total - level)
            level = total
            if abs(missing) > TOLERANCE:
                plan.steps.append((start, round(missing, 4)))
        elif last is not None and amount > TOLERANCE:
            hour = _hour_in_day(last, day_start(day))
            if seen:
                plan.rows.append((hour, level, amount))
                plan.steps.append((hour, round(amount, 4)))
            else:
                added += amount
                plan.rows.append((hour, round(added, 4), amount))
    if not seen:
        today_rows = by_day.get(today)
        first_row(rows[today_rows[0]][0] if today_rows else day_start(today))
    return plan


def _over(
    weights: Sequence[tuple[datetime, float]], start: datetime, end: datetime, index: int
) -> tuple[MeanRow, int]:
    """Return the values from *start* to *end*. *index* is the first later event."""
    while index < len(weights) and weights[index][0] <= start:
        index += 1
    parts: list[tuple[float, float]] = []
    at, now = start, index
    value = weights[now - 1][1] if now else None
    while now < len(weights) and weights[now][0] < end:
        if value is not None:
            parts.append((value, (weights[now][0] - at).total_seconds()))
        at, value = weights[now]
        now += 1
    if value is not None:
        parts.append((value, (end - at).total_seconds()))
    seconds = sum(part[1] for part in parts)
    if not seconds:
        return MeanRow(start, None), index
    values = [part[0] for part in parts]
    mean = sum(part[0] * part[1] for part in parts) / seconds
    return MeanRow(start, round(mean, 4), min(values), max(values)), index


def plan_means(
    rows: Sequence[tuple[datetime, float | None]],
    weights: Sequence[tuple[datetime, float]],
    first: date,
    today: date,
    day_start: DayStart,
) -> list[MeanRow]:
    """Compare the value of each hour with the rows.

    *rows* are ``(start, mean)`` and *weights* are ``(time, value)``, oldest first. A value
    holds until the next event. A past day with no row gets 1, in its last hour. An hour
    before the first event gets no value.
    """
    by_day = _rows_by_day([start for start, _ in rows], day_start, first)
    hours: list[tuple[datetime, float | None, bool]] = [
        (rows[number][0], rows[number][1], True) for numbers in by_day.values() for number in numbers
    ]
    for day in _days(first, today):
        if day not in by_day:
            end = day_start(day + timedelta(days=1)) - timedelta(seconds=1)
            hours.append((_hour_in_day(end, day_start(day)), None, False))
    changes: list[MeanRow] = []
    index = 0
    for start, have, exists in sorted(hours, key=lambda item: item[0]):
        want, index = _over(weights, start, start + HOUR, index)
        if want.mean is None:
            if exists and have is not None:
                changes.append(want)
        elif have is None or abs(want.mean - have) > TOLERANCE:
            changes.append(want)
    return changes
