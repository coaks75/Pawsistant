---
title: Sensors
summary: The sensors of each pet and their attributes.
---

# Sensors

Each pet is 1 device. The sensors of a pet are below. The entity id of each sensor
starts with the name of the pet, such as `sensor.sharky_most_recent_pee`. The
`unique_id` of a sensor comes from the id of the pet, so a rename keeps its history.

| Sensor | State |
| --- | --- |
| Most Recent `<Type>` | The time of the last event of that type |
| Daily `<Type>` Count | The count of events of that type today |
| Weight | The last weight, in pounds |
| Days Since `<Type>` | The days since the last event, for each type with the metric `days_since` |
| Recent Timeline | The count of events in the last 24 hours |
| Sleep State | `asleep` while a sleep is in progress, else `awake` |
| Medicine Next Due | The first day that a dose of a medicine is due. Empty if no dose is due |

## Totals of the day

| Sensor | State | Attributes |
| --- | --- | --- |
| Daily Food Amount | The cups eaten today | `meals`, and `days` with the last 7 days |
| Daily Walk Minutes | The minutes walked today | `walks` |
| Daily Sleep Hours | The hours slept today | `naps` |

- The totals start again at midnight of the time zone of Home Assistant.
- An event counts on its own day. A late log for yesterday adds to yesterday.
- A sleep counts on the day of the wake-up. The sleep in progress does not count yet.
- **Didn't eat** is not a meal.

Each item of `days` has `date`, `cups` and `meals`, and today is first. This Markdown card
shows them as a table:

```yaml
type: markdown
content: |
  | Day | Cups | Meals |
  | --- | --- | --- |
  {% for d in state_attr('sensor.sharky_daily_food_amount', 'days') or [] -%}
  | {{ (d.date | as_datetime).strftime('%a') }} | {{ d.cups }} | {{ d.meals }} |
  {% endfor %}
```

## Graphs

The **Statistics graph** card of Home Assistant can show the weight and the totals of each day.
This example shows the cups of each day:

```yaml
type: statistics-graph
entities:
  - sensor.biscuit_daily_food_amount
stat_types:
  - change
period: day
days_to_show: 30
chart_type: bar
```

For the weight, use `mean` and a line chart.

The graph follows the event log. If you log, edit or delete an event of an earlier day,
Pawsistant corrects that day in the graph. Load the page again to see it. After you install this
version, it also fills the days that have events from before the sensor existed.

- This works for weight, food, walks and sleep. It does not work for the count sensors.
- The **History** panel does not change. It shows what the sensor was at each moment.
- A correction of today comes on the next day.

## Types that have sensors

- **Most Recent**: food, treat, walk, pee, poop, water, sleep, teeth, grooming, training,
  medicine, vaccine and sick.
- **Daily Count**: food, treat, walk, pee, poop and water. The count starts again at
  midnight of the time zone of Home Assistant.
- **Days Since**: medicine and vaccine, and each type for which you set the metric.

A custom type has no Most Recent sensor and no Daily Count sensor. It has a Days Since
sensor if its metric is `days_since`. The recent timeline sensor shows all types.

## Attributes

Every sensor has these attributes:

| Attribute | Meaning |
| --- | --- |
| `dog` | The name of the pet |
| `dog_id` | The id of the pet |
| `species` | The animal type |
| `event_types` | The registry of the event types |
| `button_metrics` | The metric of each event type |
| `shown_types` | The shown types, if you set them |

A Most Recent sensor has `event_id`, and `note` and `value` if the last event has them.
The Most Recent Medicine sensor also has `medicine`, the name of the medicine.
A Days Since sensor has `event_id` and `note`.
The Recent Timeline sensor has `events`, a list of the events of
the last 24 hours. It also has `daily_counts`, `days_since` and `last_event_ts`, each keyed
by event type.

The Sleep State sensor has `sleeping_since`, the start of the sleep in progress, and
`awake_since`, the end of the last sleep. It has `started_by_name` when a person started
the sleep, and `night_start` and `night_end`, the night hours.

The Medicine Next Due sensor has `medicines`, a list with 1 item for each medicine of the
pet. An item has `id`, `name`, `repeat`, `last_dose`, `next_due` and `days_left`.
`days_left` is less than 0 when the dose is overdue. This template gives the days to the
next dose of `3-in-1`:

```jinja
{{ (state_attr('sensor.sharky_medicine_next_due', 'medicines')
    | selectattr('name', 'eq', '3-in-1') | first).days_left }}
```

## Diagnostics

**Settings**, **Devices & services**, **Pawsistant**, **Download diagnostics** gives a
file with the number of pets, the counts of events, the states of the sensors, the sizes
of the storage files and the state of the card registration. It has no credentials.
