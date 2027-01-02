---
title: Architecture
summary: How Pawsistant is built, what each module does, and how a log reaches a sensor and a card.
implements:
  - custom_components/pawsistant/__init__.py
  - custom_components/pawsistant/const.py
  - custom_components/pawsistant/coordinator.py
  - custom_components/pawsistant/sensor.py
  - custom_components/pawsistant/config_flow.py
  - custom_components/pawsistant/diagnostics.py
related: [data-model, frontend, home-keeper-link, pictures-reminders, chart-history]
source_hash: e1ce32fd9435
---

# Architecture

Pawsistant is a Home Assistant integration with domain `pawsistant`. It records the
events of a pet, such as a walk or a meal. It stores them on the Home Assistant instance.
It adds sensors, 20 services, 1 websocket command, 2 HTTP views and 2 dashboard cards.

## Goals

- **G1.** All data stays on the Home Assistant instance. The integration needs no cloud
  account and no token.
- **G2.** A log is a write to the store, then a refresh. Every sensor and card reads the
  result of that write.
- **G3.** A card and an automation use the same services. The card has no private write path.
- **G4.** An entity keeps its `unique_id` when a pet is renamed, because the id comes from
  the pet id.
- **G5.** Home Keeper is optional. Without it, every function of the link does nothing.
- **G6.** A service that changes the whole installation is for an administrator only.

## Non-goals

- A cloud sync, a mobile app or a second storage backend.
- A sensor for each event of each type. Sensors show the last event, a count or a value.
- A different data layout for each animal. A pet has a name, a species and more fields.

## Design

### Modules

| Module | Role |
| --- | --- |
| `__init__.py` | Setup, the 20 services, the websocket command, the card registration |
| `coordinator.py` | 1 `PawsistantCoordinator` for each config entry. It reads the store |
| `sensor.py` | The sensor entities of each pet |
| `config_flow.py` | The first-pet flow and the options flow, with the night hours, medicines and reminders |
| `diagnostics.py` | The diagnostics download, with the card registration state. No user id |
| `const.py` | The domain, the 14 built-in event types and the validation rules |
| `store.py` | The storage layer. See [data-model.md](data-model.md) |
| `event_fields.py`, `event_rows.py`, `sleep.py`, `medicines.py`, `totals.py` | The optional event fields, the log rows, the sleep and medicine rules, and the day totals. See [data-model.md](data-model.md) |
| `pictures.py`, `pictures_api.py`, `reminders.py` | See [pictures-reminders.md](pictures-reminders.md) |
| `charts.py`, `chart_math.py` | See [chart-history.md](chart-history.md) |
| `care_link.py`, `supply_link.py` | The Home Keeper link. See [home-keeper-link.md](home-keeper-link.md) |

### Write path

1. A service handler validates the call and finds the pet by name.
2. The handler writes to the store. `add_event` puts the record in the file of its year.
3. The handler asks the coordinator to refresh. Each sensor reads the new data.
4. If the event has a care schedule or a supply, the handler calls Home Keeper.

The coordinator also refreshes every 5 minutes, so time-based sensors stay current. At
midnight, all sensors update at once, so the totals of the day start again. Once a day the
refresh prunes old events (see [data-model.md](data-model.md)).

### Config entry and pets

The first config entry holds the first pet in `initial_dog`. The setup moves it to the
store. A second config entry is refused. The `add_dog` service and the options flow add
more pets. A new pet makes the integration reload, so the new sensors appear.

`async_remove_pet` removes a pet. The `remove_dog` service and the options flow both
call it. It removes the entity registry entries, the care schedules with their Home Keeper
tasks, and the pet with all its events.

### Sensors

Each pet is 1 device. The sensors read the data of the coordinator, which maps a pet id
to its events, newest first. Every sensor has these attributes:

- `dog`: the canonical name of the pet.
- `dog_id`, `species`, `event_types` and `button_metrics`.
- `shown_types`, if the user set it.

The card finds the entities of a pet by `dog` and never builds an entity id from a name.
It reads the event types from the attributes, so a type that the user adds needs no new
entity.

| Sensor | State |
| --- | --- |
| Most recent event | The time of the last event of a type. Its attributes have the type and the details |
| Daily count | The events of a type today, in the time zone of Home Assistant |
| Weight | The last weight, in pounds |
| Days since | The days since the last event of each type with the metric `days_since` |
| Recent timeline | The count of events in the last 24 hours |
| Sleep state | `asleep` while a sleep is in progress, else `awake` |
| Medicine next due | The first day that a dose of a medicine is due. Empty with no due day |
| Daily food amount, walk minutes, sleep hours | The totals of today |

The recent timeline sensor also has the attributes `events`, `daily_counts`,
`days_since` and `last_event_ts`. The attributes are keyed by event type. The button card
reads its badges from them, so it works for a custom type. The rows of `events` and of
`pawsistant/get_events` come from the same function, `event_row`.

The sleep state sensor has `pawsistant_sensor: sleep_state`, so the card finds it. Its
attributes give the start of the sleep in progress, the end of the last sleep, the name of
the person who started the sleep, the night hours and the pictures. The medicine next due sensor has
`pawsistant_sensor: medicines` and a `medicines` list with the due state of each medicine.
The 3 total sensors have `state_class: total` and a `last_reset` at local midnight, so the
statistics stay right after a delete. The card shows their states and adds nothing up itself.

### Services and admin check

Each service is registered once, for the whole domain. The services `remove_dog`,
`import_events`, `export_data`, `import_data` and `delete_event_type` call
`_verify_admin` first. A call with no user, from an automation or from Home Keeper, is
trusted, as in Home Assistant core. `list_events`, `import_data`, `end_sleep` and
`add_medicine` return a response. The sleep services refuse a time in the future and a
wake-up with no sleep in progress, with a message that the card shows.

A real `import_data` fires the event `pawsistant_data_imported` with the counts.

### Card registration

At setup, the integration serves the bundle at `/pawsistant/pawsistant-card.js` and adds
it as a Lovelace resource. If Lovelace is in YAML mode, the user adds the resource. The
diagnostics download shows the registration state.

## Trade-offs

- Each write refreshes the whole coordinator. This is simple, and the data is small.
- The `add_dog` service reloads the entry. The reload is slow. Pawsistant creates the
  entities of a pet when it loads.
- The sensors use English names. The card translates its own text.

## One-way doors

- The domain `pawsistant`, the service names and their fields.
- The entity ids and `unique_id` values of the sensors.
- The event `pawsistant_data_imported` and the websocket command `pawsistant/get_events`.
- The URL `/pawsistant/pawsistant-card.js` of the card resource, and the URLs of the 2 views.
