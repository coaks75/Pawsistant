# Pawsistant (fork)

[![HA Version][ha-version-shield]][ha-version]

> **Work on this fork continues.** This page is temporary. A full guide with new
> screenshots comes in a later release.

This is a fork of [prestomation/Pawsistant](https://github.com/prestomation/Pawsistant), a
Home Assistant integration that records the events of a pet. The fork adds log menus for
food, pee, poop, walks, sleep and medicine, and a status summary on the card.

Release 2.100.0 has the same functions as Pawsistant 2.26.0. The new menus come in later
releases.

## Install

The fork uses the same domain, data and entities as the original. It installs over the
original without a loss of data.

1. Make a full backup of Home Assistant.
2. In Home Assistant Marketplace, remove the download of the original Pawsistant. Do not
   delete the integration in **Settings > Devices & services**, and do not remove your pet.
3. In Marketplace, open the menu and select **Custom repositories**. Add
   `https://github.com/coaks75/Pawsistant` with the type **Integration**.
4. Download Pawsistant from the fork, then restart Home Assistant.

To go back, remove the download of the fork, download the original again and restart.

## Help

Send issues about this fork to [its issue list](https://github.com/coaks75/Pawsistant/issues),
not to the original project. Until the new guide is ready, the
[documentation of the original](https://prestomation.github.io/Pawsistant/) applies.

## License

MIT. See [LICENSE](LICENSE). The original project is by Preston Tamkin.

[ha-version-shield]: https://img.shields.io/badge/Home%20Assistant-2025.1%2B-blue.svg?style=for-the-badge
[ha-version]: https://www.home-assistant.io/
