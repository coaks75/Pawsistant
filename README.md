# Pawsistant (fork)

[![Release][release-shield]][releases]
[![HA Version][ha-version-shield]][ha-version]
[![License][license-shield]](LICENSE)

Pawsistant records the events of a pet in Home Assistant: meals, pee, poop, walks, sleep,
medicine and weight. All data stays on your Home Assistant. It uses no cloud service.

This is a fork of [prestomation/Pawsistant](https://github.com/prestomation/Pawsistant). It
adds the menus, the summary and the reminders below.

<p align="center">
  <img src="docs/images/phone-card.png" width="260" alt="The card on a phone, with the summary of the day, the buttons and the event log" />
  &nbsp;&nbsp;
  <img src="docs/images/menu-poop.png" width="260" alt="The Poop menu with a quality selected and a Save button" />
</p>

## What the fork adds

- **Menus.** Food, Pee, Poop, Walk, Sleep and Medicine open a menu. Nothing is saved until you
  tap Save, and you can change the time first.
- **Sleep.** Mark when the pet falls asleep and wakes up. Pawsistant logs a nap or a night.
- **Medicine.** Each medicine has a name and a schedule, and a sensor shows the next dose.
- **Reminders.** The phones that you select get a message on the day of a dose. A tap on
  **Given** saves the dose.
- **Summary.** The top of the card shows the state of the pet and the totals of the day.
- **Pictures.** Upload pictures or animations of your pet for awake, asleep and each event.
- **Who logged it.** The event log shows the person, and you can filter the log by type.

The functions of the original are still here. Examples are custom event types, the button card,
the sensors, the services and Home Keeper support.

## Install

Pawsistant needs Home Assistant 2025.1 or newer.

1. Go to **Settings** > **Marketplace**, open the ⋮ menu and select **Custom repositories**.
2. Add `https://github.com/coaks75/Pawsistant` with the type **Integration**.
3. Download Pawsistant and restart Home Assistant.
4. Go to **Settings** > **Devices & services** > **Add integration** and select **Pawsistant**.
5. Add the card to a dashboard:

```yaml
type: custom:pawsistant-card
dog: Biscuit
```

Do you use the original? Your pets and events stay. Read
[how to change](docs/guide/start/installation.md#change-from-the-original-pawsistant) first.

## Guide

| Page | Content |
| --- | --- |
| [Log an event](docs/guide/logs/logging.md) | The menus, sleep, medicine, edit and delete |
| [The card](docs/guide/views/card.md) | The summary, the pictures and the options |
| [Event types](docs/guide/logs/event-types.md) | Which buttons show, their order and custom types |
| [Sensors](docs/guide/views/sensors.md) | The totals of the day and the next medicine |
| [Settings](docs/guide/reference/settings.md) | Reminders, medicines and night hours |
| [Services](docs/guide/automation/services.md) | Actions for automations and scripts |
| [Upgrade](docs/guide/reference/upgrade.md) | How to update, and an old card after an update |
| [Troubleshooting](docs/guide/reference/troubleshooting.md) | Common problems |

## Help

Send issues about this fork to [its issue list](https://github.com/coaks75/Pawsistant/issues),
not to the original project.

## License

MIT. See [LICENSE](LICENSE). The original project is by Preston Tamkin.

[release-shield]: https://img.shields.io/github/v/release/coaks75/Pawsistant?style=for-the-badge
[releases]: https://github.com/coaks75/Pawsistant/releases
[ha-version-shield]: https://img.shields.io/badge/Home%20Assistant-2025.1%2B-blue.svg?style=for-the-badge
[ha-version]: https://www.home-assistant.io/
[license-shield]: https://img.shields.io/github/license/coaks75/Pawsistant?style=for-the-badge
