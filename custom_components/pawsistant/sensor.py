"""Sensor platform for Pawsistant integration.

All sensors read from PawsistantCoordinator.data which has the shape:
    { "<dog_id>": [ {event_dict}, ... ] }   (newest-first)

Backward-compatible entity IDs are preserved so existing HA dashboards and
automations continue to work:
    sensor.<dog_name_slug>_most_recent_pee
    sensor.<dog_name_slug>_daily_pee_count
    sensor.<dog_name_slug>_poop_count_today
    sensor.<dog_name_slug>_weight
    sensor.<dog_name_slug>_days_since_medicine
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfMass, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util

from .event_rows import event_row, people_by_id, people_by_name
from . import sleep as sleep_rules
from . import medicines as med_rules
from . import totals
from .pictures import PICTURE_URL
from .const import DEFAULT_SPECIES, DOMAIN
from .coordinator import PawsistantCoordinator

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# MDI icon map keyed by event_type string
EVENT_TYPE_ICONS: dict[str, str] = {
    "food": "mdi:food-drumstick",
    "treat": "mdi:cookie",
    "walk": "mdi:walk",
    "pee": "mdi:water",
    "poop": "mdi:emoticon-poop",
    "teeth": "mdi:toothbrush",
    "grooming": "mdi:content-cut",
    "training": "mdi:school",
    "medicine": "mdi:pill",
    "weight": "mdi:scale-bathroom",
    "water": "mdi:cup-water",
    "sleep": "mdi:sleep",
    "vaccine": "mdi:needle",
    "sick": "mdi:emoticon-sick",
}
MOST_RECENT_EVENT_TYPES: list[str] = [
    "food",
    "treat",
    "walk",
    "pee",
    "poop",
    "water",
    "sleep",
    "teeth",
    "grooming",
    "training",
    "medicine",
    "vaccine",
    "sick",
]

# Sensor types that show "count today"
DAILY_COUNT_EVENT_TYPES: list[str] = [
    "food",
    "treat",
    "walk",
    "pee",
    "poop",
    "water",
]


# ---------------------------------------------------------------------------
# Utility functions
# ---------------------------------------------------------------------------


def _slug(name: str) -> str:
    """Convert a name to a lowercase, underscore-separated slug."""
    return name.lower().replace(" ", "_")


def _to_datetime(ts: Any) -> datetime:
    """Parse an event timestamp to a timezone-aware datetime.

    Accepts:
    - ISO 8601 string (from local store)
    - datetime object (already parsed)
    - numeric: milliseconds if > 1e12, else seconds (legacy Firebase format)
    """
    if isinstance(ts, datetime):
        return ts if ts.tzinfo is not None else ts.replace(tzinfo=timezone.utc)
    if isinstance(ts, str):
        try:
            dt = datetime.fromisoformat(ts)
            return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
        except (ValueError, TypeError):
            pass
    # Numeric fallback
    try:
        numeric = float(ts)
        if numeric > 1e12:
            numeric /= 1000
        return datetime.fromtimestamp(numeric, tz=timezone.utc)
    except (TypeError, ValueError, OSError):
        return datetime.min.replace(tzinfo=timezone.utc)


def _get_most_recent_event(
    events: list[dict[str, Any]], event_type: str
) -> dict[str, Any] | None:
    """Return the event with the latest timestamp for *event_type*, or None.

    Uses _to_datetime() for comparison so mixed timezone offsets are handled
    correctly regardless of the order events appear in the list.
    """
    matching = [e for e in events if e.get("event_type") == event_type]
    if not matching:
        return None
    return max(matching, key=lambda e: _to_datetime(e.get("timestamp")))


def _count_today(events: list[dict[str, Any]], event_type: str) -> int:
    """Count events of *event_type* that occurred today (local timezone)."""
    today = dt_util.now().date()
    count = 0
    for event in events:
        if event.get("event_type") != event_type:
            continue
        event_date = (
            _to_datetime(event.get("timestamp"))
            .astimezone(dt_util.DEFAULT_TIME_ZONE)
            .date()
        )
        if event_date == today:
            count += 1
    return count


def _days_since(events: list[dict[str, Any]], event_type: str) -> float | None:
    """Return decimal days since the most recent *event_type* event, or None."""
    event = _get_most_recent_event(events, event_type)
    if event is None:
        return None
    delta = dt_util.now() - _to_datetime(event.get("timestamp"))
    return round(delta.total_seconds() / 86400, 1)


def _per_type_metric_maps(
    events: list[dict[str, Any]],
) -> tuple[dict[str, int], dict[str, float], dict[str, str]]:
    """Compute per-event-type metric maps in a single pass over *events*.

    Returns three dicts keyed by event_type, covering every type present in
    the dog's events so the card can render daily_count / days_since /
    hours_since for *any* type (built-in or custom):

    * ``daily_counts``  — count of events that occurred today (local tz)
    * ``days_since``    — decimal days since the most recent event
    * ``last_event_ts`` — ISO timestamp (local tz) of the most recent event

    These power the button-card metric badges. Without them the card could
    only show counts for pee/poop and could never show hours_since, and any
    custom event type was unsupported.
    """
    now = dt_util.now()
    today = now.date()
    daily_counts: dict[str, int] = {}
    most_recent: dict[str, datetime] = {}

    for event in events:
        etype = event.get("event_type")
        if not etype:
            continue
        ts = _to_datetime(event.get("timestamp"))
        local_ts = ts.astimezone(dt_util.DEFAULT_TIME_ZONE)
        if local_ts.date() == today:
            daily_counts[etype] = daily_counts.get(etype, 0) + 1
        if etype not in most_recent or ts > most_recent[etype]:
            most_recent[etype] = ts

    days_since: dict[str, float] = {}
    last_event_ts: dict[str, str] = {}
    for etype, ts in most_recent.items():
        days_since[etype] = round((now - ts).total_seconds() / 86400, 1)
        last_event_ts[etype] = ts.astimezone(dt_util.DEFAULT_TIME_ZONE).isoformat()
        # Surface a 0 for types that have events historically but none today,
        # so a daily_count badge reads "0 today" rather than disappearing.
        daily_counts.setdefault(etype, 0)

    return daily_counts, days_since, last_event_ts


# ---------------------------------------------------------------------------
# Sensor descriptions (typed dataclasses)
# ---------------------------------------------------------------------------


@dataclass(kw_only=True)
class PawsistantMostRecentSensorDescription(SensorEntityDescription):
    """Describe a Pawsistant most-recent-event sensor."""

    event_type: str = ""


@dataclass(kw_only=True)
class PawsistantDailyCountSensorDescription(SensorEntityDescription):
    """Describe a Pawsistant daily-count sensor."""

    event_type: str = ""


# ---------------------------------------------------------------------------
# Platform setup
# ---------------------------------------------------------------------------


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Pawsistant sensor entities from a config entry."""
    coordinator: PawsistantCoordinator = entry.runtime_data
    entities: list[SensorEntity] = []

    dogs = coordinator.store.get_dogs()  # {dog_id: {name, breed, birth_date}}

    for dog_id, dog_info in dogs.items():
        dog_name = dog_info["name"]
        species = dog_info.get("species", DEFAULT_SPECIES) or DEFAULT_SPECIES
        slug = _slug(dog_name)

        # ------------------------------------------------------------------
        # Most-recent-event sensors
        # ------------------------------------------------------------------
        for event_type in MOST_RECENT_EVENT_TYPES:
            display_name = event_type.replace("_", " ").title()
            description = PawsistantMostRecentSensorDescription(
                key=f"most_recent_{event_type}",
                name=f"Most Recent {display_name}",
                icon=EVENT_TYPE_ICONS.get(event_type, "mdi:paw"),
                device_class=SensorDeviceClass.TIMESTAMP,
                event_type=event_type,
            )
            entities.append(
                PawsistantMostRecentSensor(coordinator, description, dog_id, dog_name, species)
            )

        # ------------------------------------------------------------------
        # Daily-count sensors
        # ------------------------------------------------------------------
        for event_type in DAILY_COUNT_EVENT_TYPES:
            # Backward-compatible: "walk" → "walks" in the key
            display_key = event_type + "s" if event_type == "walk" else event_type
            description = PawsistantDailyCountSensorDescription(
                key=f"daily_{display_key}_count",
                name=f"Daily {event_type.replace('_', ' ').title()} Count",
                icon=EVENT_TYPE_ICONS.get(event_type, "mdi:paw"),
                state_class=SensorStateClass.TOTAL,
                event_type=event_type,
            )
            entities.append(
                PawsistantDailyCountSensor(coordinator, description, dog_id, dog_name, species)
            )

        # ------------------------------------------------------------------
        # Weight sensor
        # ------------------------------------------------------------------
        entities.append(PawsistantWeightSensor(coordinator, dog_id, dog_name, species))

        # ------------------------------------------------------------------
        # Days-since sensors for all event types with metric=days_since
        # ------------------------------------------------------------------
        button_metrics = coordinator.store.get_button_metrics()
        event_type_names = coordinator.store.get_event_types()
        for et, metric in button_metrics.items():
            if metric == "days_since":
                et_info = event_type_names.get(et, {})
                et_name = et_info.get("name", et.replace("_", " ").title())
                entities.append(
                    PawsistantDaysSinceSensor(coordinator, dog_id, dog_name, et, et_name, species)
                )

        # ------------------------------------------------------------------
        # Recent timeline sensor (last 24h events for dashboard)
        # ------------------------------------------------------------------
        entities.append(PawsistantRecentTimelineSensor(coordinator, dog_id, dog_name, species))

        # ------------------------------------------------------------------
        # Sleep state (asleep or awake)
        # ------------------------------------------------------------------
        entities.append(PawsistantSleepStateSensor(coordinator, dog_id, dog_name, species))

        # ------------------------------------------------------------------
        # Medicine next due (the medicines of the pet, with their due state)
        # ------------------------------------------------------------------
        entities.append(PawsistantMedicineSensor(coordinator, dog_id, dog_name, species))

        # ------------------------------------------------------------------
        # Totals of today (food, walks and sleep)
        # ------------------------------------------------------------------
        for cls in (PawsistantFoodTotalSensor, PawsistantWalkTotalSensor, PawsistantSleepTotalSensor):
            entities.append(cls(coordinator, dog_id, dog_name, species))

    async_add_entities(entities)


# ---------------------------------------------------------------------------
# Helper mixin for device_info
# ---------------------------------------------------------------------------


class _PawsistantSensorBase(CoordinatorEntity[PawsistantCoordinator], SensorEntity):
    """Base class providing shared dog-device binding."""

    _attr_has_entity_name = True

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        """Initialise with coordinator and dog identity."""
        super().__init__(coordinator)
        self._dog_id = dog_id
        self._dog_name = dog_name
        self._species = species or DEFAULT_SPECIES
        self._attr_device_info = coordinator.get_device_info(dog_id, dog_name, self._species)

    def _dog_events(self) -> list[dict[str, Any]]:
        """Shortcut to this dog's event list from coordinator data."""
        if self.coordinator.data is None:
            return []
        return self.coordinator.data.get(self._dog_id, [])

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Expose the dog name, species, event type registry, button metrics,
        and shown_types on every sensor so the card can render dynamic metadata."""
        attrs = {
            "dog": self._dog_name,
            "dog_id": self._dog_id,
            "species": self._species,
            "event_types": self.coordinator.event_types,
            "button_metrics": self.coordinator.button_metrics,
        }
        # Include server-side shown_types if set for this dog
        shown = self.coordinator.store.get_shown_types(self._dog_name)
        if shown is not None:
            attrs["shown_types"] = shown
        return attrs


# ---------------------------------------------------------------------------
# Concrete sensor classes
# ---------------------------------------------------------------------------


class PawsistantMostRecentSensor(_PawsistantSensorBase):
    """Sensor: timestamp of the most recent event of a given type."""

    entity_description: PawsistantMostRecentSensorDescription

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        description: PawsistantMostRecentSensorDescription,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        """Initialise the sensor."""
        super().__init__(coordinator, dog_id, dog_name, species)
        self.entity_description = description
        # Unique ID anchored to dog_id so it survives dog renames
        self._attr_unique_id = f"pawsistant_{dog_id}_{description.key}"

    @property
    def native_value(self) -> datetime | None:
        """Return the most recent event timestamp (timezone-aware datetime).

        SensorDeviceClass.TIMESTAMP requires a datetime, not a string.
        HA will display it in the user's configured timezone automatically.
        """
        event = _get_most_recent_event(
            self._dog_events(), self.entity_description.event_type
        )
        if event is None:
            return None
        return _to_datetime(event.get("timestamp"))

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Return event_id and optional note/value as extra attributes.

        ``event_type`` says which type the sensor covers, so the card finds the sensor
        by its attributes. The optional fields and the name of the person who logged
        the event fill the "Last" line of a menu.
        """
        attrs: dict[str, Any] = {**super().extra_state_attributes}
        attrs["event_type"] = self.entity_description.event_type
        event = _get_most_recent_event(
            self._dog_events(), self.entity_description.event_type
        )
        if event is None:
            return attrs
        attrs["event_id"] = event.get("id", "")
        if event.get("note"):
            attrs["note"] = event["note"]
        if event.get("value") is not None:
            attrs["value"] = event["value"]
        for key in ("quality", "sleep_kind", "medicine_id"):
            if event.get(key):
                attrs[key] = event[key]
        medicine = self.coordinator.store.medicine_names().get(event.get("medicine_id") or "")
        if medicine:
            attrs["medicine"] = medicine
        name = people_by_id(self.hass).get(event.get("created_by") or "")
        if name:
            attrs["created_by_name"] = name
        return attrs


class PawsistantDailyCountSensor(_PawsistantSensorBase):
    """Sensor: count of events of a given type today."""

    entity_description: PawsistantDailyCountSensorDescription

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        description: PawsistantDailyCountSensorDescription,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        """Initialise the sensor."""
        super().__init__(coordinator, dog_id, dog_name, species)
        self.entity_description = description
        self._attr_unique_id = f"pawsistant_{dog_id}_{description.key}"

    @property
    def native_value(self) -> int:
        """Return the count of matching events today."""
        return _count_today(self._dog_events(), self.entity_description.event_type)


class PawsistantWeightSensor(_PawsistantSensorBase):
    """Sensor: most recent weight value (lbs)."""

    _attr_native_unit_of_measurement = UnitOfMass.POUNDS
    _attr_device_class = SensorDeviceClass.WEIGHT
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_icon = "mdi:scale-bathroom"

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        """Initialise the sensor."""
        super().__init__(coordinator, dog_id, dog_name, species)
        self._attr_unique_id = f"pawsistant_{dog_id}_weight"
        self._attr_name = "Weight"

    @property
    def native_value(self) -> float | None:
        """Return the most recent weight in lbs, or None if no record exists."""
        event = _get_most_recent_event(self._dog_events(), "weight")
        if event is None:
            return None
        val = event.get("value")
        return float(val) if val is not None else None


class PawsistantDaysSinceSensor(_PawsistantSensorBase):
    """Sensor: days since the last event of a given type was logged.

    Generic version — works for any event_type (medicine, teeth, vaccine, etc.).
    Used for reminder automations: if this value exceeds the expected
    interval the automation can fire a notification.
    """

    _attr_native_unit_of_measurement = UnitOfTime.DAYS
    _attr_device_class = SensorDeviceClass.DURATION
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        event_type: str,
        event_type_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        """Initialise the sensor.

        Args:
            event_type: The event_type key (e.g. 'medicine', 'teeth').
            event_type_name: Human-readable name (e.g. 'Medicine', 'Teeth').
        """
        super().__init__(coordinator, dog_id, dog_name, species)
        self._event_type = event_type
        self._event_type_name = event_type_name
        self._attr_unique_id = f"pawsistant_{dog_id}_days_since_{event_type}"
        self._attr_name = f"Days Since {event_type_name}"
        self._attr_icon = EVENT_TYPE_ICONS.get(event_type, "mdi:clock-outline")

    @property
    def native_value(self) -> float | None:
        """Return decimal days since the last event of this type, or None."""
        return _days_since(self._dog_events(), self._event_type)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Return the last event note as an attribute."""
        attrs: dict[str, Any] = {**super().extra_state_attributes}
        event = _get_most_recent_event(self._dog_events(), self._event_type)
        if event is None:
            return attrs
        if event.get("note"):
            attrs["note"] = event["note"]
        if event.get("id"):
            attrs["event_id"] = event["id"]
        return attrs


class PawsistantRecentTimelineSensor(_PawsistantSensorBase):
    """Sensor: count of events in the last 24 hours.

    The state is the count.  The ``events`` extra-state-attribute carries a
    list of dicts (newest-first), made by :func:`event_rows.event_row`.
    Dashboard markdown cards can iterate ``state_attr(...)['events']`` to
    render a chronological timeline.
    """

    _attr_icon = "mdi:timeline-clock"

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        super().__init__(coordinator, dog_id, dog_name, species)
        self._attr_unique_id = f"pawsistant_{dog_id}_recent_timeline"
        self._attr_name = "Recent Timeline"

    def _recent_events(self) -> list[dict[str, Any]]:
        """Return events from the last 24 hours, sorted newest-first."""
        cutoff = dt_util.now() - timedelta(hours=24)
        result = []
        for event in self._dog_events():
            ts = _to_datetime(event.get("timestamp"))
            if ts >= cutoff:
                result.append(event)
        # Sort by timestamp descending (newest first)
        result.sort(key=lambda e: _to_datetime(e.get("timestamp")), reverse=True)
        return result

    @property
    def native_value(self) -> int:
        return len(self._recent_events())

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        events = self._recent_events()
        names, user_ids = people_by_id(self.hass), people_by_name(self.hass)
        medicine_names = self.coordinator.store.medicine_names()
        timeline = [
            event_row(e, _to_datetime(e.get("timestamp")), names, user_ids, medicine_names)
            for e in events
        ]
        daily_counts, days_since, last_event_ts = _per_type_metric_maps(
            self._dog_events()
        )
        return {
            **super().extra_state_attributes,
            "events": timeline,
            "daily_counts": daily_counts,
            "days_since": days_since,
            "last_event_ts": last_event_ts,
        }


class PawsistantSleepStateSensor(_PawsistantSensorBase):
    """Sensor: ``asleep`` while a sleep is in progress, else ``awake``.

    The card finds it by the attribute ``pawsistant_sensor: sleep_state``. The
    attributes give the start of the sleep in progress, the end of the last sleep and
    the night hours, so the Sleep menu can show nap or night before a save. The attribute
    ``pictures`` gives the pictures of the pet, which the card shows.
    """

    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = ["asleep", "awake"]
    # The addresses of the pictures are of no use in the history.
    _unrecorded_attributes = frozenset({"pictures"})
    _attr_translation_key = "sleep_state"

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        super().__init__(coordinator, dog_id, dog_name, species)
        self._attr_unique_id = f"pawsistant_{dog_id}_sleep_state"
        self._attr_name = "Sleep State"

    def _active(self) -> dict[str, Any] | None:
        return self.coordinator.store.get_active_sleep(self._dog_id)

    @property
    def native_value(self) -> str:
        return "asleep" if self._active() else "awake"

    @property
    def icon(self) -> str:
        return "mdi:sleep" if self._active() else "mdi:sleep-off"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        active = self._active()
        night_start, night_end = self.coordinator.store.get_night_hours()
        woke = sleep_rules.awake_since(self._dog_events(), dt_util.get_default_time_zone())
        attrs: dict[str, Any] = {
            **super().extra_state_attributes,
            "pawsistant_sensor": "sleep_state",
            "sleeping_since": (active or {}).get("since"),
            "awake_since": woke.isoformat() if woke and not active else None,
            "night_start": night_start,
            "night_end": night_end,
            "pictures": {
                slot: {
                    "url": PICTURE_URL.format(file=pic["file"]),
                    "animated": pic["animated"],
                    "ms": pic["ms"],
                    "size": pic["size"],
                }
                for slot, pic in self.coordinator.store.get_pictures(self._dog_id).items()
            },
        }
        started_by = (active or {}).get("started_by")
        if started_by:
            name = people_by_id(self.hass).get(started_by)
            if name:
                attrs["started_by_name"] = name
        return attrs


class PawsistantMedicineSensor(_PawsistantSensorBase):
    """Sensor: the day the next medicine dose is due, the earliest of all medicines.

    The state is None when no repeating medicine has a dose yet. The attribute
    ``medicines`` lists every medicine of the pet that is not removed, with its
    schedule, its last dose, its next due day and the days left (negative when
    overdue). The card finds the sensor by ``pawsistant_sensor: medicines``.
    """

    _attr_device_class = SensorDeviceClass.DATE
    _attr_icon = "mdi:pill"

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        super().__init__(coordinator, dog_id, dog_name, species)
        self._attr_unique_id = f"pawsistant_{dog_id}_medicine_next_due"
        self._attr_name = "Medicine Next Due"

    def _items(self) -> list[dict[str, Any]]:
        return med_rules.due_list(
            self.coordinator.store.get_medicines(),
            self._dog_id,
            self._dog_events(),
            dt_util.now().date(),
            dt_util.get_default_time_zone(),
        )

    @property
    def native_value(self):
        dues = [item["next_due"] for item in self._items() if item["next_due"]]
        return datetime.fromisoformat(min(dues)).date() if dues else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            **super().extra_state_attributes,
            "pawsistant_sensor": "medicines",
            "medicines": self._items(),
        }


class _PawsistantDayTotalSensor(_PawsistantSensorBase):
    """Base of the sensors that add up the events of today.

    The state is a total that starts again at midnight. ``last_reset`` tells the
    statistics of Home Assistant so, and they stay right when an event is deleted. The card
    finds a sensor by its ``pawsistant_sensor`` attribute.
    """

    _attr_state_class = SensorStateClass.TOTAL
    _key: str
    _label: str

    def __init__(
        self,
        coordinator: PawsistantCoordinator,
        dog_id: str,
        dog_name: str,
        species: str = DEFAULT_SPECIES,
    ) -> None:
        super().__init__(coordinator, dog_id, dog_name, species)
        self._attr_unique_id = f"pawsistant_{dog_id}_{self._key}"
        self._attr_name = self._label

    @property
    def last_reset(self) -> datetime:
        return dt_util.start_of_local_day()

    def _details(self) -> dict[str, Any]:
        """Return the attributes that only this sensor has."""
        raise NotImplementedError

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            **super().extra_state_attributes,
            "pawsistant_sensor": self._key,
            **self._details(),
        }


class PawsistantFoodTotalSensor(_PawsistantDayTotalSensor):
    """Sensor: the cups eaten today, with the meals and the last 7 days as attributes."""

    _key = "daily_food_amount"
    _label = "Daily Food Amount"
    _attr_icon = "mdi:bowl-mix"
    _attr_native_unit_of_measurement = "cups"

    def _days(self) -> list[dict[str, Any]]:
        return totals.food_by_day(
            self._dog_events(), dt_util.now().date(), dt_util.get_default_time_zone()
        )

    @property
    def native_value(self) -> float:
        return self._days()[0]["cups"]

    def _details(self) -> dict[str, Any]:
        days = self._days()
        return {"meals": days[0]["meals"], "days": days}


class PawsistantWalkTotalSensor(_PawsistantDayTotalSensor):
    """Sensor: the minutes walked today, with the number of walks as an attribute."""

    _key = "daily_walk_minutes"
    _label = "Daily Walk Minutes"
    _attr_icon = "mdi:walk"
    _attr_device_class = SensorDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.MINUTES

    def _totals(self) -> dict[str, int]:
        return totals.walks_on(
            self._dog_events(), dt_util.now().date(), dt_util.get_default_time_zone()
        )

    @property
    def native_value(self) -> int:
        return self._totals()["minutes"]

    def _details(self) -> dict[str, Any]:
        return {"walks": self._totals()["walks"]}


class PawsistantSleepTotalSensor(_PawsistantDayTotalSensor):
    """Sensor: the hours of the sleeps that ended today, with the naps as an attribute."""

    _key = "daily_sleep_hours"
    _label = "Daily Sleep Hours"
    _attr_icon = "mdi:sleep"
    _attr_device_class = SensorDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.HOURS

    def _totals(self) -> dict[str, Any]:
        return totals.sleep_on(
            self._dog_events(),
            dt_util.now().date(),
            dt_util.get_default_time_zone(),
            self.coordinator.store.get_night_hours(),
        )

    @property
    def native_value(self) -> float:
        return self._totals()["hours"]

    def _details(self) -> dict[str, Any]:
        return {"naps": self._totals()["naps"]}
