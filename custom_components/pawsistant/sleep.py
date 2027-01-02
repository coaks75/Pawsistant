"""The rules of a sleep: the sleep in progress, its end, and nap or night.

A sleep in progress is not an event. The store keeps it per pet as
``{"since": <ISO time>, "started_by": <user id or None>}``. At the wake-up, 1 sleep
event is written: its timestamp is the start and its ``value`` is the length in
minutes. Then the sleep in progress is cleared.

A sleep that starts in the night hours (default 8 PM up to 5 AM) is ``night``. Any
other sleep is a ``nap``.

This module is pure. It imports no Home Assistant code, so the unit tests can load it
alone.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timedelta, tzinfo
from typing import Any

ACTIVE_SLEEP_KEY = "active_sleep"
NIGHT_HOURS_KEY = "night_hours"
DEFAULT_NIGHT_START = 20
DEFAULT_NIGHT_END = 5
# A time up to this much ahead of the clock of Home Assistant is allowed (clocks drift).
FUTURE_SLACK = timedelta(seconds=60)
# The longest sleep that the rules accept, in minutes.
MAX_SLEEP_MINUTES = 24 * 60


class SleepError(ValueError):
    """A sleep action that the rules refuse. ``code`` names the reason."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def parse_time(value: Any, tz: tzinfo) -> datetime | None:
    """Return an aware datetime for an ISO text, or None. A naive time is in *tz*."""
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=tz)


def night_hours(stored: Any) -> tuple[int, int]:
    """Return the (start, end) hours of the night from the stored setting."""
    if isinstance(stored, Mapping):
        start, end = stored.get("start"), stored.get("end")
        if _is_hour(start) and _is_hour(end):
            return int(start), int(end)
    return DEFAULT_NIGHT_START, DEFAULT_NIGHT_END


def _is_hour(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 23


def sleep_kind_for(start: datetime, hours: tuple[int, int]) -> str:
    """Return ``night`` when *start* (a local time) is in the night hours, else ``nap``.

    The night runs from the start hour up to the end hour, and can pass midnight.
    When the 2 hours are equal, there is no night.
    """
    night_start, night_end = hours
    hour = start.hour
    if night_start == night_end:
        return "nap"
    if night_start < night_end:
        night = night_start <= hour < night_end
    else:
        night = hour >= night_start or hour < night_end
    return "night" if night else "nap"


def sleep_minutes(since: datetime, end: datetime) -> int:
    """Return the length of a sleep in whole minutes (at least 1)."""
    return max(1, round((end - since).total_seconds() / 60))


def check_not_future(when: datetime, now: datetime) -> None:
    """Refuse a time more than :data:`FUTURE_SLACK` after *now*."""
    if when > now + FUTURE_SLACK:
        raise SleepError("future", "The time is in the future.")


def check_end(active: Mapping[str, Any] | None, end: datetime, now: datetime, tz: tzinfo) -> datetime:
    """Check a wake-up at *end* and return the start of the sleep.

    Refused: no sleep in progress, a time in the future, a time that is not after the
    start, and a sleep longer than :data:`MAX_SLEEP_MINUTES`.
    """
    since = parse_time((active or {}).get("since"), tz)
    if since is None:
        raise SleepError("not_asleep", "The pet is not marked asleep.")
    check_not_future(end, now)
    if end <= since:
        raise SleepError(
            "before_start",
            f"The wake-up time must be after the start of the sleep ({since.isoformat()}).",
        )
    if end - since > timedelta(minutes=MAX_SLEEP_MINUTES):
        raise SleepError("too_long", "A sleep can be 24 hours at most.")
    return since


def awake_since(events: list[Mapping[str, Any]], tz: tzinfo) -> datetime | None:
    """Return the end of the last sleep event (start + length), or None."""
    best: datetime | None = None
    for event in events:
        if event.get("event_type") != "sleep":
            continue
        start = parse_time(event.get("timestamp"), tz)
        value = event.get("value")
        if start is None or not isinstance(value, (int, float)) or isinstance(value, bool):
            continue
        end = start + timedelta(minutes=float(value))
        if best is None or end > best:
            best = end
    return best
