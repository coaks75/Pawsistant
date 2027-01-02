# Changelog

All notable changes to Pawsistant will be documented in this file.

## [Unreleased]

## [2.111.0] - 2027-01-02

### Changed
- Weight opens a menu in the same style as Food and Medicine, for a new weight and for an edit.
  The menu has the weight, the date and a note. A failed save stays in the log with Retry.

### Fixed
- On an iPhone, the date and time input was wider than its form.

## [2.110.0] - 2027-01-02

### Changed
- The animation of an action plays 3 times after a log, so it stays longer. Set 1 to 5 plays in
  the editor of the card.

## [2.109.0] - 2027-01-02

### Added
- A graph of the weight, food, walk or sleep sensor follows the event log. If you log, edit or
  delete an event of an earlier day, Pawsistant corrects that day in the long-term statistics of
  Home Assistant. It also fills the days before the sensor existed.

## [2.108.0] - 2027-01-02

### Added
- The weight form has a date, so you can log a weight from an earlier day. The edit form can
  change the date of a weight.

### Fixed
- An edit that does not change the time of an event keeps its exact time.

## [2.107.0] - 2027-01-02

### Added
- A README and a guide for this fork, with new pictures.

### Fixed
- A tap on a button stays a tap when the card gets new data while the finger is down. Before, the
  card could take it for a hold, and a hold on Pee logs at once.

## [2.106.1] - 2027-01-02

### Fixed
- You can change the order of the buttons on a phone. The handle in the editor of the card works
  with a finger, a mouse and the arrow keys. Only a type with a button has a handle.

## [2.106.0] - 2027-01-02

### Added
- **Pictures of the pet.** The top of the card can show a picture of the pet while it is awake
  and another while it is asleep. You upload them in the visual editor of the card. Home
  Assistant keeps the files, so every dashboard shows the same pictures.
- **Animations after a log.** Each event type can have an animation, such as the pet eating.
  The card plays it for a few seconds after you log that event.
- **Medicine reminders on phones.** Select the phones and a time in the options of the
  integration. Each due medicine sends a notification each day until you log a dose. The
  button **Given** logs the dose from the notification.

## [2.105.0] - 2027-01-02

### Added
- **A summary at the top of the card.** It shows if the pet is asleep or awake and for how
  long, the last pee and poop, the food, walks and sleep of today, and the next medicine. A
  row shows only if the pet has data for it. `show_summary: false` hides the summary.
- **A filter for the timeline.** The chips above the timeline show 1 type of event, from the
  whole history. The event log popup of the button card has the same chips.
- The sensors Daily Food Amount, Daily Walk Minutes and Daily Sleep Hours of each pet. Their
  attributes have the meals, the walks and the naps. A sleep counts on the day of the wake-up.

### Changed
- **The gear button is not in the card.** The event types, the buttons and the supplies are
  now in the visual editor of the card, so a tap in normal use cannot change them. Edit the
  dashboard, then select **Edit** on the card. A dashboard in YAML mode uses the services.
- The daily sensors start again exactly at midnight.

### Fixed
- The timeline shows the cups of a meal and the minutes of a walk that you log from a menu.
- The card shows the log of the new pet after you select another pet in its editor.

## [2.104.0] - 2027-01-02

### Added
- **Medicines.** Each pet has its own medicines, with a name and a schedule for each one:
  from daily up to every 3 months, or one time only. Monthly keeps the same day of the month.
- **A menu for Medicine.** A tap on Medicine opens a menu with the medicines of the pet. Each
  medicine shows the day of its next dose, or since when it is overdue. **New medicine** adds a
  medicine with a name and a schedule when you save the dose.
- The edit button of a medicine dose opens the same menu. Use it to set the medicine of a dose
  that you logged before this version.
- The Medicine Next Due sensor of each pet: the day of the next dose. Its `medicines`
  attribute lists each medicine with its schedule, its last dose and its next dose.
- The services `add_medicine`, `update_medicine` and `remove_medicine`.
- **Manage medicines** in the options: rename a medicine, change its schedule or remove it.
  A removed medicine keeps its name on its past doses.

### Changed
- `log_event` and `update_event` have the field `medicine`: the name or the id of a medicine.
- The most recent sensor of Medicine has the attributes `medicine` and `medicine_id`.
- A hold on Medicine opens the menu.
- The export has the medicines.

## [2.103.0] - 2027-01-02

### Added
- **Sleep.** A tap on Sleep opens a menu with **Fell asleep** and **Woke up**. Home Assistant
  keeps the sleep in progress, so a restart keeps it. At the wake-up, Pawsistant logs 1 sleep
  event with the start, the length and the kind (nap or night).
- **Undo: not asleep** clears a sleep in progress and logs nothing.
- **Log past sleep** logs a sleep with a start and an end. It does not change the sleep in
  progress.
- The menu shows the reason, and saves nothing, for a wake-up with no sleep in progress or
  before the start of the sleep.
- The services `start_sleep`, `end_sleep` and `cancel_sleep`.
- The Sleep State sensor of each pet: `asleep` or `awake`.
- **Set the night sleep hours** in the options. A sleep that starts in these hours is a night
  sleep. The default is 8 PM to 5 AM.
- The edit button of a sleep opens the menu with the 2 times of the sleep.

### Changed
- `log_event` sets the sleep kind of a sleep that has none, from its start.
- The export has the sleeps in progress and the night hours.

## [2.102.0] - 2027-01-01

### Added
- **Menus for Food, Pee, Poop and Walk.** A tap on these buttons opens a menu at the bottom of
  the screen. Food has the cups and **Didn't eat**. Poop has the quality. Walk has the minutes
  walked. Each menu shows the last event and the time of the new event. The Save button tells
  what it saves. After Save, the menu shows **Saved ✓** and closes.
- The edit button of these events opens the same menu.
- The most recent sensor has the attributes `event_type`, `quality`, `sleep_kind` and
  `created_by_name`.

### Changed
- A hold on Food, Poop or Walk opens the menu, because these events need a choice. A hold on
  Pee logs at once, as before.
- A second event of the same type in the same minute is not allowed from a menu.

## [2.101.0] - 2027-01-01

### Added
- **The person who logged an event.** Each new event keeps the Home Assistant user who logged
  it. The event log shows the name of that person. An automation logs with no person.
- **Poop quality and sleep kind.** The `log_event` and `update_event` services take the
  optional fields `quality` (firm, normal, soft, diarrhea) and `sleep_kind` (nap, night). A
  poop quality also sets the value, from 1 to 4. The event log shows these details.
- **Details from old notes.** Pawsistant reads the notes that a dashboard package wrote, such
  as `Soft, Alex`, one time after the update. It adds the details to the events and keeps the
  notes. Before the first change, it copies the storage files to `pawsistant_backups`.

### Fixed
- The first event of a new year now adds the year to the list of known years. Without this
  fix, the events of such a year could go missing from the log 1 year later. At the start,
  Pawsistant also adds a missing current or previous year to the list.

### Changed
- The export contains the new fields. An import of an older export keeps the fields that an
  event already has.

## [2.100.0] - 2027-01-01

First release of this fork of
[prestomation/Pawsistant](https://github.com/prestomation/Pawsistant), made from 2.26.0.

### Changed
- **A fork of Pawsistant 2.26.0, with no change to its functions.** The data and the entities
  stay the same. You can install this release over the original without a loss of data. To go
  back, install the original again. Send issues about this fork to
  <https://github.com/coaks75/Pawsistant/issues>.

## [2.26.0] - 2026-12-23

### Added
- **Pending log entries.** A new entry shows in the log at once as a faded "Saving…" row. If
  it is not saved after 15 seconds, or on an error, the row says "Not saved yet" with Retry,
  which keeps the time of your tap, and Discard, which asks first.

### Changed
- **Every delete asks first, in one dialog.** Deleting a log entry or an event type, and
  clearing the supply of an event type, now opens a dialog that names the item and says
  what stays. The button names the action, and Cancel is the default.
- **Weight entries have a note.** The weight forms on both cards now have a note field,
  as all other event types do. The edit form shows the saved note and keeps it.

### Fixed
- **Linked parts stay on care tasks.** Pawsistant removed parts that you linked to a care task
  in Home Keeper 0.35.0 or newer when the event type uses a supply. This update stops the
  loss but cannot bring removed parts back. Check these tasks and add the parts again.
- **A cleared supply leaves its care task.** With Home Keeper 0.35.0 or newer, the task could
  still take stock from a supply that you cleared. If you cleared a supply before this update,
  check the task in Home Keeper and remove that part.

## [2.25.1] - 2026-11-07

### Fixed
- **The storage button works while a care item form is open.** Before, the 📦 button did
  nothing until you closed the form. Now it closes the form and opens the supplies dialog.
  The settings (⚙️) button also clears an open form first.

## [2.25.0] - 2026-10-25

### Added
- **Supplies.** An event type can use a supply that Home Keeper counts, and each log
  takes its amount off the count. The button shows what is left, and at the reorder
  point Home Keeper adds a Buy task to your shopping list. Needs Home Keeper 0.27.0
  or newer.

### Fixed
- **The button card no longer scans all Home Assistant states on every update.** It now
  finds the entities of the pet once and reuses them. It looks again when the pet in the
  card config changes, or when a cached entity is removed or changes pet. This makes the
  card lighter on large installs and on wall tablets.
- **A new cadence now reaches the Home Keeper task.** Home Keeper does not let anyone
  change the cadence of a Pawsistant task, also not Pawsistant. When a care schedule's
  cadence changes, Pawsistant now replaces the task on the next start. The new task keeps
  the last done date, so the next due date is correct. The old task's completion history
  in Home Keeper is lost, but every entry stays in the pet's log. A new pet name alone
  does not replace the task. (Fixes #85)
- **Pawsistant can delete its own Home Keeper tasks.** Home Keeper refused the delete
  while Pawsistant was running. So a deleted care schedule or pet kept its task, and an
  import with a new cadence made a 2nd task.

## [2.24.1] - 2026-10-19

### Fixed
- **Editing an event type in the options flow.** The edit saved the changes as a new
  event type or showed "already exists". It now changes the event type that you edit.
  The "Add event type" form also no longer opens with errors.
- **Removing a pet in the options flow.** It now removes the pet's entities and its care
  schedules (and their Home Keeper tasks), the same as the `pawsistant.remove_dog` service.
- **Diagnostics no longer block Home Assistant.** The file checks now run outside the
  event loop.
- **`pawsistant.add_dog` accepts `species`.** The action editor showed the field, but the
  service refused it.
- **`pawsistant.update_event_type` with only `metric`.** It no longer fails with
  "No fields to update".
- **The "Teeth" event type in the action editor.** The list showed `teeth_brushing`, which
  is not a real event type. It now shows `teeth`.
- **`pawsistant.delete_event_type` shows the "Delete logged events" option.** The service
  already accepted `delete_events`, but the action editor did not show it.

## [2.24.0] - 2026-10-17

### Added
- **Pet data in Home Keeper's export.** The Home Keeper export file now holds your dogs,
  logs and care schedules, and its import brings them back or applies your edits. Use
  the new admin-only `pawsistant.export_data` and `pawsistant.import_data` services to
  do the same for Pawsistant alone.
- **Undoing a pet-care completion now syncs both ways with Home Keeper.** Completing a
  scheduled activity already travelled in both directions; correcting a mistake did not.
  Undo a completion in Home Keeper and the logged entry it created disappears from
  Pawsistant. Delete that entry from the Pawsistant timeline and the Home Keeper
  completion goes with it. Editing an entry's timestamp moves the completion to match.
  Both directions carry Pawsistant's origin marker, so neither echoes back into a loop.
  Requires Home Keeper 0.14.0b1 or newer; on older versions the link behaves as before.
- **Care schedules repair themselves on start.** If the two sides drifted apart — an
  undo that happened while Home Assistant was down, or an install from before this sync
  existed — Pawsistant now drops the leftover entries at startup. It only ever considers
  entries it logged on Home Keeper's behalf, and only within the window Home Keeper's
  own completion history still covers, so an entry you logged by hand is never touched.

### Changed
- **Home Assistant 2025.1 or newer.** HACS now blocks the install on an older Home Assistant. Home Assistant 2025.1 is the oldest version that Pawsistant tests.
- **Pet task fields.** Pawsistant now owns the schedule on a care task, as it already
  owned the name and the device. Home Keeper leaves those fields out of its edit form,
  so change a cadence in Pawsistant rather than in Home Keeper.
- **Admin-only bulk actions.** Only an administrator can import events, remove a pet or
  delete an event type now. Automations and scripts still work.

### Fixed
- **Card on Home Assistant 2025.1.** Pawsistant now adds its card to the Lovelace resources on Home Assistant 2025.1. Before, it took that version for YAML mode and did not add the card.
- **Preview builds no longer collide with the stable release they were built from.**
  A `X.Y.Z.dev<pr>` preview stamped its version into `manifest.json` but left
  `CARD_VERSION` at the stable value, and `CARD_VERSION` is the `?v=` cache-buster on
  the card's Lovelace resource URL. Installing a preview over the matching stable
  release (or going back) left the browser serving the other build's cached bundle —
  a card that wouldn't update, or wouldn't appear, until a full restart. Both values
  are now stamped from one source before the card is bundled.

## [2.23.1] - 2026-08-03

### Fixed
- **Long-press haptic feedback now works on the Android Companion app.** The card was dispatching `detail: { haptic: type }` but HA's contract is that `detail` is the bare `HapticType` string. The Companion app received a nested object, failed to deserialize it, and silently dropped the haptic — so haptics have been dead since they shipped in v2.18.0. The card now sends the bare type string, and a contract test replicates HA's window listener to prevent regression.

## [2.23.0] - 2026-06-29

### Added
- **Backdate events by any amount of time.** The backdate and edit forms now include an **"Earlier date…** toggle that swaps the minutes slider for a native date-and-time picker, so you can log or move an event to any point in the past — not just within the last 8 hours. The minutes slider stays for the common recent case; the picker appears on demand and is capped at the current time so future timestamps can't be entered.

### Fixed
- **Editing an event older than 8 hours no longer silently resets the time to "8 hours ago".** The form now opens directly in date-picker mode showing the event's real timestamp when editing an event outside the slider range.

## [2.22.0] - 2026-06-26

### Added
- **Pawsistant now announces itself to Home Keeper's companion discovery.** When Home Keeper is installed, Pawsistant registers itself (via Home Keeper's `register_companion` service) so it shows up under Home Keeper's **Settings → Companions** section as a connected integration — with a **Configure** button that opens Pawsistant's own settings page (where the care schedules live). This means people who have both installed find out they work together from inside Home Keeper, instead of having to already know. Entirely best-effort: if Home Keeper isn't installed (or is an older version without companion discovery), nothing changes.

## [2.22.0b1] - 2026-06-21

### Added
- **Pawsistant now announces itself to Home Keeper's companion discovery.** When Home Keeper is installed, Pawsistant registers itself (via Home Keeper's `register_companion` service) so it shows up under Home Keeper's **Settings → Companions** section as a connected integration — with a **Configure** button that opens Pawsistant's own settings page (where the care schedules live). This means people who have both installed find out they work together from inside Home Keeper, instead of having to already know. Entirely best-effort: if Home Keeper isn't installed (or is an older version without companion discovery), nothing changes.

## [2.21.0] - 2026-06-16

### Added
- **Recurring care schedules with Home Keeper.** When the [Home Keeper](https://github.com/prestomation/ha-home-keeper) task tracker is installed, you can attach a recurring schedule to any pet activity — nail trims, medicine, grooming, and so on — from Pawsistant's options (**Settings → Devices & Services → Pawsistant → Configure → Manage care schedules**). Choose a floating interval ("every N days/weeks/months", which resets when you mark it done) or a fixed calendar schedule. Setting one up is two quick steps — pick the pet, activity, and cadence, then confirm the date with a picker prefilled from the activity's most recent log (for a floating schedule that "last done" date seeds the first due date; leave it blank and the task shows as due now). Pawsistant creates the matching Home Keeper task and attaches it to the pet's device, so the task's next-due/overdue/mark-done entities show up right on the pet's page. Completion stays in two-way sync — logging the activity in Pawsistant checks the task off in Home Keeper, and completing it in Home Keeper logs the activity back in Pawsistant, so it's "the same button" in both places. If Home Keeper isn't installed, nothing changes.
- **Care-schedule tasks are "managed" in Home Keeper.** Tasks Pawsistant creates declare themselves as managed by Pawsistant, so Home Keeper shows a **"Managed by Pawsistant"** chip, locks the pet device and task name so they can't be edited out of sync, surfaces a per-pet completion prompt, and offers a deep link back to Pawsistant. If Pawsistant is removed, Home Keeper marks those tasks **"Integration offline"** and lets you clean them up.

### Notes
- The Home Keeper care-schedule integration needs **Home Keeper 0.2.0 or later**. With an older Home Keeper the schedule and task are still created (the "last done" seed is dropped and the task starts due now).

## [2.21.0b3] - 2026-06-15

### Changed
- **Setting a care schedule's date is now a date-and-time picker, prefilled from the last log.** Adding a care schedule is now two quick steps: pick the pet, activity, and cadence, then confirm the date. The date field uses a real picker instead of asking you to type an ISO timestamp, and it's prefilled with the most recent time you logged that activity for that pet — so the common case is one tap. For a *floating* schedule the date is "when it was last done" and seeds Home Keeper's first due date (next due = last done + interval); leave it blank if it's never been done and Home Keeper shows it as due now. For a *fixed* calendar schedule it's the first occurrence, as before.

### Notes
- Best paired with **Home Keeper 0.2.0b2 or later**: that version accepts the "last done" seed and treats a never-done task as due now. With an older Home Keeper the schedule and task are still created (the seed is dropped and the task starts due now).


### Added
- **Care-schedule tasks are now "managed" in Home Keeper.** Tasks Pawsistant creates declare themselves as managed by Pawsistant, so Home Keeper shows a **"Managed by Pawsistant"** chip, locks the pet device and task name so they can't be edited out of sync, surfaces a per-pet completion prompt, and offers a deep link back to Pawsistant. If Pawsistant is removed, Home Keeper marks those tasks **"Integration offline"** and lets you clean them up. Requires Home Keeper 0.2.0b1 or later; older versions simply ignore the extra metadata.

## [2.21.0b1] - 2026-06-14

### Added
- **Recurring care schedules with Home Keeper.** When the [Home Keeper](https://github.com/prestomation/ha-home-keeper) task tracker is installed, you can attach a recurring schedule to any pet activity — nail trims, medicine, grooming, and so on — from Pawsistant's options (**Settings → Devices & Services → Pawsistant → Configure → Manage care schedules**). Choose a floating interval ("every N days/weeks/months", which resets when you mark it done) or a fixed calendar schedule. Pawsistant creates the matching Home Keeper task and attaches it to the pet's device, so the task's next-due/overdue/mark-done entities show up right on the pet's page. Completion stays in two-way sync — logging the activity in Pawsistant checks the task off in Home Keeper, and completing it in Home Keeper logs the activity back in Pawsistant, so it's "the same button" in both places. If Home Keeper isn't installed, nothing changes.

### Notes
- Beta release — feedback on the Home Keeper care-schedule integration welcome before the stable 2.21.0 release.

## [2.20.0] - 2026-06-14

### Added
- **Event log popup for the button card** — the compact button card can now open the full event timeline in a popup, matching the big card's functionality (day headers, load-more pagination, edit, and two-tap delete). Enable it with the new opt-in `show_event_log` option (also available as a checkbox in the card editor); a 📋 button then appears in the card header. The popup is keyboard accessible (focus trap, Escape/backdrop/✕ to close) and localized in all 16 languages.

### Fixed
- **Button metric badges now show correct values on both the main card and the button card.** Several metrics were broken or misleading: the dog's weight showed up on every button, and `daily_count`, `hours_since`, and `days_since` either did nothing or only worked for a few event types. All four now compute correctly for every event type, and `days_since` no longer leaks between two event types that share a display name.
- **Future-dated events no longer show a negative age** — `days_since` now reads `0d` instead of `-1d`.
- **The main card now shows a clear "Unknown dog" error** when its configured `dog` doesn't exist, instead of silently rendering an empty card.

## [2.20.0b2] - 2026-06-13

### Fixed
- **Button metric badges now show correct values on both the main card and the button card.** Several metrics were broken or misleading: the dog's weight showed up on every button, and `daily_count`, `hours_since`, and `days_since` either did nothing or only worked for a few event types. All four now compute correctly for every event type, and `days_since` no longer leaks between two event types that share a display name.
- **Future-dated events no longer show a negative age** — `days_since` now reads `0d` instead of `-1d`.
- **The main card now shows a clear "Unknown dog" error** when its configured `dog` doesn't exist, instead of silently rendering an empty card.

## [2.20.0b1] - 2026-06-12

### Added
- **Event log popup for the button card** — the compact button card can now open the full event timeline in a popup, matching the big card's functionality (day headers, load-more pagination, edit, and two-tap delete). Enable it with the new opt-in `show_event_log` option (also available as a checkbox in the card editor); a 📋 button then appears in the card header. The popup is keyboard accessible (focus trap, Escape/backdrop/✕ to close) and localized in all 16 languages.

### Notes
- Beta release — feedback on the popup UX welcome before the stable 2.20.0 release.

## [2.19.0] - 2026-06-12

### Added
- **Full localization (15 languages)** — the integration's config/options/services UI and the Lovelace card UI are now translatable, with Arabic, German, Spanish, French, Hindi, Italian, Japanese, Korean, Dutch, Polish, Portuguese (BR), Russian, Swedish, Turkish, and Simplified Chinese shipped. The card follows your Home Assistant language automatically.

## [2.19.0b1] - 2026-06-12

### Added
- **Full localization (15 languages)** — the integration's config/options/services UI and the Lovelace card UI are now translatable, with Arabic, German, Spanish, French, Hindi, Italian, Japanese, Korean, Dutch, Polish, Portuguese (BR), Russian, Swedish, Turkish, and Simplified Chinese shipped. The card follows your Home Assistant language automatically.

### Notes
- Beta release — translations are machine-authored with structure/placeholder validation; native-speaker wording review still welcome.

## [2.18.0] - 2026-05-29

### Added
- **Pawsistant Button Card** — new Lovelace card for placing quick-log buttons on any dashboard. Multiple buttons per card, configurable grid layout, visual editor with add/remove/reorder. Tap to backdate, long-press to log instantly.
- Long-press now provides haptic feedback in HA Companion apps.

## [2.17.0] - 2026-05-26

### Added
- **Add event type dialog** — the key is now auto-generated from the display name as you type (e.g. "Vet Visit" → `vet_visit`). No more guessing what format to use
- **Icon picker** — event type icons now use HA's built-in icon browser instead of a plain text field
- **Delete event type cleanup** — removing an event type no longer leaves ghost buttons on the card

### Fixed
- **Days-since sensors now work for all event types** — teeth brushing, vaccines, and other days-since types now show their own independent count instead of sharing medicine's count
- **Form values preserved on validation error** — adding or editing an event type no longer clears all fields if something is wrong

## [2.15.0] - 2026-05-04

### Added
- **Paginated timeline via WebSocket** — Load historical events beyond the 24-hour limit with "Load more" pagination
- **Infinite scroll** — Auto-loads more events when you scroll to the bottom, with click fallback

### Fixed
- Updating one custom event type's metric (e.g. "sick" → "days_since") no longer resets other custom event type metrics back to "daily_count"

## [2.14.0] - 2026-04-23

### Added
- **Edit events in the timeline** — tap the ✏️ icon on any event row to open a pre-filled form. Change the time, note, or weight value, then tap "Update Event" to save. Event type is preserved.
- Edit icon appears on hover/touch for each timeline event row.
- Backdate slider starts at the event's original time when editing, so you can change just the note without altering the timestamp.

## [2.13.1] - 2026-04-17

### Fixed
- Poop sensor entity ID and friendly_name suffix corrected (external contributor GasparMDQ)
- Removed dead `food` branch that referenced `peeCount`

## [2.13.0] - 2026-04-16

### Fixed
- Weight-unit display: when unit is kg, button badge and form pre-fill now show the converted value instead of raw lbs (e.g. 36.3 kg instead of 80 kg)

## [2.12.1] - 2026-04-13

### Fixed
- Most-recent sensor bug: `_get_most_recent_event()` now uses `max(key=_to_datetime)` instead of first-match scan, and store sorts use `_parse_timestamp()` instead of string comparison. Fixes stale sensor values when events have mixed timezone offsets.

## [2.12.0] - 2026-04-13

### Changed
- Backdate slider defaults to "Now" (0 min) instead of 1 min ago
- Card JS removed from git tracking (built on-the-fly by CI)
- Integration test CI now builds card JS before Docker starts

## [2.11.0] - 2026-04-11

### Added
- **Hold-to-log, tap-to-backdate**: Long-press any event button (500ms) to log instantly. Tap to open the backdate form with a time slider and optional note.
- **Custom event type management**: Add, edit, and delete event types from the gear panel in the card. Deleted types can be restored by re-adding them.

### Changed
- Removed inline confirm UI (two-press to log). Hold is now the instant-log gesture; tap opens the backdate form.
- Instant sensor updates after logging an event.

### Fixed
- Card no longer fails to appear after some HA restarts.
- Button visibility checkboxes now reflect the current state reliably.
- Third-party sensors with `event_types` arrays no longer break the card.

## [2.8.0] - 2026-04-01

### Added
- Backdate slider now shows the resolved wall-clock time in the user's local timezone alongside the relative offset (e.g. "15 min ago · 2:01 PM"). Time updates live as the slider moves.

## [2.7.1] - 2026-04-01

### Changed
- HACS now installs from a release zip asset (`pawsistant.zip`), enabling the GitHub Downloads badge to accurately reflect install counts.

## [2.7.0] - 2026-04-01

### Fixed
- Pawsistant card now loads reliably after every HA restart. The Lovelace resource registration was previously deferred and could be silently skipped under certain startup conditions, causing "Custom element doesn't exist: pawsistant-card" errors. Registration now happens immediately and unconditionally.

## [2.6.0] - 2026-03-24

### Added
- **Dog management in UI**: Settings → Integrations → Pawsistant → Configure now lets you add and remove dogs directly, with a proper multi-step form. No more service calls required.
- **Configurable button layout**: Choose which event type buttons appear on the card using checkboxes in the visual editor (all 15 types available). Set `buttons_per_row` (2–6) for a fixed grid layout instead of flex-wrap. Maximum 12 buttons.
- **Rename-safe entity resolution**: The card now finds its sensors via `attributes.dog` and friendly name matching instead of slugifying the dog name. Renaming a sensor entity in HA no longer breaks the card.
- Dog name is now a dropdown in the card editor, populated automatically from registered dogs.
- Entity override fields removed from the card editor (still configurable via YAML for power users).

### Fixed
- Sensor `extra_state_attributes` now includes `dog` on all sensor types — used by the card for stable entity lookup.

## [2.5.0] - 2026-03-23

### Fixed
- Pawsistant card now auto-registers correctly on fresh install. Previously, a startup race condition caused the Lovelace resource registration to be silently skipped (the Lovelace component hadn't loaded yet when the integration set up). Registration is now deferred until `EVENT_HOMEASSISTANT_STARTED`, so the card appears in the dashboard editor automatically after restart.
- YAML-mode Lovelace users now receive a clear log message with the URL to add manually.

### Added
- Integration test: verifies the card resource is registered in Lovelace after install
- Unit tests: 7 tests covering deferred/immediate registration paths and YAML-mode logging

## [2.4.0] - 2026-03-19

### Fixed
- Multi-dog bug: removing and re-adding a dog with the same name no longer causes sensors to stay unavailable (entity registry cleanup on dog removal)

### Added
- Diagnostics support: download debug info from Settings → Devices → Pawsistant
- HACS validation workflow
- Brand icons for HACS store listing
- Integration tests for multi-dog isolation, edge case dog names, backdating, and fresh install migration check
- Release workflow now requires CI to pass before publishing
- Auto version bump from git tag (no more manual manifest/card edits)

### Changed
- README HACS install URL updated to Pawsistant repo

## [2.3.0] - 2026-03-19

### Changed
- Moved pee/poop counts and medicine days from stats pill row into the quick-log button labels
- Switched button layout from fixed grid to flex-wrap for natural flow with any number of buttons
- Removed stats pill row from card

### Added
- IDEAS.md for tracking future features

### Removed
- DogLog migration section from README and AGENTS.md
- All legacy doglog scripts (replaced by Pawsistant card's direct service calls)

## [1.0.0] - 2026-03-16

### Added
- Initial HACS release
- Local-only dog activity tracking with year-partitioned `.storage` backend
- Per-event sensors (most recent timestamp) and daily count sensors
- Pawsistant Lovelace card with quick-log buttons, backdate form, weight logging, and 24h timeline
- Multi-dog support via services
- Firebase migration support (import_events service)
