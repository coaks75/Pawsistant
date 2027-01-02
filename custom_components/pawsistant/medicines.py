"""The medicines of a pet and their schedules.

Each pet has its own medicines. A medicine has a name and 1 schedule (``repeat``). A
dose is a ``medicine`` event with the optional field ``medicine_id``. The next dose is
due 1 interval after the last dose, counted in calendar days of the time zone of Home
Assistant. "Every month" keeps the day of the month of the last dose. In a shorter month
it is the last day of that month (a dose on January 31 is due on February 28).

A removed medicine stays in the store with ``archived: true``, so its past doses keep
their name.

This module is pure. It imports no Home Assistant code, so the unit tests can load it
alone.
"""

from __future__ import annotations

import calendar
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta, tzinfo
from typing import Any

MEDICINES_KEY = "medicines"
# The schedules, in the order that the menu shows them.
REPEATS = ("once", "daily", "weekly", "biweekly", "monthly", "quarterly")
MAX_NAME_LEN = 40

_DAYS = {"daily": 1, "weekly": 7, "biweekly": 14}
_MONTHS = {"monthly": 1, "quarterly": 3}


class MedicineError(ValueError):
    """A medicine change that the rules refuse."""


def add_months(day: date, months: int) -> date:
    """Return *day* plus *months*, on the same day or the last day of a shorter month."""
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def next_due(last_dose: date, repeat: str) -> date | None:
    """Return the day the next dose is due, or None for a one-time medicine."""
    if repeat in _DAYS:
        return last_dose + timedelta(days=_DAYS[repeat])
    if repeat in _MONTHS:
        return add_months(last_dose, _MONTHS[repeat])
    return None


def clean_name(name: Any) -> str:
    """Return the name without outer spaces, or raise for an empty or long name."""
    text = " ".join(str(name or "").split())
    if not text:
        raise MedicineError("A medicine needs a name.")
    if len(text) > MAX_NAME_LEN:
        raise MedicineError(f"A medicine name can have {MAX_NAME_LEN} characters at most.")
    return text


def find_medicine(
    medicines: Mapping[str, Mapping[str, Any]], dog_id: str, ref: str
) -> str | None:
    """Return the id of the medicine of *dog_id* that *ref* names (an id or a name).

    An id finds a removed medicine too. A name finds only a medicine that is not
    removed, and the case of the letters does not matter.
    """
    med = medicines.get(ref)
    if med is not None and med.get("dog_id") == dog_id:
        return ref
    wanted = " ".join(str(ref).split()).casefold()
    for med_id, med in medicines.items():
        if (
            med.get("dog_id") == dog_id
            and not med.get("archived")
            and str(med.get("name", "")).casefold() == wanted
        ):
            return med_id
    return None


def check_unique_name(
    medicines: Mapping[str, Mapping[str, Any]], dog_id: str, name: str, skip_id: str | None = None
) -> None:
    """Refuse a name that another medicine of the pet has (case does not matter)."""
    wanted = name.casefold()
    for med_id, med in medicines.items():
        if (
            med_id != skip_id
            and med.get("dog_id") == dog_id
            and not med.get("archived")
            and str(med.get("name", "")).casefold() == wanted
        ):
            raise MedicineError(f"The pet has a medicine with the name '{name}' already.")


def _local_time(value: Any, tz: tzinfo) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=tz)
    return parsed.astimezone(tz)


def last_doses(events: Iterable[Mapping[str, Any]], tz: tzinfo) -> dict[str, datetime]:
    """Return ``{medicine_id: local time of the last dose}``."""
    last: dict[str, datetime] = {}
    for event in events:
        med_id = event.get("medicine_id")
        if event.get("event_type") != "medicine" or not med_id:
            continue
        when = _local_time(event.get("timestamp"), tz)
        if when is not None and (med_id not in last or when > last[med_id]):
            last[med_id] = when
    return last


def due_list(
    medicines: Mapping[str, Mapping[str, Any]],
    dog_id: str,
    events: Iterable[Mapping[str, Any]],
    today: date,
    tz: tzinfo,
) -> list[dict[str, Any]]:
    """Return the medicines of a pet that are not removed, with their due state.

    Each item is ``{id, name, repeat, last_dose, next_due, days_left}``. ``last_dose``
    is an ISO time, ``next_due`` an ISO date, and ``days_left`` is negative when the dose
    is overdue. The 3 are None when there is no dose yet or the medicine is one-time.
    The list is in the order of the names.
    """
    last = last_doses(events, tz)
    items: list[dict[str, Any]] = []
    for med_id, med in medicines.items():
        if med.get("dog_id") != dog_id or med.get("archived"):
            continue
        repeat = str(med.get("repeat", "once"))
        dose = last.get(med_id)
        due = next_due(dose.date(), repeat) if dose else None
        items.append(
            {
                "id": med_id,
                "name": med.get("name", ""),
                "repeat": repeat,
                "last_dose": dose.isoformat() if dose else None,
                "next_due": due.isoformat() if due else None,
                "days_left": (due - today).days if due else None,
            }
        )
    items.sort(key=lambda item: (str(item["name"]).casefold(), item["id"]))
    return items
