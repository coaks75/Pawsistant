---
title: The card
summary: The Pawsistant card, its options and its visual editor.
---

# The card

The Pawsistant card shows the log buttons and the event log of 1 pet. Pawsistant adds the
card to Home Assistant when the integration loads. You add the card to a dashboard.

```yaml
type: custom:pawsistant-card
dog: Sharky
```

![The card with the buttons and the event log](../../images/card-overview.png)

## What the card shows

- The name of the pet.
- The [summary](#the-summary) of the day.
- A button for each shown event type, with its metric badge.
- The package button, if an event type uses a supply. See [Supplies](../logs/supplies.md).
- The event log, newest first. It loads more rows when you scroll to its end. See
  [Filter the event log](../logs/logging.md#filter-the-event-log).

To log, edit or delete an event, see [Log an event](../logs/logging.md).

## The summary

The summary is at the top of the card. A row shows only if the pet has data for it.

| Row | Example |
| --- | --- |
| Right now | `awake for 4h 23m`, or `asleep for 12m` |
| Last pee | `1h 47m ago` |
| Last poop | `1h 43m ago (soft)` |
| Food today | `1½ cups, 2 meals` |
| Walks today | `51 min, 2 walks` |
| Sleep today | `11.2 h, 1 nap` |
| Next medicine | `Heartworm: Due Mon, Jan 11`. It is red on the due day and later |

The totals come from the [sensors](sensors.md#totals-of-the-day). To hide the summary, clear
**Show the summary** in the visual editor.

## Options

| Key | Default | Meaning |
| --- | --- | --- |
| `dog` | none | The name of the pet. This key is required |
| `shown_types` | `poop`, `pee`, `medicine`, `sick`, `weight` | The event types to show as buttons, in order. The card uses it only if the pet has no stored shown types. The card shows at most 12 buttons |
| `weight_unit` | `lbs` | The unit of the weight. `lbs` or `kg` |
| `show_summary` | `true` | Shows the summary at the top of the card |
| `buttons_per_row` | automatic | Buttons in each row. From 2 to 6 |
| `timeline_entity` | found by the card | The entity id of the recent timeline sensor |
| `pee_count_entity` | found by the card | The entity id of the daily pee count sensor |
| `poop_count_entity` | found by the card | The entity id of the daily poop count sensor |
| `medicine_days_entity` | found by the card | The entity id of the days since medicine sensor |
| `weight_entity` | found by the card | The entity id of the weight sensor |

The card finds the sensors of a pet by the `dog` attribute of the sensors. It does not
build an entity id from the name. If you rename an entity, the card still works. An
`*_entity` option takes priority.

## Visual editor

To open the editor, edit the dashboard and select **Edit** on the card. The editor has the
pet, the weight unit and **Show the summary**. If Home Assistant has no pets yet, you can
type a name.

Below them is the panel of the event types. There you set which buttons the card shows. See
[Event types](../logs/event-types.md). A change in this panel saves at once, and **Cancel**
does not undo it.

![The visual editor of the card](../../images/card-editor.png)

## The card does not show

See [Troubleshooting](../reference/troubleshooting.md).
