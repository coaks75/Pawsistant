---
title: Data model
summary: The storage files of Pawsistant, the records in them, and the export and import.
implements:
  - custom_components/pawsistant/store.py
  - custom_components/pawsistant/import_export.py
  - custom_components/pawsistant/event_fields.py
  - custom_components/pawsistant/event_rows.py
  - custom_components/pawsistant/sleep.py
  - custom_components/pawsistant/medicines.py
  - custom_components/pawsistant/totals.py
related: [architecture, home-keeper-link]
source_hash: 8687c384c12a
---

# Data model

Pawsistant keeps its data in the `.storage` directory of Home Assistant. Only
`PawsistantStore` writes to it. Events are in 1 file for each calendar year.

## Goals

- **G1.** A routine read touches only the file of the current year and the year before.
- **G2.** Each record is a plain dictionary, and a sensor function reads a list of them.
- **G3.** Display data of an event type is not in the events. A rename of a type changes every
  past event with no data change.
- **G4.** Weight, medicine and vaccine events stay for good. Other events are pruned.
- **G5.** An export and an import of the same file twice make no duplicate.
- **G6.** The import and export code has no Home Assistant import, so a test runs it alone.
  The note reader and the rules in `sleep.py`, `medicines.py` and `totals.py` have none too.
- **G7.** Only the user changes the note, the timestamp, the id or the value of a stored event.
  Code that runs alone adds keys and never changes them.

## Non-goals

- A database, a cloud copy, a sync of 2 installs or a history of edits. The import never deletes.

## Design

### Files

| File | Content |
| --- | --- |
| `.storage/pawsistant` | Pets, the known years, the event type overrides, the button metrics, the care schedules, the shown types, the links from tasks to supplies, the `notes_read` marker, the sleeps in progress, the night hours and the medicines |
| `.storage/pawsistant_events_YYYY` | The events of 1 year, newest first |

The store loads the current year and the year before at setup. It loads an older year
when a query needs it. A store with a flat list of events is moved to year files at the
first load.

### Records

| Record | Keys |
| --- | --- |
| Pet | `name`, `breed`, `birth_date`, `species`. The key is a generated id |
| Event | `id`, `dog_id`, `event_type`, `timestamp`, `note`. Also `value` for a number, and the optional fields |
| Care schedule | `dog_id`, `event_type`, the recurrence, an anchor and the Home Keeper `task_id` |
| Event type override | `name`, `icon`, `color` and an optional supply. `null` marks a deleted built-in type |

- The store keeps the timestamp as an ISO 8601 string with an offset.
- The value of a weight is always in pounds. The card converts it for display.
- An event can have a `supply_draw` key. It holds what Home Keeper took, so a delete of
  the event gives the same amount back.
- `supply_links` maps a Home Keeper task id to the part that Pawsistant linked to it. The
  export leaves it out, because the ids are valid on 1 install only.
- The shown types of a pet are in the meta file, under `shown_types_` and the pet name.
- The meta file lists the known years. `add_event` and the load add a year that is missing.

### Optional fields

| Key | Values |
| --- | --- |
| `quality` | Of a poop: `firm`, `normal`, `soft` or `diarrhea`. The value is 1 to 4 in that order |
| `sleep_kind` | Of a sleep: `nap` or `night`. The value is the length in minutes |
| `created_by` | The Home Assistant user id of the person who logged the event |
| `medicine_id` | Of a medicine dose: the id of a medicine |

- The `log_event` service takes `created_by` from the context of the call, never from
  the caller. An automation has no user, so its event has no `created_by`.
- The quality and the value of a poop stay in step. A set quality sets the value.
- A dashboard package wrote these details in the note, such as `Soft, Alex`.
  `fields_from_note` reads them. It accepts only the exact formats, and the value has to
  agree. A name gives a user id only when exactly 1 person with a user has that name.
- Once, after the start of Home Assistant, the store adds the fields that the notes
  state. It copies the storage files to `pawsistant_backups/` first. Then it sets
  `notes_read` in the meta file, so it does not run again.
- `event_row` makes the row of the event log for the websocket and the timeline sensor.
  It shows the name of the person, not the user id. `note_repeats` is true when the note
  states only the fields that the row has.

### Sleep in progress

A sleep in progress is not an event. The meta file keeps it per pet, in `active_sleep`, as
`{since, started_by}`. A restart keeps it. The rules are in `sleep.py`.

- `start_sleep` sets it. A pet that is asleep already gets the new start.
- `end_sleep` writes 1 sleep event and clears it. The timestamp is the start, the value is
  the length in minutes, and `created_by` is the person who started the sleep.
- `cancel_sleep` clears it and writes nothing. A removed pet loses its sleep in progress.
- `night_hours` is `{start, end}`, default 20 and 5. A sleep that starts in these hours is
  `night`. Any other sleep is a `nap`. `log_event` sets the kind of a sleep that has none.

### Medicines

The meta file keeps the medicines in `medicines`, keyed by id, as `{dog_id, name, repeat}`.
`medicines.py` has the rules and the `repeat` values. The next dose is 1 interval after the
last dose, in local days. Each pet has unique names. On removal, `archived: true` is set
and the record stays, so its past doses keep the name.

### Event type registry

The 14 built-in types are in `const.py`, and the store holds only the overrides on top. A
custom type has a key of 30 characters or fewer, with `a-z`, `0-9` and `_`. The button
metric is 1 of `daily_count`, `days_since`, `last_value` and `hours_since`.

### Retention

The coordinator prunes once a day. It removes an event that is older than 1095 days and
that is not a weight, a medicine or a vaccine. A year file is pruned alone.

### Export and import

`build_export` makes 1 document from a snapshot of the store. `plan_import` compares a
document with a snapshot and returns a plan with the report and every write. The store
writes a plan only if it has no error.

- The import finds the stored record of a pet by id, then by name. It finds a care
  schedule by id, then by pet and type. An event has to match by id.
- A record that is not in the document stays. A format number higher than the code is refused.
- A care schedule is exported with no `task_id`. The Home Keeper link makes the task again.
- The shown types are keyed by pet id in the document.
- The optional fields are in the export. An import of a document that has none of them
  keeps the fields of the stored event.
- The sleeps in progress and the night hours are in the export. An import adds a sleep in
  progress only for a pet that has none. The sleep of this install stays.
- A medicine matches by id, then by pet and name, and an event gets the id of the match.

## Trade-offs

- Year files keep reads small. A query over many years loads many files.
- The key of the shown types of a pet comes from the pet name, not from the pet id.
- Retention is fixed at 1095 days. A setting for it is not built.

## One-way doors

- The storage keys `pawsistant` and `pawsistant_events_YYYY`, and the event keys.
- The optional fields `quality`, `sleep_kind`, `created_by` and `medicine_id`, and their values.
- The meta keys `active_sleep`, `night_hours`, `medicines`, `chart_start`, and the `repeat` values.
- The export format number 1, and the keys of the document.
- The metric names and the key rules of an event type.
