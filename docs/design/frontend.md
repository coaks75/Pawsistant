---
title: Frontend
summary: The 2 dashboard cards, their editors and the shared modules that make the card bundle.
implements:
  - custom_components/pawsistant/frontend/src/**/*.ts
related: [architecture, data-model, home-keeper-link]
source_hash: 8e63995f99d4
---

# Frontend

The frontend is TypeScript in `custom_components/pawsistant/frontend/src`. Rollup builds
it into 1 bundle, `pawsistant-card.js`. CI builds the bundle, and git ignores it. The
integration serves the bundle at `/pawsistant/pawsistant-card.js`.

## Goals

- **G1.** The card never builds an entity id from a pet name. It finds the entities of a pet by
  the `dog` attribute, and an `*_entity` option of the config wins.
- **G2.** The cards write only through the services and the picture view of the integration.
- **G3.** Every user text goes through the `T` function, so each locale can translate it.
- **G4.** Every delete asks first. The 1 dialog names the item.
- **G5.** A log that Home Assistant has not saved is visible and can be retried.
- **G6.** User content is escaped before it enters `innerHTML`.
- **G7.** The card uses the CSS variables of Home Assistant, so a theme and a dark mode work.

## Non-goals

- A card that works outside Home Assistant.
- A framework. The modules have no runtime dependency.
- A translation of the names of custom event types.

## Design

### Cards

| Element | Role |
| --- | --- |
| `pawsistant-card` | The summary, the log buttons and the event log |
| `pawsistant-button-card` | Quick-log buttons for 1 pet, with an optional event log popup |
| `pawsistant-card-editor`, `pawsistant-button-card-editor` | The visual editors |
| `pawsistant-event-types`, `pawsistant-pictures` | The panels in the editor of the main card |

Both cards register in the card picker. The stub config binds to the first pet. The main
card config has `dog`, `weight_unit`, `buttons_per_row`, `shown_types`, `show_summary`,
`animation_plays` and the entity overrides. The button card config has `dog`, `buttons`,
`show_title`, `show_event_log`, `weight_unit` and `buttons_per_row`.

### Data and writes

- The sensors give the registry, the metrics and the shown types as attributes.
- The event log reads a page of events with the websocket command `pawsistant/get_events`.
  It loads more when the user scrolls. A filter chip sends `event_type`, so Home Assistant
  filters the whole history. A late answer for an old filter is dropped.
- A row can have `quality`, `sleep_kind`, `medicine`, `created_by_name` and `note_repeats`. The row
  shows these details. It shows the note too, unless `note_repeats` is true. The
  value of a food is cups, and the value of a walk is minutes, as in the day totals.
- A tap or a hold calls `log_event`. The forms call `log_event` and `update_event`. A
  delete calls `delete_event`. The event type panel calls the event type services.
- A tap that fails does not vanish. `pending.ts` keeps an in-memory entry that is
  saving, failed or saved. A failed entry has Retry and Discard. Retry first reads the log,
  so a lost reply makes no second event. Discard asks first, in the delete dialog. If a send
  is still open and its answer comes later, the card removes the event that it made.

### Shared modules

| Module | Role |
| --- | --- |
| `registry.ts` | Built-in fallback types, and the registry built from the sensors |
| `metrics.ts` | The badge on each button for a metric |
| `forms.ts`, `standalone-forms.ts`, `form-fields.ts` | The log and edit forms |
| `time-chooser.ts` | The minutes-ago slider and the date and time input. A future time is refused |
| `timeline-render.ts`, `standalone-timeline.ts` | The event rows and the popup log |
| `event-detail.ts` | The details of a row, such as `¾ cup · Alex`. Both cards use it |
| `confirm-dialog.ts`, `confirm-texts.ts` | The dialog for a delete or a Discard, and its texts |
| `supply.ts` | The stock badge, the stock line, the toast and the Supplies dialog |
| `summary.ts` | The rows of the summary, from the sensors. No DOM |
| `timeline-filter.ts` | The filter chips of the event log. Both cards use them |
| `event-types-panel.ts`, `shown-types.ts` | The event type panel, and the shown types of a pet |
| `pictures.ts`, `pictures-panel.ts` | The picture on the card, and the panel that uploads |
| `press-guard.ts` | Keeps a redraw until the finger leaves a button, so no tap is lost |
| `reorder.ts` | The handle that moves a row, with pointer events for a finger and a mouse |
| `interactions.ts` | Tap, hold, cooldown and the haptic event |
| `menu-logic.ts` | The menu types, the choices, the Save text and the time checks. No DOM |
| `menu-sheet.ts` | The menu sheet. It is on `document.body` in its own shadow root |
| `menu-open.ts` | Opens a log or edit menu for a card. A log saves through the pending log |
| `sleep-logic.ts` | The rules and texts of the Sleep menu, and the sleep state from its sensor. No DOM |
| `medicine-logic.ts` | The rules and texts of the Medicine menu, and the medicines from their sensor. No DOM |
| `weight-logic.ts` | The rules of the Weight menu, with its pounds and kilograms. No DOM |
| `i18n/` | `en.ts` is the typed source. Each locale is a dictionary of the same keys |

A hold of the button logs at once, and a tap opens the form. Food, Pee, Poop, Walk, Sleep,
Medicine and Weight open a menu on a tap. A hold opens it too, except for Pee. The menu reads
the last event from the most recent sensor. It refuses a future time and a second event of a
type in the same minute, except for 2 medicine doses. The edit button of a row of these types
opens the same menu. The card sends a haptic event, which the Companion app turns into device
haptics.

The Sleep menu shows Fell asleep and Woke up at all times, with nothing picked. It reads the
sleep state sensor and checks a choice at once, so a wake-up with no sleep in progress shows
its reason before Save. Fell asleep, Woke up and Undo call the sleep services. A past sleep
goes through the pending log.

The Medicine menu lists the medicines of the pet from the medicine next due sensor, each with
its due day. A new dose needs a medicine. **New medicine** asks for a name and a repeat, and
`add_medicine` runs on Save, before the dose. A name that the pet has shows its reason at once.

The event type panel is in the editor and not in the card, so a tap in normal use cannot
change the buttons. It saves at once through the services, for all dashboards. Updates of Home
Assistant and of the card config leave an open form as it is. The confirm dialog is a
native modal `dialog`, because the edit dialog of Home Assistant blocks all that is outside it.

The summary redraws each 30 seconds, because its durations grow with no update.

The picture is 1 element that stays through the redraws, so an animation does not start again.
After a save on this card, and after the menu is closed, it plays the animation of the type
from a new blob address, which starts at the first frame. The pictures panel sends a file with
`check=1` first. Home Assistant says if it is animated, and nothing is saved before Save.

### Language

`setLang` takes the language of Home Assistant. A built-in event type shows its
translated label. A custom type keeps its own name. A test fails if a locale has a
different key set from `en.ts`.

## Trade-offs

- The event type panel needs the visual editor. A dashboard in YAML mode uses the services.
- The standalone modules copy the form logic of the main card, with no card instance.
- The weight is in pounds in the store. The card converts it for a kilogram display.

## One-way doors

- The element names `pawsistant-card` and `pawsistant-button-card`.
- The card config keys listed above.
- The attribute `dog` that the card uses to find entities.
