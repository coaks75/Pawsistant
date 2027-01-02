---
title: Services
summary: Each service of Pawsistant, its fields and which services need an administrator.
---

# Services

Pawsistant has 14 services. Each service is in the `pawsistant` domain. A call from an
automation, a script or another integration has no user. Home Assistant trusts such a call,
so it can use an administrator service.

These services are for administrators: `remove_dog`, `import_events`, `export_data`,
`import_data` and `delete_event_type`. A call from a user who is not an administrator fails.

## Events

### `pawsistant.log_event`

Logs an event. It returns `{event_id}` if you ask for a response.

| Field | Required | Meaning |
| --- | --- | --- |
| `dog` | yes | The name of the pet. The case does not matter |
| `event_type` | yes | The key of the event type |
| `note` | no | A note |
| `value` | no | A number. A weight value is in pounds |
| `timestamp` | no | An ISO 8601 time, for a backdated event. The default is now |
| `quality` | no | Of a poop: `firm`, `normal`, `soft` or `diarrhea`. It sets the value to 1 to 4 |
| `sleep_kind` | no | Of a sleep: `nap` or `night` |
| `medicine` | no | Of a medicine dose: the name or the id of a medicine of the pet |

If the pet is not found, the service writes an error to the log and returns nothing.

- A `quality` on an event that is not a poop is ignored. The same applies to a
  `sleep_kind` on an event that is not a sleep, and to a `medicine` on an event that is not
  a medicine dose.
- A `medicine` that the pet does not have is refused. Add it with `add_medicine` first.
- The event keeps the Home Assistant user who called the service. An automation has no
  user, so its event has no user. You cannot set the user in the call.

### `pawsistant.update_event`

Changes a logged event. Only the fields that you give are changed. You cannot change the
event type.

| Field | Required | Meaning |
| --- | --- | --- |
| `event_id` | yes | The id of the event |
| `timestamp` | no | A new ISO 8601 time |
| `note` | no | A new note |
| `value` | no | A new number |
| `quality` | no | A new poop quality. An empty text removes it |
| `sleep_kind` | no | A new sleep kind. An empty text removes it |
| `medicine` | no | A new medicine of a dose, by name or id. An empty text removes it |

A new poop quality also sets the value. A new value of a poop also sets the quality.

### `pawsistant.delete_event`

Deletes an event. The field `event_id` is required. The id is in the attributes of the
Most Recent sensors, and in the response of `list_events`.

### `pawsistant.list_events`

Returns the events of a pet as a response. You must use `response_variable`.

| Field | Required | Meaning |
| --- | --- | --- |
| `dog` | yes | The name of the pet |
| `event_type` | no | Returns only this type |
| `days` | no | How many days back. The default is 7. The maximum is 3650 |

The response has `dog`, `event_type`, `days` and `events`. An event can have `quality`,
`sleep_kind`, `medicine_id` and `created_by`, the user id of the person who logged it.

### `pawsistant.import_events`

Adds many events from a list. Administrator only. Each event needs `dog_id`, `event_type`
and `timestamp`. An event whose `id` exists is skipped. For a full backup, use
[`import_data`](../reference/import-export.md).

## Sleep

A sleep in progress is not an event. Home Assistant keeps it, and the Sleep State sensor
shows it. At the wake-up, Pawsistant logs 1 sleep event: its time is the start and its
value is the length in minutes.

| Service | Fields | Result |
| --- | --- | --- |
| `pawsistant.start_sleep` | `dog`, optional `timestamp` | Marks the pet asleep. A pet that is asleep already gets the new start |
| `pawsistant.end_sleep` | `dog`, optional `timestamp` and `note` | Logs the sleep and clears it. Returns `{event_id}` |
| `pawsistant.cancel_sleep` | `dog` | Clears the sleep in progress. Nothing is logged |

The default time is now. A time more than 1 minute in the future is refused. `end_sleep`
is refused when the pet is not asleep, when the time is not after the start, and for a
sleep longer than 24 hours. The event gets the sleep kind from the
[night hours](../reference/settings.md#options-of-the-integration), and the person who
started the sleep.

To log a sleep that is over, use `log_event` with the type `sleep`, the start as the
`timestamp` and the minutes as the `value`. If you give no `sleep_kind`, Pawsistant sets
it from the start.

## Medicines

Each pet has its own medicines. A medicine has a name and a `repeat`: `once`, `daily`,
`weekly`, `biweekly`, `monthly` or `quarterly`. The Medicine Next Due sensor shows the day
of the next dose.

| Service | Fields | Result |
| --- | --- | --- |
| `pawsistant.add_medicine` | `dog`, `name`, `repeat` | Adds a medicine. Returns `{medicine_id}` |
| `pawsistant.update_medicine` | `medicine_id`, optional `name` and `repeat` | Renames a medicine or changes its schedule |
| `pawsistant.remove_medicine` | `medicine_id` | Removes a medicine. Its past doses keep the name |

A name can have 40 characters at most. A pet cannot have 2 medicines with the same name,
even in different upper and lower case. The id of a medicine is in the `medicines`
attribute of the Medicine Next Due sensor.

To log a dose, use `log_event` with the type `medicine` and the field `medicine`.

## Pets

### `pawsistant.add_dog`

Adds a pet. Pawsistant then reloads, and the sensors of the pet appear.

| Field | Required | Meaning |
| --- | --- | --- |
| `name` | yes | The name. It must be unique |
| `breed` | no | The breed |
| `birth_date` | no | The birth date, `YYYY-MM-DD` |
| `species` | no | The animal type. The default is `Dog` |

### `pawsistant.remove_dog`

Removes a pet and all its events. Administrator only. The field `dog` is the name.

## Event types

| Service | Fields | Meaning |
| --- | --- | --- |
| `pawsistant.add_event_type` | `event_type`, `name`, `icon`, `color` are required. `metric` and `supply` are optional | Adds a custom type |
| `pawsistant.update_event_type` | `event_type` is required. `name`, `icon`, `color`, `metric` and `supply` are optional | Changes a type. Only the fields that you give are changed |
| `pawsistant.delete_event_type` | `event_type` is required. `delete_events` is optional | Deletes a type. Administrator only |
| `pawsistant.set_shown_types` | `dog`, `shown_types` | Sets the buttons of a pet and their order |

The metric is `daily_count`, `days_since`, `last_value` or `hours_since`. The icon must start
with `mdi:` or `hass:`. The color is a hex color such as `#4CAF50`.

The `supply` field is an object, such as `{"name": "Poop bag rolls", "amount": 1}`.
Set it to `null` to stop using a supply. See [Supplies](../logs/supplies.md).

## Supplies

### `pawsistant.update_supply`

Changes the supply that an event type uses.

| Field | Required | Meaning |
| --- | --- | --- |
| `event_type` | yes | The type that uses the supply |
| `stock` | no | The count now |
| `reorder_at` | no | The count at which Home Keeper adds a Buy task |
| `unit` | no | What the count is in |
| `pack_size` | no | The amount that a tick of the Buy task adds |

## Export and import

`pawsistant.export_data` and `pawsistant.import_data` are described in
[Import and export](../reference/import-export.md). Both are for administrators.
