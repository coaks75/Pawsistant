---
title: Installation
summary: How to install Pawsistant, add the first pet and add the card to a dashboard.
---

# Installation

Pawsistant needs Home Assistant 2025.1 or newer.

## Install with Marketplace

This fork is not in the default list of Home Assistant Marketplace, so you add its address.

1. Go to **Settings** > **Marketplace**, open the ⋮ menu and select **Custom repositories**.
2. Add `https://github.com/coaks75/Pawsistant` with the type **Integration**.
3. Open **Pawsistant** in the list and download it.
4. Restart Home Assistant.

With Home Assistant before 2026.11, do the same steps in HACS.

## Change from the original Pawsistant

The fork uses the domain, the data and the entities of the original, so your pets and events stay.

1. Make a full backup of Home Assistant.
2. In Marketplace, remove the download of the original. If a dialog says that Pawsistant is in
   use, remove only the download. Do not delete Pawsistant in **Devices & services**, and do not
   remove a pet.
3. Install the fork with the steps above.

To go back, remove the download of the fork, download the original and restart.

## Install by hand

1. Copy the `custom_components/pawsistant/` directory into the `custom_components/`
   directory of your Home Assistant configuration.
2. Restart Home Assistant.

## Add the first pet

1. Go to **Settings**, **Devices & services**, **Add integration**.
2. Search for **Pawsistant**.
3. Enter the name of the pet. The name is required.
4. Enter the breed and the birth date, if you want. The birth date format is `YYYY-MM-DD`.
5. Change the animal type if the pet is not a dog.

Home Assistant creates the sensors of the pet. Pawsistant also adds the card as a
Lovelace resource. To add more pets, use the options of the integration or the
`pawsistant.add_dog` service.

## Add the card

The card works in a Lovelace dashboard. It does not work in the Overview dashboard that
Home Assistant 2026 shows by default, because that dashboard loads no custom cards.

1. Go to **Settings**, **Dashboards**, and create a dashboard, or open an existing one.
2. Select the pencil icon, then **Add card**.
3. Search for **Pawsistant** and select the card.
