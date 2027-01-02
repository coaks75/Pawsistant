"""Medicine reminders on phones.

Once a day, at the time that the user chose, each medicine that is due or overdue sends 1
notification to each chosen phone. It comes again each day until a dose is logged. The
button "Given" logs a dose at the time of the tap, for the person of that phone.

The name of the button action has the medicine and the day it was due. A tap logs a dose
only while that day is still the next due day, so 2 people who both tap log 1 dose.
"""

from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Awaitable, Callable
from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.translation import async_get_translations
from homeassistant.util import dt as dt_util

from . import medicines as med_rules
from .const import DOMAIN

if TYPE_CHECKING:
    from .coordinator import PawsistantCoordinator

_LOGGER = logging.getLogger(__name__)

ACTION_EVENT = "mobile_app_notification_action"
PHONE_PREFIX = "mobile_app_"
ACTION_RE = re.compile(r"^PAWSISTANT_GIVEN_(?P<med>.+)_(?P<due>\d{4}-\d{2}-\d{2})$")

LogDose = Callable[[str, str, str | None], Awaitable[Any]]


def given_action(med_id: str, due: str) -> str:
    """Return the name of the Given action for a medicine that was due on *due*."""
    return f"PAWSISTANT_GIVEN_{med_id}_{due}"


def phone_services(hass: HomeAssistant) -> list[str]:
    """Return the notify services of the phones with the Home Assistant app."""
    services = hass.services.async_services().get("notify", {})
    return sorted(name for name in services if name.startswith(PHONE_PREFIX))


async def find_dashboard(hass: HomeAssistant) -> str:
    """Return the path of the first dashboard view with a Pawsistant card, or ''."""
    dashboards = getattr(hass.data.get("lovelace"), "dashboards", None) or {}
    for url_path, dashboard in list(dashboards.items()):
        try:
            config = await dashboard.async_load(False)
        except Exception:  # noqa: BLE001 - a dashboard with no config raises
            continue
        for index, view in enumerate((config or {}).get("views") or []):
            if "custom:pawsistant-" in str(view):
                return f"/{url_path or 'lovelace'}/{view.get('path') or index}"
    return ""


class MedicineReminders:
    """Send the reminders of all pets, and log a dose for the Given button."""

    def __init__(
        self, hass: HomeAssistant, coordinator: PawsistantCoordinator, log_dose: LogDose
    ) -> None:
        self._hass = hass
        self._coord = coordinator
        self._log_dose = log_dose
        self._unsub_time: CALLBACK_TYPE | None = None
        self._unsubs: list[CALLBACK_TYPE] = []
        self._lock = asyncio.Lock()
        # The medicines with a notification on the phones, and the day each was due.
        self._sent: dict[str, str] = {}

    @callback
    def start(self) -> None:
        """Start the daily timer and listen for the Given button."""
        self._unsubs = [
            self._hass.bus.async_listen(ACTION_EVENT, self._on_action),
            self._coord.async_add_listener(self._on_update),
            async_at_started(self._hass, self._catch_up),
        ]
        self.schedule()

    @callback
    def stop(self) -> None:
        """Stop everything, at the unload of the entry."""
        if self._unsub_time:
            self._unsub_time()
            self._unsub_time = None
        for unsub in self._unsubs:
            unsub()
        self._unsubs = []

    @callback
    def schedule(self) -> None:
        """Set the daily timer to the stored time. Call it again after a change."""
        if self._unsub_time:
            self._unsub_time()
            self._unsub_time = None
        settings = self._coord.store.get_reminders()
        if settings["phones"]:
            hour, minute = (int(part) for part in settings["time"].split(":")[:2])
            self._unsub_time = async_track_time_change(
                self._hass, self._on_time, hour=hour, minute=minute, second=0
            )

    async def _on_time(self, _now: datetime) -> None:
        await self.send_due()

    async def _catch_up(self, _hass: HomeAssistant) -> None:
        """Send the reminders of today if Home Assistant was off at the set time."""
        settings = self._coord.store.get_reminders()
        now = dt_util.now()
        if (
            settings["phones"]
            and settings["last_sent"]
            and settings["last_sent"] != now.date().isoformat()
            and now.strftime("%H:%M") > settings["time"]
        ):
            await self.send_due()

    def _items(self, dog_id: str) -> list[dict[str, Any]]:
        return med_rules.due_list(
            self._coord.store.get_medicines(),
            dog_id,
            (self._coord.data or {}).get(dog_id, []),
            dt_util.now().date(),
            dt_util.get_default_time_zone(),
        )

    def _next_due(self, med_id: str) -> tuple[str, str] | None:
        """Return ``(dog_id, next due day)`` of a medicine, or None."""
        for dog_id in self._coord.store.get_dogs():
            for item in self._items(dog_id):
                if item["id"] == med_id and item["next_due"]:
                    return dog_id, item["next_due"]
        return None

    async def _texts(self) -> dict[str, str]:
        prefix = f"component.{DOMAIN}.common."
        found = await async_get_translations(
            self._hass, self._hass.config.language, "common", [DOMAIN]
        )
        return {key.removeprefix(prefix): text for key, text in found.items()}

    def _date(self, value: str) -> str:
        day = date.fromisoformat(value[:10])
        if self._hass.config.language.startswith("en"):
            return f"{day:%B} {day.day}"
        return day.isoformat()

    async def send_due(self) -> None:
        """Send 1 notification for each medicine that is due or overdue."""
        store = self._coord.store
        await store.set_reminders(last_sent=dt_util.now().date().isoformat())
        texts = await self._texts()
        path = store.get_reminders()["path"]
        for dog_id, dog in store.get_dogs().items():
            for item in self._items(dog_id):
                if item["days_left"] is None or item["days_left"] > 0:
                    continue
                key = "reminder_today" if item["days_left"] == 0 else "reminder_overdue"
                data: dict[str, Any] = {
                    "tag": self._tag(item["id"]),
                    "actions": [
                        {
                            "action": given_action(item["id"], item["next_due"]),
                            "title": texts["reminder_given"],
                        }
                    ],
                }
                if path:
                    # iPhone reads url, Android reads clickAction.
                    data |= {"url": path, "clickAction": path}
                self._sent[item["id"]] = item["next_due"]
                await self._send(
                    texts[key].format(
                        due=self._date(item["next_due"]), last=self._date(item["last_dose"])
                    ),
                    f"{dog.get('name', '')}: {item['name']}",
                    data,
                )

    async def send_test(self) -> None:
        """Send a message that changes nothing, to each chosen phone."""
        await self._send((await self._texts())["reminder_test"], "Pawsistant", {})

    @staticmethod
    def _tag(med_id: str) -> str:
        return f"pawsistant-medicine-{med_id}"

    async def _send(self, message: str, title: str | None, data: dict[str, Any]) -> None:
        """Send to each phone. A phone that fails does not stop the others."""
        for phone in self._coord.store.get_reminders()["phones"]:
            payload: dict[str, Any] = {"message": message, "data": data}
            if title:
                payload["title"] = title
            try:
                await self._hass.services.async_call("notify", phone, payload, blocking=True)
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("The medicine reminder did not reach notify.%s: %s", phone, err)

    @callback
    def _on_update(self) -> None:
        """Clear a notification when its dose is logged or its medicine is removed."""
        for med_id, due in list(self._sent.items()):
            found = self._next_due(med_id)
            if found is None or found[1] != due:
                del self._sent[med_id]
                self._hass.async_create_task(
                    self._send("clear_notification", None, {"tag": self._tag(med_id)})
                )

    async def _on_action(self, event: Event) -> None:
        """Log a dose for a tap on Given."""
        match = ACTION_RE.match(str(event.data.get("action", "")))
        if match is None:
            return
        med_id = match["med"]
        async with self._lock:
            found = self._next_due(med_id)
            if found is None or found[1] != match["due"]:
                _LOGGER.info("A Given button was tapped, but the dose is logged already")
                return
            await self._log_dose(found[0], med_id, event.context.user_id)
