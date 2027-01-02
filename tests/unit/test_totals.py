"""Tests of the pure day totals in totals.py (no Home Assistant)."""

from __future__ import annotations

import importlib
import pathlib
import sys
import types
from datetime import date
from zoneinfo import ZoneInfo

import pytest

_dir = pathlib.Path(__file__).parents[2] / "custom_components" / "pawsistant"
# totals.py imports sleep.py with a relative import, so both load in a package of their own.
_pkg = types.ModuleType("pawsistant_total_rules")
_pkg.__path__ = [str(_dir)]
sys.modules["pawsistant_total_rules"] = _pkg
totals = importlib.import_module("pawsistant_total_rules.totals")

TZ = ZoneInfo("America/New_York")
TODAY = date(2027, 1, 13)
NIGHT = (20, 5)


def ev(kind, timestamp, value=None, **extra):
    event = {"event_type": kind, "timestamp": timestamp, **extra}
    if value is not None:
        event["value"] = value
    return event


class TestFood:
    def test_adds_cups_and_counts_meals(self):
        events = [
            ev("food", "2027-01-13T08:00:00-05:00", 0.75),
            ev("food", "2027-01-13T18:00:00-05:00", 0.75),
            ev("food", "2027-01-12T18:00:00-05:00", 1.25),
            ev("treat", "2027-01-13T09:00:00-05:00", 5),
        ]
        days = totals.food_by_day(events, TODAY, TZ)
        assert days[0] == {"date": "2027-01-13", "cups": 1.5, "meals": 2}
        assert days[1] == {"date": "2027-01-12", "cups": 1.25, "meals": 1}
        assert len(days) == 7
        assert days[6] == {"date": "2027-01-07", "cups": 0, "meals": 0}

    def test_did_not_eat_is_not_a_meal(self):
        days = totals.food_by_day([ev("food", "2027-01-13T08:00:00-05:00", 0)], TODAY, TZ)
        assert (days[0]["cups"], days[0]["meals"]) == (0, 0)

    def test_food_with_no_amount_is_a_meal(self):
        days = totals.food_by_day([ev("food", "2027-01-13T08:00:00-05:00")], TODAY, TZ)
        assert (days[0]["cups"], days[0]["meals"]) == (0, 1)

    def test_day_is_in_the_local_time_zone(self):
        # 03:30 UTC on Jan 13 is still Jan 12 in New York.
        days = totals.food_by_day([ev("food", "2027-01-13T03:30:00+00:00", 1)], TODAY, TZ)
        assert days[0]["cups"] == 0
        assert days[1]["cups"] == 1

    @pytest.mark.parametrize("bad", ["1", True, -1, float("nan"), float("inf")])
    def test_bad_amount_adds_nothing(self, bad):
        days = totals.food_by_day([ev("food", "2027-01-13T08:00:00-05:00", bad)], TODAY, TZ)
        assert days[0]["cups"] == 0

    def test_bad_timestamp_is_skipped(self):
        assert totals.food_by_day([ev("food", "nope", 1)], TODAY, TZ)[0]["meals"] == 0


class TestWalks:
    def test_minutes_and_walks(self):
        events = [
            ev("walk", "2027-01-13T08:00:00-05:00", 21),
            ev("walk", "2027-01-13T12:00:00-05:00", 30),
            ev("walk", "2027-01-13T15:00:00-05:00"),
            ev("walk", "2027-01-12T15:00:00-05:00", 99),
        ]
        assert totals.walks_on(events, TODAY, TZ) == {"minutes": 51, "walks": 3}


class TestSleep:
    def test_full_first_day(self):
        """Asleep 9:15 PM to 6:00 AM, then 7:30 to 10:00 AM: 11.25 h is shown as 11.2."""
        events = [
            ev("sleep", "2027-01-12T21:15:00-05:00", 525, sleep_kind="night"),
            ev("sleep", "2027-01-13T07:30:00-05:00", 150, sleep_kind="nap"),
        ]
        assert totals.sleep_on(events, TODAY, TZ, NIGHT) == {"hours": 11.2, "naps": 1}
        assert totals.sleep_on(events, date(2027, 1, 12), TZ, NIGHT) == {"hours": 0, "naps": 0}

    def test_kind_comes_from_the_night_hours_if_it_is_missing(self):
        events = [
            ev("sleep", "2027-01-13T01:00:00-05:00", 60),
            ev("sleep", "2027-01-13T13:00:00-05:00", 60),
        ]
        assert totals.sleep_on(events, TODAY, TZ, NIGHT) == {"hours": 2, "naps": 1}

    def test_sleep_with_no_length_does_not_count(self):
        events = [ev("sleep", "2027-01-13T01:00:00-05:00", sleep_kind="nap")]
        assert totals.sleep_on(events, TODAY, TZ, NIGHT) == {"hours": 0, "naps": 0}

    def test_end_at_midnight_is_the_new_day(self):
        events = [ev("sleep", "2027-01-12T23:00:00-05:00", 60, sleep_kind="night")]
        assert totals.sleep_on(events, TODAY, TZ, NIGHT)["hours"] == 1

    def test_clock_change_does_not_move_the_wake_up(self):
        # On Mar 14, 2027, 2 AM becomes 3 AM, so the day has 23 hours.
        events = [ev("sleep", "2027-03-14T00:30:00-05:00", 22.5 * 60, sleep_kind="nap")]
        # 00:30 EST + 22.5 h is 00:00 EDT on Mar 15.
        assert totals.sleep_on(events, date(2027, 3, 15), TZ, NIGHT)["hours"] == 22.5
