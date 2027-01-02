"""Unit tests of chart_math.py: which hourly rows a correction changes."""

from __future__ import annotations

import importlib.util
import random
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

_PATH = Path(__file__).parents[2] / "custom_components" / "pawsistant" / "chart_math.py"
_SPEC = importlib.util.spec_from_file_location("pawsistant_chart_math", _PATH)
cm = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = cm
_SPEC.loader.exec_module(cm)

NY = ZoneInfo("America/New_York")
TODAY = date(2027, 1, 6)


def starts(tz=NY):
    return lambda day: datetime(day.year, day.month, day.day, tzinfo=tz)


def at(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2027, 1, day, hour, minute, tzinfo=NY).astimezone(timezone.utc)


def apply(rows, plan):
    """Do what Home Assistant does with a plan: add the rows, then shift the sums."""
    result = dict(rows)
    for start, total, _ in plan.rows:
        assert start not in result, "a new row must not replace a row"
        result[start] = total
    for start, amount in plan.steps:
        result = {s: v + (amount if s >= start else 0) for s, v in result.items()}
    return sorted(result.items())


def per_day(rows, tz=NY):
    totals, level = {}, 0.0
    for start, total in rows:
        day = start.astimezone(tz).date()
        totals[day] = totals.get(day, 0.0) + total - level
        level = total
    return {day: round(total, 3) for day, total in totals.items()}


def food(**days):
    return {date(2027, 1, int(k[1:])): (float(v), at(int(k[1:]), 18, 10)) for k, v in days.items()}


LIVE = [(at(4, 8), 0.0), (at(4, 18), 1.5), (at(5, 8), 1.5), (at(5, 18), 3.5), (at(6, 8), 4.25)]


def test_right_history_needs_no_change():
    plan = cm.plan_sums(LIVE, food(d4=1.5, d5=2), date(2027, 1, 4), TODAY, starts())
    assert plan.rows == [] and plan.steps == []


def test_a_meal_for_an_earlier_day_changes_only_that_day():
    wanted = food(d4=2.25, d5=2)
    plan = cm.plan_sums(LIVE, wanted, date(2027, 1, 4), TODAY, starts())
    assert plan.steps == [(at(4, 18), 0.75)]
    after = apply(LIVE, plan)
    assert per_day(after) == {date(2027, 1, 4): 2.25, date(2027, 1, 5): 2.0, TODAY: 0.75}
    again = cm.plan_sums(after, wanted, date(2027, 1, 4), TODAY, starts())
    assert again.rows == [] and again.steps == []


def test_a_deleted_meal_lowers_its_day():
    plan = cm.plan_sums(LIVE, food(d4=1.5), date(2027, 1, 4), TODAY, starts())
    assert per_day(apply(LIVE, plan))[date(2027, 1, 5)] == 0


def test_days_before_the_first_row_and_a_gap_get_a_row():
    rows = [LIVE[0], LIVE[1], (at(6, 8), 2.0)]
    wanted = food(d1=2, d3=1, d4=1.5, d5=3)
    plan = cm.plan_sums(rows, wanted, date(2027, 1, 1), TODAY, starts())
    after = apply(rows, plan)
    assert per_day(after) == {
        date(2027, 1, 1): 2.0, date(2027, 1, 3): 1.0, date(2027, 1, 4): 1.5,
        date(2027, 1, 5): 3.0, TODAY: 0.5,
    }
    again = cm.plan_sums(after, wanted, date(2027, 1, 1), TODAY, starts())
    assert again.rows == [] and again.steps == []


def test_the_days_before_the_first_day_stay():
    old = [(at(1, 8), 10.0), (at(2, 8), 20.0)] + [(s, v + 20) for s, v in LIVE]
    plan = cm.plan_sums(old, food(d4=1.5, d5=5), date(2027, 1, 4), TODAY, starts())
    after = apply(old, plan)
    assert after[:2] == old[:2]
    assert per_day(after)[date(2027, 1, 5)] == 5


def test_no_row_at_all_shifts_today():
    plan = cm.plan_sums([], food(d5=2), date(2027, 1, 5), TODAY, starts())
    assert [(r[1], r[2]) for r in plan.rows] == [(2.0, 2.0)]
    assert plan.steps == [(starts()(TODAY), 2.0)]


@pytest.mark.parametrize("zone", ["America/New_York", "Asia/Kolkata", "Pacific/Auckland", "UTC"])
def test_random_histories_become_right_in_1_pass(zone):
    tz = ZoneInfo(zone)
    rng = random.Random(7)
    for _ in range(60):
        # The days cross a clock change in New York and in Auckland.
        first = date(2026, rng.choice([3, 4, 9, 10]), 20)
        today = first + timedelta(days=25)
        hour = starts(tz)(first).astimezone(timezone.utc).replace(minute=0) + timedelta(hours=1)
        rows, total = [], 0.0
        while hour < starts(tz)(today).astimezone(timezone.utc) + timedelta(hours=5):
            if rng.random() < 0.3:
                total += rng.choice([0, 0, 0.5, 1.25])
                rows.append((hour, round(total, 2)))
            hour += timedelta(hours=rng.choice([1, 1, 1, 40]))
        wanted = {}
        for back in range(1, 25):
            day = today - timedelta(days=back)
            if rng.random() < 0.7:
                late = starts(tz)(day) + timedelta(hours=rng.choice([0, 9, 20]), minutes=10)
                wanted[day] = (rng.choice([0.5, 1.0, 2.75]), late)
        start = min(wanted)
        old = per_day(rows, tz)
        plan = cm.plan_sums(rows, wanted, start, today, starts(tz))
        after = apply(rows, plan)
        got = per_day(after, tz)
        for offset in range((today - start).days):
            day = start + timedelta(days=offset)
            assert got.get(day, 0) == pytest.approx(wanted.get(day, (0,))[0], abs=0.01)
        assert got.get(today, 0) == pytest.approx(old.get(today, 0), abs=0.01)
        for day in old:
            if day < start:
                assert got[day] == old[day]
        again = cm.plan_sums(after, wanted, start, today, starts(tz))
        assert again.rows == [] and again.steps == []


def means(rows, changes):
    result = dict(rows)
    result.update({row.start: row.mean for row in changes})
    return sorted(result.items())


def test_an_older_weight_fills_the_days_up_to_the_next_weight():
    rows = [(at(5, h), 30.0) for h in range(8, 20)]
    weights = [(at(2, 9, 30), 28.0), (at(5, 8), 30.0)]
    changes = cm.plan_means(rows, weights, date(2027, 1, 2), TODAY, starts())
    assert [(c.start, c.mean) for c in changes] == [
        (at(2, 23), 28.0), (at(3, 23), 28.0), (at(4, 23), 28.0),
    ]
    assert cm.plan_means(means(rows, changes), weights, date(2027, 1, 2), TODAY, starts()) == []


def test_a_weight_in_the_middle_of_an_hour_gives_the_mean_of_that_hour():
    rows = [(at(5, 8), 30.0), (at(5, 9), 30.0), (at(5, 10), 30.0)]
    weights = [(at(5, 7), 30.0), (at(5, 9, 15), 34.0)]
    changes = cm.plan_means(rows, weights, date(2027, 1, 5), TODAY, starts())
    assert changes == [
        cm.MeanRow(at(5, 9), 33.0, 30.0, 34.0), cm.MeanRow(at(5, 10), 34.0, 34.0, 34.0),
    ]


def test_a_deleted_first_weight_leaves_no_value():
    rows = [(at(2, 23), 99.0), (at(5, 9), 30.0)]
    changes = cm.plan_means(rows, [(at(5, 8), 30.0)], date(2027, 1, 2), TODAY, starts())
    assert changes == [cm.MeanRow(at(2, 23), None)]
    assert cm.plan_means(
        means(rows, changes), [(at(5, 8), 30.0)], date(2027, 1, 2), TODAY, starts()
    ) == []
