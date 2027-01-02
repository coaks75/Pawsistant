"""Home Assistant tests of the optional event fields and of who logged an event.

These use real Home Assistant (the ``real_ha`` marker), so they run in the first pytest
process. The pure note reader is tested in ``tests/unit/test_event_fields.py``.
"""

from __future__ import annotations

import os
import pathlib
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from homeassistant.core import Context  # noqa: E402
from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402

from custom_components.pawsistant.const import DOMAIN  # noqa: E402

DOG_ID = "dog-biscuit"
PEOPLE = {"person.alex": ("user-alex", "Alex"), "person.sam": ("user-sam", "Sam")}

# Notes as the old dashboard package wrote them, with the 3 timestamp forms of the log.
LEGACY_EVENTS = [
    ("e-food", "food", 0.75, "3/4 cup, Alex", "2026-12-31T15:40:00-05:00"),
    ("e-food2", "food", 1.25, "1 1/4 cups, Sam", "2026-12-31T19:55:00.000Z"),
    ("e-skip", "food", 0, "Didn't eat, Alex", "2026-12-30T08:00:00-05:00"),
    ("e-poop", "poop", 3, "Soft, Alex", "2026-12-31T11:24:03.091730-05:00"),
    ("e-walk", "walk", 30, "30 min, Sam", "2026-12-30T09:00:00-05:00"),
    ("e-nap", "sleep", 158, "Nap 2h 38m, Alex", "2026-12-30T12:00:00-05:00"),
    ("e-night", "sleep", 556, "Night sleep 9h 16m, Alex", "2026-12-29T21:15:00-05:00"),
    ("e-nap2", "sleep", 45, "Nap 45m", "2026-12-29T14:00:00-05:00"),
    ("e-pee", "pee", None, "Alex", "2026-12-31T07:05:00-05:00"),
    ("e-pee2", "pee", None, "", "2026-12-31T06:05:00-05:00"),
    ("e-free", "walk", 20, "Met the neighbour's dog", "2026-12-28T09:00:00-05:00"),
    ("e-bob", "poop", 2, "Normal, Bob", "2026-12-28T10:00:00-05:00"),
]


def _add_people(hass) -> None:
    for entity_id, (user_id, name) in PEOPLE.items():
        hass.states.async_set(entity_id, "home", {"user_id": user_id, "friendly_name": name})


def _seed_storage(hass_storage) -> None:
    events = []
    for event_id, event_type, value, note, ts in LEGACY_EVENTS:
        event = {"id": event_id, "dog_id": DOG_ID, "event_type": event_type,
                 "timestamp": ts, "note": note}
        if value is not None:
            event["value"] = value
        events.append(event)
    hass_storage["pawsistant"] = {
        "version": 1, "minor_version": 1, "key": "pawsistant",
        "data": {"dogs": {DOG_ID: {"name": "Biscuit", "breed": "", "birth_date": "",
                                   "species": "Dog"}},
                 "known_years": [2026]},
    }
    hass_storage["pawsistant_events_2026"] = {
        "version": 1, "minor_version": 1, "key": "pawsistant_events_2026",
        "data": {"events": events},
    }


async def _setup(hass) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data={"initial_dog": {"name": "Biscuit"}})
    entry.add_to_hass(hass)
    hass.config.components.add("http")
    hass.config.components.add("frontend")
    with patch("custom_components.pawsistant._ensure_frontend_registered", new=AsyncMock()):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    return entry


def _events(hass_storage, year=2026) -> dict[str, dict]:
    return {e["id"]: e for e in hass_storage[f"pawsistant_events_{year}"]["data"]["events"]}


async def _log(hass, data, context=None):
    return await hass.services.async_call(
        DOMAIN, "log_event", {"dog": "Biscuit", **data}, blocking=True,
        return_response=True, context=context,
    )


# ── Filling the fields of old notes ─────────────────────────────────────────


async def test_setup_fills_the_fields_of_old_notes(hass, hass_storage, enable_custom_integrations):
    _seed_storage(hass_storage)
    _add_people(hass)
    before = {k: dict(v) for k, v in _events(hass_storage).items()}
    await _setup(hass)

    after = _events(hass_storage)
    assert after["e-food"]["created_by"] == "user-alex"
    assert after["e-food2"]["created_by"] == "user-sam"
    assert after["e-skip"]["created_by"] == "user-alex"
    assert after["e-poop"]["quality"] == "soft" and after["e-poop"]["created_by"] == "user-alex"
    assert after["e-walk"]["created_by"] == "user-sam"
    assert after["e-nap"]["sleep_kind"] == "nap"
    assert after["e-night"]["sleep_kind"] == "night"
    assert after["e-nap2"]["sleep_kind"] == "nap" and "created_by" not in after["e-nap2"]
    assert after["e-pee"]["created_by"] == "user-alex"
    # A note that states no field, an empty note, and a name that is not a person.
    assert after["e-free"] == before["e-free"]
    assert after["e-pee2"] == before["e-pee2"]
    assert after["e-bob"]["quality"] == "normal" and "created_by" not in after["e-bob"]

    # The note, the timestamp, the id and the value never change.
    for event_id, old in before.items():
        for key in ("id", "note", "timestamp", "value", "event_type", "dog_id"):
            assert after[event_id].get(key) == old.get(key), (event_id, key)
    assert hass_storage["pawsistant"]["data"]["notes_read"] == 1


async def test_the_fill_copies_the_storage_files_first(
    hass, hass_storage, enable_custom_integrations
):
    _seed_storage(hass_storage)
    _add_people(hass)
    entry = await _setup(hass)
    store = entry.runtime_data.store
    # hass_storage keeps the files in memory. Write 2 so the copy has files to copy.
    storage = hass.config.path(".storage")

    def _write() -> None:
        os.makedirs(storage, exist_ok=True)
        for name in ("pawsistant", "pawsistant_events_2026", "other_integration"):
            with open(os.path.join(storage, name), "w", encoding="utf-8") as f:
                f.write("{}")

    await hass.async_add_executor_job(_write)
    copied = await store._backup_files()
    assert copied.parent == pathlib.Path(hass.config.path("pawsistant_backups"))
    names = await hass.async_add_executor_job(lambda: sorted(p.name for p in copied.iterdir()))
    assert names == ["pawsistant", "pawsistant_events_2026"]


async def test_the_fill_runs_once_and_twice_is_safe(hass, hass_storage, enable_custom_integrations):
    _seed_storage(hass_storage)
    _add_people(hass)
    entry = await _setup(hass)
    store = entry.runtime_data.store
    first = dict(_events(hass_storage))
    assert await store.fill_fields_from_notes({"Alex": "user-alex"}) == 0  # marked as done
    store._meta.pop("notes_read")
    assert await store.fill_fields_from_notes({"Alex": "user-alex"}) == 0  # nothing left to add
    assert _events(hass_storage) == first


async def test_a_second_setup_does_not_fill_again(hass, hass_storage, enable_custom_integrations):
    _seed_storage(hass_storage)
    hass_storage["pawsistant"]["data"]["notes_read"] = 1
    _add_people(hass)
    await _setup(hass)
    assert "created_by" not in _events(hass_storage)["e-food"]


# ── Who logged it ───────────────────────────────────────────────────────────


async def test_log_event_stores_the_user_of_the_call(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    result = await _log(hass, {"event_type": "pee"}, context=Context(user_id="user-alex"))
    event = await _stored(hass, result["event_id"])
    assert event["created_by"] == "user-alex"


async def test_an_automation_stores_no_user(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    result = await _log(hass, {"event_type": "pee"})
    assert "created_by" not in await _stored(hass, result["event_id"])


async def _stored(hass, event_id):
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    return await entry.runtime_data.store.get_event(event_id)


# ── Quality and sleep kind ──────────────────────────────────────────────────


async def test_a_quality_sets_the_value(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    result = await _log(hass, {"event_type": "poop", "quality": "diarrhea"})
    event = await _stored(hass, result["event_id"])
    assert event["quality"] == "diarrhea" and event["value"] == 4


async def test_a_note_of_the_old_package_gives_the_fields(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    poop = await _log(hass, {"event_type": "poop", "value": 3, "note": "Soft, Alex"})
    nap = await _log(hass, {"event_type": "sleep", "value": 45, "note": "Nap 45m, Alex"})
    assert (await _stored(hass, poop["event_id"]))["quality"] == "soft"
    assert (await _stored(hass, nap["event_id"]))["sleep_kind"] == "nap"
    # The note stays as it was written.
    assert (await _stored(hass, poop["event_id"]))["note"] == "Soft, Alex"


async def test_a_field_on_the_wrong_type_is_ignored(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    result = await _log(hass, {"event_type": "walk", "value": 20, "quality": "soft",
                               "sleep_kind": "nap"})
    event = await _stored(hass, result["event_id"])
    assert "quality" not in event and "sleep_kind" not in event and event["value"] == 20


async def test_update_event_changes_and_removes_fields(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    poop = await _log(hass, {"event_type": "poop", "quality": "soft"})
    call = {"event_id": poop["event_id"]}
    await hass.services.async_call(DOMAIN, "update_event", {**call, "quality": "firm"}, blocking=True)
    assert (await _stored(hass, poop["event_id"]))["value"] == 1
    await hass.services.async_call(DOMAIN, "update_event", {**call, "value": 2}, blocking=True)
    assert (await _stored(hass, poop["event_id"]))["quality"] == "normal"
    await hass.services.async_call(DOMAIN, "update_event", {**call, "quality": ""}, blocking=True)
    assert "quality" not in await _stored(hass, poop["event_id"])

    nap = await _log(hass, {"event_type": "sleep", "value": 30, "sleep_kind": "nap"})
    await hass.services.async_call(
        DOMAIN, "update_event", {"event_id": nap["event_id"], "sleep_kind": "night"}, blocking=True
    )
    assert (await _stored(hass, nap["event_id"]))["sleep_kind"] == "night"


async def test_old_calls_work_as_before(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    result = await _log(hass, {"event_type": "walk", "value": 15, "note": "park"})
    event = await _stored(hass, result["event_id"])
    assert {k: event[k] for k in ("event_type", "value", "note")} == {
        "event_type": "walk", "value": 15, "note": "park"}
    assert not set(event) & {"quality", "sleep_kind"}


# ── The known years ─────────────────────────────────────────────────────────


async def test_a_new_year_is_saved_in_the_meta_file(hass, hass_storage, enable_custom_integrations):
    _seed_storage(hass_storage)
    hass_storage["pawsistant"]["data"]["notes_read"] = 1
    await _setup(hass)
    await _log(hass, {"event_type": "pee", "timestamp": "2027-01-01T07:07:00-05:00"})
    assert 2027 in hass_storage["pawsistant"]["data"]["known_years"]


# ── Export and import ───────────────────────────────────────────────────────


async def _export(hass) -> dict:
    response = await hass.services.async_call(
        DOMAIN, "export_data", {}, blocking=True, return_response=True
    )
    return response["data"]


async def _import(hass, document) -> dict:
    with patch("custom_components.pawsistant._ensure_frontend_registered", new=AsyncMock()):
        result = await hass.services.async_call(
            DOMAIN, "import_data", {"document": document}, blocking=True, return_response=True
        )
        await hass.async_block_till_done()
    return result


def _doc_events(document) -> dict[str, dict]:
    return {e["id"]: e for e in document["events"]}


async def test_export_and_import_keep_the_fields(hass, hass_storage, enable_custom_integrations):
    _seed_storage(hass_storage)
    _add_people(hass)
    await _setup(hass)
    exported = await _export(hass)
    events = _doc_events(exported)
    assert events["e-poop"]["quality"] == "soft"
    assert events["e-poop"]["created_by"] == "user-alex"

    # An import of the same document changes nothing.
    result = await _import(hass, exported)
    assert result["counts"]["events"].get("updated", 0) == 0


async def test_an_old_document_does_not_remove_the_fields(
    hass, hass_storage, enable_custom_integrations
):
    _seed_storage(hass_storage)
    _add_people(hass)
    await _setup(hass)
    exported = await _export(hass)
    old = dict(exported)
    old["events"] = [
        {k: v for k, v in e.items() if k not in ("quality", "sleep_kind", "created_by")}
        for e in exported["events"]
    ]
    # Change a note, so the event is updated and not only compared.
    for e in old["events"]:
        if e["id"] == "e-poop":
            e["note"] = "Soft, Alex (changed)"
    await _import(hass, old)
    event = await _stored(hass, "e-poop")
    assert event["note"] == "Soft, Alex (changed)"
    assert event["quality"] == "soft" and event["created_by"] == "user-alex"


async def test_an_unknown_quality_is_refused(hass, hass_storage, enable_custom_integrations):
    _seed_storage(hass_storage)
    await _setup(hass)
    exported = await _export(hass)
    exported["events"][0]["quality"] = "runny"
    result = await _import(hass, exported)
    assert any(p["path"].endswith(".quality") for p in result["problems"])


# ── The rows of the event log ───────────────────────────────────────────────


async def _rows(hass) -> dict[str, dict]:
    """Call the pawsistant/get_events handler with a stand-in connection.

    A real websocket client starts the http server, which leaves a thread behind on
    the oldest Home Assistant that the tests support.
    """
    from custom_components.pawsistant import _ws_handle_get_events

    connection = MagicMock()
    msg = {"id": 1, "type": "pawsistant/get_events", "dog_id": DOG_ID, "offset": 0,
           "limit": 50}
    _ws_handle_get_events(hass, connection, msg)
    await hass.async_block_till_done()
    connection.send_error.assert_not_called()
    result = connection.send_result.call_args.args[1]
    return {r["event_id"]: r for r in result["events"]}


async def test_the_rows_have_the_fields_and_the_name(
    hass, hass_storage, enable_custom_integrations
):
    _seed_storage(hass_storage)
    _add_people(hass)
    await _setup(hass)
    rows = await _rows(hass)
    assert rows["e-poop"]["quality"] == "soft"
    assert rows["e-poop"]["created_by_name"] == "Alex"
    assert rows["e-poop"]["note_repeats"] is True
    assert rows["e-nap"]["sleep_kind"] == "nap" and rows["e-nap"]["value"] == 158
    assert "note_repeats" not in rows["e-free"]
    assert "note_repeats" not in rows["e-bob"]  # the note names someone who is not a person
    assert "created_by" not in rows["e-poop"]  # the row has the name, not the user id


async def test_a_renamed_person_shows_the_new_name(
    hass, hass_storage, enable_custom_integrations
):
    _seed_storage(hass_storage)
    _add_people(hass)
    await _setup(hass)
    hass.states.async_set(
        "person.alex", "home", {"user_id": "user-alex", "friendly_name": "Alexandra"}
    )
    rows = await _rows(hass)
    assert rows["e-food"]["created_by_name"] == "Alexandra"
    # The note still names Alex, who is no longer a person, so the card shows the note.
    assert "note_repeats" not in rows["e-food"]


async def test_the_timeline_sensor_has_the_same_rows(hass, hass_storage, enable_custom_integrations):
    await _setup(hass)
    _add_people(hass)
    now = dt_util.now() - timedelta(minutes=5)
    await _log(hass, {"event_type": "poop", "quality": "soft", "timestamp": now.isoformat()},
               context=Context(user_id="user-sam"))
    timeline = next(
        s for s in hass.states.async_all("sensor")
        if s.attributes.get("dog") == "Biscuit" and s.entity_id.endswith("recent_timeline")
    )
    row = timeline.attributes["events"][0]
    assert row["quality"] == "soft" and row["value"] == 3 and row["created_by_name"] == "Sam"


async def test_load_repairs_a_missing_year(hass, hass_storage, enable_custom_integrations):
    """Data from before 2.101.0 can have events in a year that known_years does not list."""
    _seed_storage(hass_storage)
    hass_storage["pawsistant"]["data"]["notes_read"] = 1
    year = dt_util.now().year
    hass_storage["pawsistant"]["data"]["known_years"] = [year - 1]
    hass_storage[f"pawsistant_events_{year}"] = {
        "version": 1, "minor_version": 1, "key": f"pawsistant_events_{year}",
        "data": {"events": [{"id": "e-now", "dog_id": DOG_ID, "event_type": "pee",
                             "timestamp": dt_util.now().isoformat(), "note": ""}]},
    }
    await _setup(hass)
    assert year in hass_storage["pawsistant"]["data"]["known_years"]


async def test_most_recent_sensor_has_the_type_and_the_details(
    hass, hass_storage, enable_custom_integrations
):
    """The menus read the "Last" line from the Most Recent sensor of a type."""
    await _setup(hass)
    _add_people(hass)
    await _log(hass, {"event_type": "poop", "quality": "soft"}, context=Context(user_id="user-sam"))
    await hass.async_block_till_done()
    sensor = next(
        s for s in hass.states.async_all("sensor")
        if s.attributes.get("dog") == "Biscuit" and s.attributes.get("event_type") == "poop"
        and s.attributes.get("device_class") == "timestamp"
    )
    assert sensor.attributes["quality"] == "soft"
    assert sensor.attributes["value"] == 3
    assert sensor.attributes["created_by_name"] == "Sam"
    assert "created_by" not in sensor.attributes
    # A type with no event yet still says its type, so the card can find it.
    walk = [
        s for s in hass.states.async_all("sensor")
        if s.attributes.get("dog") == "Biscuit" and s.attributes.get("event_type") == "walk"
        and s.attributes.get("device_class") == "timestamp"
    ]
    assert len(walk) == 1 and "value" not in walk[0].attributes
