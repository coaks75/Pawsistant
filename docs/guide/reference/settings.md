---
title: Settings
summary: The options of the integration, and where each setting is.
---

# Settings

Pawsistant has no settings that you change in a file. You set it up in the options of the
integration, in the cards and with services.

## Options of the integration

Open **Settings**, **Devices & services**, **Pawsistant**, **Configure**. The dialog lists
your pets and has these actions:

| Action | Result |
| --- | --- |
| Add a pet | Adds a pet. See [Pets](../start/pets.md) |
| Remove a pet | Deletes a pet and all its events |
| Edit event types | Adds, edits or deletes event types. See [Event types](../logs/event-types.md) |
| Manage care schedules | Manages the Home Keeper tasks. It shows only if Home Keeper is installed |
| Set the night sleep hours | A sleep that starts from the start hour up to the end hour is night sleep. Any other sleep is a nap. The default is 20 to 5 |
| Manage medicines | Renames a medicine, changes its schedule or removes it. Add a medicine from the Medicine menu |
| Set medicine reminders | Sends due medicines to phones. See [Medicine reminders](#medicine-reminders) |
| Done | Closes the dialog |

The integration allows 1 config entry. To add more pets, use **Add a pet** or the
`pawsistant.add_dog` service.

## Medicine reminders

Pawsistant can send a notification to phones that have the Home Assistant app. Open
**Medicine reminders** in the options and set these fields:

| Field | Meaning |
| --- | --- |
| Phones | The phones that get the reminders. With no phone, there are no reminders |
| Time | The time of the day. The default is 09:00 |
| Dashboard to open | The path that a tap on the notification opens, such as `/my-dog/home` |
| Send a test notification now | Sends 1 message to the selected phones when you submit |

At this time, Pawsistant sends 1 notification for each medicine that is due or overdue. The
next one comes a day later, until you log a dose. A medicine needs a repeat and a first dose.

**Given** in the notification logs a dose at that moment, for the person of that phone. The
notification then goes away on all phones. If 2 people tap **Given**, Pawsistant logs 1 dose.

If Home Assistant is off at the set time, it sends the reminders after the next start.

## Settings in the cards

| Setting | Where |
| --- | --- |
| Weight unit | `weight_unit` in the card or in the button card |
| Buttons of a pet | The editor of the card, or `pawsistant.set_shown_types` |
| Buttons per row | `buttons_per_row` in the card or in the button card |
| Event types and supplies | The editor of the card |
| Pictures of a pet | The editor of the card |
| Summary of the card | `show_summary` in the card |
| Plays of an animation | `animation_plays` in the card |

## Fixed values

- The coordinator refreshes every 5 minutes.
- Pawsistant removes events that are older than 3 years, except weight, medicine and
  vaccine events. It checks once a day.
- The card shows at most 12 buttons.
