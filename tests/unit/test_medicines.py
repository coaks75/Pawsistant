"""Tests of the pure medicine rules in medicines.py (no Home Assistant)."""

from __future__ import annotations

import importlib.util
import pathlib
from datetime import date
from zoneinfo import ZoneInfo

import pytest

_path = pathlib.Path(__file__).parents[2] / "custom_components" / "pawsistant" / "medicines.py"
_spec = importlib.util.spec_from_file_location("pawsistant_medicine_rules", _path)
meds = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(meds)

TZ = ZoneInfo("America/New_York")


class TestNextDue:
    @pytest.mark.parametrize(
        ("last", "repeat", "due"),
        [
            (date(2026, 12, 11), "daily", date(2026, 12, 12)),
            (date(2026, 12, 11), "weekly", date(2026, 12, 18)),
            (date(2026, 12, 28), "biweekly", date(2027, 1, 11)),
            (date(2026, 12, 11), "monthly", date(2027, 1, 11)),
            (date(2027, 1, 31), "monthly", date(2027, 2, 28)),
            (date(2028, 1, 31), "monthly", date(2028, 2, 29)),
            (date(2026, 11, 30), "quarterly", date(2027, 2, 28)),
            (date(2026, 10, 15), "quarterly", date(2027, 1, 15)),
        ],
    )
    def test_due_day(self, last, repeat, due):
        assert meds.next_due(last, repeat) == due

    def test_one_time_has_no_due_day(self):
        assert meds.next_due(date(2026, 12, 11), "once") is None

    def test_month_keeps_day_after_a_short_month(self):
        # Each dose is counted from the last dose, so Jan 31 -> Feb 28 -> Mar 28.
        assert meds.next_due(date(2027, 2, 28), "monthly") == date(2027, 3, 28)


class TestNames:
    def test_spaces_are_cleaned(self):
        assert meds.clean_name("  3-in-1   chew ") == "3-in-1 chew"

    @pytest.mark.parametrize("name", ["", "   ", None, "x" * 41])
    def test_bad_names(self, name):
        with pytest.raises(meds.MedicineError):
            meds.clean_name(name)

    def test_unique_per_pet_and_case(self):
        stored = {"m1": {"dog_id": "d1", "name": "Heartworm"}}
        with pytest.raises(meds.MedicineError):
            meds.check_unique_name(stored, "d1", "heartworm")
        meds.check_unique_name(stored, "d2", "Heartworm")
        meds.check_unique_name(stored, "d1", "HEARTWORM", skip_id="m1")

    def test_a_removed_name_can_be_used_again(self):
        stored = {"m1": {"dog_id": "d1", "name": "Heartworm", "archived": True}}
        meds.check_unique_name(stored, "d1", "Heartworm")

    def test_find_by_id_or_name(self):
        stored = {
            "m1": {"dog_id": "d1", "name": "Heartworm"},
            "m2": {"dog_id": "d1", "name": "Old pill", "archived": True},
        }
        assert meds.find_medicine(stored, "d1", "m1") == "m1"
        assert meds.find_medicine(stored, "d1", " heartworm ") == "m1"
        assert meds.find_medicine(stored, "d1", "m2") == "m2"
        assert meds.find_medicine(stored, "d1", "Old pill") is None
        assert meds.find_medicine(stored, "d2", "m1") is None


class TestDueList:
    STORED = {
        "m1": {"dog_id": "d1", "name": "Heartworm", "repeat": "monthly"},
        "m2": {"dog_id": "d1", "name": "Antibiotic", "repeat": "once"},
        "m3": {"dog_id": "d1", "name": "Flea", "repeat": "monthly", "archived": True},
        "m4": {"dog_id": "d2", "name": "Other pet", "repeat": "daily"},
        "m5": {"dog_id": "d1", "name": "Ear drops", "repeat": "weekly"},
    }

    def events(self):
        return [
            {"event_type": "medicine", "medicine_id": "m1", "timestamp": "2026-11-11T14:00:00+00:00"},
            # 11 PM in New York is Dec 12 in UTC; the local day is Dec 11.
            {"event_type": "medicine", "medicine_id": "m1", "timestamp": "2026-12-12T04:00:00+00:00"},
            {"event_type": "medicine", "medicine_id": "m2", "timestamp": "2026-12-20T14:00:00+00:00"},
            {"event_type": "medicine", "timestamp": "2026-12-30T14:00:00+00:00"},
            {"event_type": "walk", "medicine_id": "m5", "timestamp": "2026-12-30T14:00:00+00:00"},
        ]

    def test_items(self):
        items = meds.due_list(self.STORED, "d1", self.events(), date(2027, 1, 13), TZ)
        assert [i["name"] for i in items] == ["Antibiotic", "Ear drops", "Heartworm"]
        heartworm = items[2]
        assert heartworm["next_due"] == "2027-01-11"
        assert heartworm["days_left"] == -2
        assert heartworm["last_dose"].startswith("2026-12-11T23:00")
        assert items[0]["next_due"] is None and items[0]["last_dose"] is not None
        assert items[1] == {
            "id": "m5", "name": "Ear drops", "repeat": "weekly",
            "last_dose": None, "next_due": None, "days_left": None,
        }
