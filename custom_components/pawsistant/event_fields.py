"""The optional fields of an event, and the fields that a note states.

An event can have these optional keys, in addition to ``note`` and ``value``:

* ``quality`` — of a poop: ``firm``, ``normal``, ``soft`` or ``diarrhea``. The ``value``
  of a poop is the position in that list, 1 to 4, and the two stay in step.
* ``sleep_kind`` — of a sleep: ``nap`` or ``night``.
* ``medicine_id`` — of a medicine dose: the id of the medicine (see medicines.py).
* ``created_by`` — the Home Assistant user id of the person who logged the event.
  The service takes it from the context of the call, never from the caller.

Notes written by a dashboard package that logged these details as text (for example
``"Soft, Alex"`` or ``"Nap 2h 38m, Alex"``) state the same fields.
:func:`fields_from_note` reads them. It accepts only an exact match of those formats and
the ``value`` of the event must agree, so a free-text note never gives a field.

This module has no Home Assistant import, so a test runs it alone.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

POOP_QUALITIES = ("firm", "normal", "soft", "diarrhea")
SLEEP_KINDS = ("nap", "night")
# The keys that this module adds to an event. ``created_by`` is set by the service only.
FIELD_KEYS = ("quality", "sleep_kind", "created_by", "medicine_id")
EDITABLE_FIELD_KEYS = ("quality", "sleep_kind", "medicine_id")

_QUARTERS = ("", "1/4", "1/2", "3/4")
_SLEEP_LABELS = {"Night sleep": "night", "Nap": "nap"}


def quality_for_value(value: Any) -> str | None:
    """Return the poop quality that *value* (1 to 4) stands for, or None."""
    number = _whole(value)
    if number is None or not 1 <= number <= len(POOP_QUALITIES):
        return None
    return POOP_QUALITIES[number - 1]


def value_for_quality(quality: str) -> int:
    """Return the ``value`` (1 to 4) of a poop *quality*."""
    return POOP_QUALITIES.index(quality) + 1


def keep_poop_in_step(event: dict[str, Any], *, value_changed: bool) -> None:
    """Make the ``quality`` and the ``value`` of a poop *event* agree.

    A set quality wins: the value follows it. When only the value changed, the quality
    follows the value, and goes away if the value is not 1 to 4.
    """
    if event.get("event_type") != "poop":
        return
    quality = event.get("quality")
    if quality in POOP_QUALITIES and not value_changed:
        event["value"] = value_for_quality(quality)
    elif "quality" in event:
        new_quality = quality_for_value(event.get("value"))
        if new_quality is None:
            event.pop("quality")
        else:
            event["quality"] = new_quality


def fields_from_note(
    event_type: str,
    note: Any,
    value: Any,
    people: Mapping[str, str],
) -> tuple[dict[str, str], bool]:
    """Return the fields that *note* states, and True if the note states nothing else.

    *people* maps the name of a person to a Home Assistant user id. A name that is not
    in it gives no ``created_by``, and then the note states more than the fields.
    """
    if not isinstance(note, str) or not note:
        return {}, False
    if event_type == "pee":
        # The note of a pee is only the name of the person.
        user_id = people.get(note)
        return ({"created_by": user_id}, True) if user_id else ({}, False)

    body, sep, name = note.partition(", ")
    if sep and not name:
        return {}, False
    fields = _body_fields(event_type, body, value)
    if fields is None:
        return {}, False
    if not sep:
        return fields, True
    user_id = people.get(name)
    if user_id is None:
        return fields, False
    return {**fields, "created_by": user_id}, True


def _body_fields(event_type: str, body: str, value: Any) -> dict[str, str] | None:
    """Return the fields of the part of a note before the name, or None if no match."""
    if event_type == "food":
        label = food_label(value)
        return {} if label is not None and body == label else None
    if event_type == "walk":
        minutes = _whole(value)
        return {} if minutes and minutes > 0 and body == f"{minutes} min" else None
    if event_type == "poop":
        quality = quality_for_value(value)
        if quality is not None and body == quality.capitalize():
            return {"quality": quality}
        return None
    if event_type == "sleep":
        minutes = _whole(value)
        if minutes is None or minutes < 0:
            return None
        duration = (f"{minutes // 60}h " if minutes >= 60 else "") + f"{minutes % 60}m"
        for label, kind in _SLEEP_LABELS.items():
            if body == f"{label} {duration}":
                return {"sleep_kind": kind}
        return None
    return None


def food_label(value: Any) -> str | None:
    """Return the text that the dashboard package wrote for *value* cups, or None.

    ``0`` is "Didn't eat". Other amounts are whole cups and quarters, up to 3 3/4.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if value == 0:
        return "Didn't eat"
    quarters = round(value * 4)
    if quarters <= 0 or quarters > 15 or abs(quarters / 4 - value) > 1e-9:
        return None
    cups, part = divmod(quarters, 4)
    if cups == 0:
        return f"{_QUARTERS[part]} cup"
    if part == 0:
        return f"{cups} cup" + ("s" if cups > 1 else "")
    return f"{cups} {_QUARTERS[part]} cups"


def _whole(value: Any) -> int | None:
    """Return *value* as an int if it is a whole number, else None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if value != int(value):
        return None
    return int(value)
