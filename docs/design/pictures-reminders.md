---
title: Pictures and reminders
summary: How the pictures of a pet are stored and served, and how medicine reminders reach phones.
implements:
  - custom_components/pawsistant/pictures.py
  - custom_components/pawsistant/pictures_api.py
  - custom_components/pawsistant/reminders.py
related: [architecture, data-model, frontend]
source_hash: becb605f3cf3
---

# Pictures and reminders

The card can show a picture of the pet, and play an animation after a log. Phones can get a
notification when a medicine is due. Nothing of this is on until the user sets it.

## Goals

- **G1.** A user uploads a picture in the card editor, with no YAML and no file copy.
- **G2.** A file that is not a picture is refused, whatever its name says.
- **G3.** A reminder comes each day until a dose is logged.
- **G4.** Taps on Given from 2 phones log 1 dose.

## Non-goals

- A change of the picture, such as a crop or a smaller size.
- A reminder for a medicine with no repeat, or with no first dose.
- A snooze button. The next reminder comes a day later.

## Design

### Pictures

`pictures` in the meta file maps a pet id and a slot to `{file, animated, ms, size}`. A slot is
`awake`, `asleep` or `action_` plus an event type. The files are in `pawsistant_pictures/` in
the configuration folder. `ms` is the length of 1 loop, so the card can play whole loops.

- `pictures.py` reads the type, the frames and the delays from the bytes of the file. It
  accepts WebP, GIF, PNG and JPEG up to 5 MB, and refuses a file that is cut short.
- A POST to `/api/pawsistant/pictures/{dog_id}/{slot}` saves a file, and a DELETE removes it.
  Both are for an administrator. With `check=1`, the POST only says what the file is.
- A GET of `/api/pawsistant/picture/{file}` serves a file with no login, because an `<img>`
  sends none. The name has 32 random characters, as in the image upload of Home Assistant.
- A new file gets a new name, so a browser can keep a file forever. The old file is deleted
  after the meta file is saved.
- The sleep state sensor gives the pictures to the card. The recorder leaves them out.
- The pictures go when their pet is removed. A deleted event type keeps its picture in the store.

### Reminders

`medicine_reminders` in the meta file has the phones, the time, the path and the last day that
reminders went out. A phone is the name of its `notify.mobile_app_*` service.

- `MedicineReminders` runs at the set time. It calls each phone for each due medicine. An
  error of 1 phone goes to the log, and the other phones still get the message.
- After a start past the set time, it sends the reminders that the day has not had.
- The action name of Given has the medicine id and the due day. A tap logs a dose only while
  that day is still the next due day. The second tap waits for the first, with a lock.
- The event of a tap has the user of the phone, so the dose gets `created_by`.
- When a dose is logged, from a phone or a card, the notification is cleared on all phones.
- The texts are in `common` of the translations, in the language of Home Assistant.

## Trade-offs

- Anyone who has the address of a picture can see it. With a signed address, a dashboard that
  stays open would lose its picture.
- The reminder settings are for all pets together.
- A reminder that was sent before a restart stays on the phone after the dose is logged.
- The pictures and the reminder settings are not in the export. A full backup has both.

## One-way doors

- The meta keys `pictures` and `medicine_reminders`, and the folder `pawsistant_pictures`.
- The slot names and the 2 addresses.
- The action name `PAWSISTANT_GIVEN_<medicine id>_<due day>`.
