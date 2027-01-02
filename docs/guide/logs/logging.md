---
title: Log an event
summary: How to log, backdate, edit and delete events with the card, and what a pending entry is.
---

# Log an event

An event has a pet, an event type, a time, an optional note and, for a weight, a number.
You can log an event from a card or with the
[`pawsistant.log_event` service](../automation/services.md#pawsistantlog_event).

## Log with a button

Each button of the card or of the button card is 1 event type.

| Action | Result |
| --- | --- |
| Tap | Opens the log form. Select **Log Event** to save |
| Hold for half a second | Logs the event at once, at the current time |

Food, Pee, Poop, Walk, Sleep, Medicine and Weight open a menu instead. See [Menus](#menus),
[Sleep](#sleep), [Medicine](#medicine) and [Log a weight](#log-a-weight).

![The log form with the time slider and a note](../../images/log-form.png)

A button that has a metric shows it in a badge. The metrics are the count of today, the
days since the last event, the hours since the last event and the last value.

## Menus

A tap on Food, Pee, Poop or Walk opens a menu at the bottom of the screen. A hold on Food,
Poop or Walk also opens the menu, because these events need a choice. A hold on Pee logs at
once.

The menu shows the last event of the type, such as `Last: 8:10 AM, 1½ cups, Alex`. The time
pill shows the time of the new event. Tap it to change the time.

| Menu | Choices |
| --- | --- |
| Food | The cups (0 to 3) plus a quarter, or **Didn't eat** |
| Pee | Only the time. Check it, then tap Save |
| Poop | Firm, Normal, Soft or Diarrhea |
| Walk | The minutes walked. The time is the end of the walk |

![The Food menu](../../images/menu-food.png)

Food and Walk start with the values of the last event. Poop starts with no choice, so Save
stays grey until you select a quality. The Save button tells what it saves, such as
`Save: Soft at 8:10 AM`.

After Save, the button shows **Saved ✓** and the menu closes. If the save fails, the menu
stays open with the reason. A time in the future is not allowed. An event of the same type
in the same minute is not allowed.

The ✕ button, the Escape key and a tap outside the menu close it. Nothing is saved until
you tap Save.

## Sleep

A tap or a hold on Sleep opens the Sleep menu. The top line shows `Asleep since 9:15 PM
(2h 10m), Alex` or `Awake since 6:00 AM`. The menu always shows **Fell asleep** and
**Woke up**, and nothing is selected.

| Action | Result |
| --- | --- |
| Fell asleep | Marks the pet asleep at the time in the menu. If it is asleep already, the start changes |
| Woke up | Ends the sleep and logs it, such as `Night sleep, 8h 45m` |
| Undo: not asleep | Shows only while the pet is asleep. Clears the sleep and logs nothing |
| Log past sleep | Shows 2 times, **Fell asleep** and **Woke up**, and logs that sleep |

![The Sleep menu](../../images/menu-sleep.png)

A sleep in progress is not in the event log. The log gets 1 sleep event at the wake-up.
A sleep that starts from 8 PM up to 5 AM is a night sleep. Any other sleep is a nap. You
can change these hours in the [options](../reference/settings.md#options-of-the-integration).

The menu shows the reason, and Save stays grey, when:

- You select Woke up and the pet is not asleep.
- The wake-up time is not after the start of the sleep.
- A past sleep ends after the start of the sleep in progress.
- A sleep is longer than 24 hours, or a time is in the future.

A past sleep does not change the sleep in progress.

## Medicine

Each pet has its own medicines. A medicine has a name and a schedule. A tap or a hold on
Medicine opens the Medicine menu. The menu shows the medicines of the pet. Each medicine
shows the day of its next dose, such as `Due Mon, Jan 11`, or `Overdue since Mon, Jan 11`.

1. Select the medicine. If the pet has only 1 medicine, the menu selects it for you.
2. Check the time, then tap Save.

![The Medicine menu](../../images/menu-medicine.png)

To add a medicine, select **New medicine**. Type the name, such as `3-in-1`, and select how
often the pet gets it:

| Repeat | Next dose |
| --- | --- |
| One time | None |
| Every day, Every week, Every 2 weeks | 1, 7 or 14 days after the last dose |
| Every month (same day) | The same day of the next month. A dose on January 31 is next due on February 28 |
| Every 3 months | The same day, 3 months after the last dose |

Pawsistant adds the medicine when you tap Save, and logs the dose with it. A pet cannot have
2 medicines with the same name.

A medicine dose that you logged before version 2.104.0 has no medicine. To set it, tap the
edit button of the dose and select the medicine. Then tap Save.

Use **Manage medicines** in the [options](../reference/settings.md#options-of-the-integration)
to change the name or the schedule of a medicine, or to remove it. A removed medicine keeps
its name on its past doses.

## Backdate an event

The log form has a time control.

- The slider sets the minutes ago. Its range is 0 to 480 minutes.
- **Earlier date…** shows a date and time input for an older time.
- **Use slider** goes back to the slider.

![The date and time input of the log form](../../images/log-form-date.png)

A time in the future is not allowed. The form can also take a note.

## Log a weight

![The Weight menu with a note](../../images/menu-weight.png)

A tap or a hold on Weight opens the Weight menu. It starts with the last weight.

1. Type the weight, or use − and + to change it by 0.1.
2. To log a weight from an earlier day, tap the time and change the date.
3. Add a note if you want one, then tap Save.

- The unit is `lbs` or `kg`. Set it with `weight_unit` in the card.
- Pawsistant stores the weight in pounds. The card converts the value for the display.
- The weight sensor shows the weight with the newest date, in pounds, so a weight from an earlier
  day does not change it.
- A graph of the sensor shows an older weight on its own day. See
  [Graphs](../views/sensors.md#graphs).

## Details in the event log

A row of the event log can show details after the event type:

| Detail | Example |
| --- | --- |
| The cups of food | `¾ cup` |
| The minutes of a walk | `21 min` |
| The quality of a poop | `Soft` |
| The kind and the length of a sleep | `Nap, 2h 30m` |
| The person who logged the event | `Alex` |

The person is the Home Assistant user who logged the event, and the name comes from
the person of that user. If you rename the person, the log shows the new name. An
event that an automation logged has no person.

### Notes from a dashboard package

Some dashboard packages put these details in the note, such as `3/4 cup, Alex`.
After an update, Pawsistant reads these notes one time and adds the details to the events,
but it keeps each note as it is. Before the first change, Pawsistant copies the storage
files to the `pawsistant_backups` folder in your configuration folder.

- The note must be in the exact format of the package, and the value must agree.
- A name gives a person only when 1 person with a user has exactly that name.
- If a note states only the details, the row shows the details, such as `¾ cup · Alex`,
  and not the note. The edit form still shows the note.

## Filter the event log

The chips above the event log show 1 type of event, such as Medicine. Select **All** to show
each type again. A filter covers the whole history, and not only the rows on the screen.

The chips are the buttons of the pet and each other type that has an event. The filter is not
stored. The next time you open the dashboard, the log shows all types.

## Pending entries

A log is not always saved at once, such as on a poor network. The log shows the entry
at once as a faded row with the text **Saving…**.

- If Home Assistant answers, the row becomes a normal row.
- If there is no answer after 15 seconds, or Home Assistant reports an error, the row
  shows **Not saved yet** with **Retry** and **Discard**.
- **Retry** sends the log again. Before it sends, Pawsistant reads the event log. If the
  first log did arrive, **Retry** does not make a second event.
- **Discard** asks first, then removes the pending row. If the log still reaches Home Assistant
  later, Pawsistant removes it.

A pending entry exists only in the open page. Closing the page removes it.

## Edit an event

Each row of the event log has an edit button. The form can change the time and the note.
It cannot change the event type.

For Food, Pee, Poop, Walk, Sleep, Medicine and Weight, the edit button opens the menu with the values of the
event. For a sleep, the menu shows the 2 times.
The Save button shows `Save changes`.

![The edit form of an event](../../images/edit-form.png)

## Delete an event

Each row of the event log has a delete button. The button opens a dialog that names the
event, with its time and note. The event is deleted only after you select **Delete entry**.
Cancel, the Escape key and a tap outside the dialog close it with no change.

![The dialog that asks before a delete](../../images/delete-confirm.png)

A delete cannot be undone. If the event used a supply, the delete gives the stock back.
If the event was logged for a care schedule, the delete also removes the completion
in Home Keeper. See [Home Keeper](../reference/home-keeper.md).
