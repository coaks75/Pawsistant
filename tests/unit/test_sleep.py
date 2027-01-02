"""Tests of the pure sleep rules in sleep.py (no Home Assistant)."""

from __future__ import annotations

import importlib.util
import pathlib
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

_path = pathlib.Path(__file__).parents[2] / "custom_components" / "pawsistant" / "sleep.py"
_spec = importlib.util.spec_from_file_location("pawsistant_sleep_rules", _path)
sleep = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sleep)

TZ = ZoneInfo("America/New_York")


def at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=TZ)


class TestSleepKind:
    @pytest.mark.parametrize(
        ("clock", "kind"),
        [
            ("19:59", "nap"),
            ("20:00", "night"),
            ("23:30", "night"),
            ("00:00", "night"),
            ("04:59", "night"),
            ("05:00", "nap"),
            ("13:00", "nap"),
        ],
    )
    def test_default_hours(self, clock, kind):
        assert sleep.sleep_kind_for(at(f"2026-12-31T{clock}"), (20, 5)) == kind

    def test_a_night_that_does_not_pass_midnight(self):
        assert sleep.sleep_kind_for(at("2026-12-31T01:00"), (0, 6)) == "night"
        assert sleep.sleep_kind_for(at("2026-12-31T06:00"), (0, 6)) == "nap"

    def test_equal_hours_mean_no_night(self):
        assert sleep.sleep_kind_for(at("2026-12-31T22:00"), (20, 20)) == "nap"


class TestNightHours:
    def test_default(self):
        assert sleep.night_hours(None) == (20, 5)

    def test_stored(self):
        assert sleep.night_hours({"start": 22, "end": 6}) == (22, 6)

    @pytest.mark.parametrize("bad", [{"start": 24, "end": 5}, {"start": "20", "end": 5},
                                     {"start": True, "end": 5}, {"start": 20}, [20, 5]])
    def test_bad_values_give_the_default(self, bad):
        assert sleep.night_hours(bad) == (20, 5)


class TestParseTime:
    def test_forms(self):
        assert sleep.parse_time("2026-12-31T19:55:00.000Z", TZ) == datetime(
            2026, 12, 31, 19, 55, tzinfo=timezone.utc
        )
        assert sleep.parse_time("2026-12-31T15:40:00-05:00", TZ).utcoffset() == timedelta(hours=-5)

    def test_naive_is_in_the_time_zone(self):
        assert sleep.parse_time("2026-12-31T21:15", TZ) == at("2026-12-31T21:15")

    @pytest.mark.parametrize("bad", [None, "", "yesterday", 5])
    def test_bad(self, bad):
        assert sleep.parse_time(bad, TZ) is None


class TestCheckEnd:
    NOW = at("2026-12-31T12:00")

    def test_ok_returns_the_start(self):
        active = {"since": "2026-12-31T07:30:00-05:00"}
        assert sleep.check_end(active, at("2026-12-31T10:00"), self.NOW, TZ) == at("2026-12-31T07:30")

    @pytest.mark.parametrize(
        ("active", "end", "code"),
        [
            (None, "2026-12-31T10:00", "not_asleep"),
            ({"since": None}, "2026-12-31T10:00", "not_asleep"),
            ({"since": "2026-12-31T07:30:00-05:00"}, "2026-12-31T07:30", "before_start"),
            ({"since": "2026-12-31T07:30:00-05:00"}, "2026-12-31T07:00", "before_start"),
            ({"since": "2026-12-31T07:30:00-05:00"}, "2026-12-31T12:02", "future"),
            ({"since": "2026-12-30T07:30:00-05:00"}, "2026-12-31T07:31", "too_long"),
        ],
    )
    def test_refused(self, active, end, code):
        with pytest.raises(sleep.SleepError) as err:
            sleep.check_end(active, at(end), self.NOW, TZ)
        assert err.value.code == code

    def test_clock_drift_is_allowed(self):
        active = {"since": "2026-12-31T07:30:00-05:00"}
        sleep.check_end(active, self.NOW + timedelta(seconds=59), self.NOW, TZ)


def test_minutes():
    assert sleep.sleep_minutes(at("2026-12-30T21:15"), at("2026-12-31T06:00")) == 525
    assert sleep.sleep_minutes(at("2026-12-31T07:30"), at("2026-12-31T10:00")) == 150
    assert sleep.sleep_minutes(at("2026-12-31T07:30"), at("2026-12-31T07:30:10")) == 1


def test_awake_since_is_the_end_of_the_last_sleep():
    events = [
        {"event_type": "sleep", "timestamp": "2026-12-30T21:15:00-05:00", "value": 525},
        {"event_type": "sleep", "timestamp": "2026-12-31T07:30:00-05:00", "value": 150},
        {"event_type": "walk", "timestamp": "2026-12-31T11:00:00-05:00", "value": 30},
        {"event_type": "sleep", "timestamp": "2026-12-31T08:00:00-05:00"},
    ]
    assert sleep.awake_since(events, TZ) == at("2026-12-31T10:00")
    assert sleep.awake_since([], TZ) is None
