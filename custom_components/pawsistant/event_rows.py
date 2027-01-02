"""The people of Home Assistant, and the rows of the event log.

The websocket command ``pawsistant/get_events`` and the Recent Timeline sensor send
the same row for an event. :func:`event_row` makes it, so the two cannot drift.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .event_fields import EDITABLE_FIELD_KEYS, fields_from_note


def people_by_id(hass: HomeAssistant | None) -> dict[str, str]:
    """Return ``{user_id: name}`` for each person that has a Home Assistant user."""
    people: dict[str, str] = {}
    if hass is None:
        return people
    for state in hass.states.async_all("person"):
        user_id = state.attributes.get("user_id")
        if user_id and state.name:
            people[user_id] = state.name
    return people


def people_by_name(hass: HomeAssistant | None) -> dict[str, str]:
    """Return ``{name: user_id}``. A name that 2 people share is left out."""
    by_name: dict[str, str] = {}
    shared: set[str] = set()
    for user_id, name in people_by_id(hass).items():
        if name in by_name:
            shared.add(name)
        by_name[name] = user_id
    for name in shared:
        del by_name[name]
    return by_name


def event_row(
    event: dict[str, Any],
    local_ts: datetime,
    names: dict[str, str],
    user_ids: dict[str, str],
    medicine_names: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Return the row of *event* for the event log.

    *names* maps a user id to a name, and *user_ids* maps a name to a user id. The row
    has the name of the person who logged the event, not the user id. ``note_repeats``
    is True when the note only states fields that the row has, so the card can show the
    fields in place of the note. *medicine_names* maps a medicine id to its name.
    """
    local_ts = local_ts.astimezone(dt_util.DEFAULT_TIME_ZONE)
    row: dict[str, Any] = {
        "type": event.get("event_type", ""),
        "time": local_ts.strftime("%I:%M %p").lstrip("0"),
        "day": local_ts.strftime("%a"),
        "date": local_ts.strftime("%m/%d"),
        "iso": local_ts.isoformat(),
        "note": event.get("note", ""),
        "event_id": event.get("id", ""),
    }
    if event.get("value") is not None:
        row["value"] = event["value"]
    for key in EDITABLE_FIELD_KEYS:
        if event.get(key):
            row[key] = event[key]
    name = names.get(event.get("created_by") or "")
    if name:
        row["created_by_name"] = name
    medicine = (medicine_names or {}).get(event.get("medicine_id") or "")
    if medicine:
        row["medicine"] = medicine
    fields, whole = fields_from_note(
        row["type"], event.get("note"), event.get("value"), user_ids
    )
    if whole and all(event.get(key) == value for key, value in fields.items()):
        row["note_repeats"] = True
    return row
