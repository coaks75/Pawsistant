"""Tests of event_fields.py: the fields that a note states, and the poop quality.

The module has no Home Assistant import, so it is loaded from its file alone.
"""

from __future__ import annotations

import importlib.util
import pathlib

import pytest

_PATH = pathlib.Path(__file__).parents[2] / "custom_components" / "pawsistant" / "event_fields.py"
_spec = importlib.util.spec_from_file_location("pawsistant_event_fields", _PATH)
ef = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ef)

PEOPLE = {"Alex": "user-alex", "Sam": "user-sam"}


# Every row of the conversion table of the plan, with the made-up names.
@pytest.mark.parametrize(
    ("event_type", "value", "note", "fields"),
    [
        ("food", 0.75, "3/4 cup, Alex", {"created_by": "user-alex"}),
        ("food", 1.25, "1 1/4 cups, Sam", {"created_by": "user-sam"}),
        ("food", 0, "Didn't eat, Alex", {"created_by": "user-alex"}),
        ("poop", 3, "Soft, Alex", {"quality": "soft", "created_by": "user-alex"}),
        ("walk", 30, "30 min, Sam", {"created_by": "user-sam"}),
        ("sleep", 158, "Nap 2h 38m, Alex", {"sleep_kind": "nap", "created_by": "user-alex"}),
        ("sleep", 556, "Night sleep 9h 16m, Alex", {"sleep_kind": "night", "created_by": "user-alex"}),
        ("sleep", 45, "Nap 45m", {"sleep_kind": "nap"}),
        ("pee", None, "Alex", {"created_by": "user-alex"}),
    ],
)
def test_each_row_of_the_table(event_type, value, note, fields):
    assert ef.fields_from_note(event_type, note, value, PEOPLE) == (fields, True)


def test_an_empty_pee_note_states_nothing():
    assert ef.fields_from_note("pee", "", None, PEOPLE) == ({}, False)


@pytest.mark.parametrize(
    ("event_type", "value", "note"),
    [
        ("food", 1.0, "Ate most of it, left the carrots"),
        ("walk", 30, "Met the neighbour's dog"),
        ("poop", 3, "soft"),  # not the exact capitalization
        ("medicine", None, "Monthly pill, Alex"),
        ("weight", 24.6, ""),
        ("pee", None, "alex"),  # a name must match exactly
        ("pee", None, "Alex, Sam"),
    ],
)
def test_a_free_text_note_states_nothing(event_type, value, note):
    assert ef.fields_from_note(event_type, note, value, PEOPLE) == ({}, False)


@pytest.mark.parametrize(
    ("event_type", "value", "note"),
    [
        ("food", 1.0, "3/4 cup, Alex"),  # the value disagrees with the note
        ("walk", 20, "30 min, Sam"),
        ("poop", 2, "Soft, Alex"),
        ("sleep", 159, "Nap 2h 38m, Alex"),
        ("food", 0.75, "3/4 cup, "),  # a comma with no name
    ],
)
def test_a_note_that_disagrees_with_the_value_states_nothing(event_type, value, note):
    assert ef.fields_from_note(event_type, note, value, PEOPLE) == ({}, False)


def test_a_name_that_is_not_a_person_gives_no_created_by():
    fields, whole = ef.fields_from_note("poop", "Soft, Bob", 3, PEOPLE)
    assert fields == {"quality": "soft"}
    assert whole is False  # the note still says something the fields do not


@pytest.mark.parametrize(
    ("value", "note", "kind"),
    [(120, "Nap 2h 0m", "nap"), (60, "Night sleep 1h 0m", "night"), (0, "Nap 0m", "nap")],
)
def test_sleep_durations_on_the_hour(value, note, kind):
    assert ef.fields_from_note("sleep", note, value, PEOPLE) == ({"sleep_kind": kind}, True)


@pytest.mark.parametrize(
    ("value", "label"),
    [
        (0, "Didn't eat"),
        (0.25, "1/4 cup"),
        (0.5, "1/2 cup"),
        (1, "1 cup"),
        (1.0, "1 cup"),
        (2, "2 cups"),
        (1.25, "1 1/4 cups"),
        (3.75, "3 3/4 cups"),
        (4, None),
        (0.3, None),
        (-1, None),
        (True, None),
        (None, None),
    ],
)
def test_food_label(value, label):
    assert ef.food_label(value) == label


def test_float_and_int_values_read_the_same():
    assert ef.fields_from_note("walk", "30 min", 30.0, PEOPLE) == ({}, True)
    assert ef.fields_from_note("sleep", "Nap 45m", 45.0, PEOPLE) == ({"sleep_kind": "nap"}, True)


@pytest.mark.parametrize(
    ("value", "quality"), [(1, "firm"), (2, "normal"), (3, "soft"), (4, "diarrhea"), (3.0, "soft")]
)
def test_quality_and_value_map_both_ways(value, quality):
    assert ef.quality_for_value(value) == quality
    assert ef.value_for_quality(quality) == int(value)


@pytest.mark.parametrize("value", [0, 5, 2.5, None, "3", True])
def test_no_quality_for_other_values(value):
    assert ef.quality_for_value(value) is None


def test_a_set_quality_sets_the_value():
    event = {"event_type": "poop", "quality": "diarrhea", "value": 1}
    ef.keep_poop_in_step(event, value_changed=False)
    assert event["value"] == 4


def test_a_changed_value_sets_the_quality():
    event = {"event_type": "poop", "quality": "soft", "value": 2}
    ef.keep_poop_in_step(event, value_changed=True)
    assert event["quality"] == "normal"


def test_a_value_out_of_range_removes_the_quality():
    event = {"event_type": "poop", "quality": "soft", "value": 7}
    ef.keep_poop_in_step(event, value_changed=True)
    assert "quality" not in event


def test_other_types_are_not_touched():
    event = {"event_type": "walk", "quality": "soft", "value": 30}
    ef.keep_poop_in_step(event, value_changed=True)
    assert event == {"event_type": "walk", "quality": "soft", "value": 30}
