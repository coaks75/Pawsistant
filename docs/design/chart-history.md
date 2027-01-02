---
title: Chart history
summary: How Pawsistant corrects the long-term statistics of Home Assistant after a change of an older event.
implements:
  - custom_components/pawsistant/charts.py
  - custom_components/pawsistant/chart_math.py
related: [architecture, data-model]
source_hash: 17cdff4cab1e
---

# Chart history

Home Assistant draws a long-term graph from hourly rows. It writes a row from the state of the
sensor at that time, and never looks back. A meal that is logged for yesterday does not change
the row of yesterday. Pawsistant corrects the rows, so a graph agrees with the event log.

## Goals

- **G1.** The graph of a past day shows the events of that day.
- **G2.** Only the days that are wrong change, so a second run writes nothing.
- **G3.** History that the events cannot explain stays as it is.

## Non-goals

- The value of today. Home Assistant records it, and a correction comes on the next day.
- The daily count sensors. They have no reset time, so their statistics are not a daily total.
- A new statistic. If the user does not record a sensor, Pawsistant adds nothing.

## Design

`charts.py` runs 5 seconds after a change of the events, and once after midnight. It waits until
00:15, because Home Assistant writes the last hour of a day just after midnight. The `revision`
of the store tells if an event changed. Home Assistant makes the statistic of a new sensor some
minutes later, so `charts.py` looks again 2 times.

For each sensor it waits for the queue of the recorder and reads the hourly rows.
`chart_math.py` compares the rows with the events:

- **Food, walks and sleep** add up. A wrong day gives 1 step: an amount to add to each row from
  that day on. Home Assistant applies the same step to its 5-minute rows, so today goes on with
  no jump. A day with no row gets 1.
- For **weight**, each hour gets the mean of the weight in that hour. A past day with no row gets
  1 in its last hour.

The writes use `async_import_statistics` and `async_adjust_statistics` of the recorder.

### What stays

- The days before the first event of the type. They can come from an older install. The store
  keeps this first day (`chart_start`), so a later delete of that event is corrected too.
- Food, walk and sleep days that are older than the retention of the events (3 years).

## Interfaces

- `ChartHistory.start`, `stop` and `sync`, made in `async_setup_entry`.
- `plan_sums` and `plan_means` are pure. They return the changes and write nothing.

## Trade-offs

- **Write the database directly.** The tables can change with each release of Home Assistant.
- **Delete the statistic and write it again.** This loses the history that the events do not
  have, and a stop in the middle leaves an empty graph.

## Risks

- A change of the recorder functions can stop the correction. It logs an error for that sensor,
  and nothing else stops. The tests run with a real recorder on the oldest and the newest Home
  Assistant.
