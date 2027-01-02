/**
 * Pawsistant Card — open a menu from a card.
 *
 * Both cards call these 2 functions. They find the last entry of the type, collect the
 * times of the known entries for the same-minute check, and connect Save:
 *
 *  - A new entry goes through the pending log of the card, so it shows in the log at
 *    once. The menu says "Saved" when Home Assistant has saved it.
 *  - An edit calls update_event.
 *  - Sleep: Fell asleep, Woke up and Undo call start_sleep, end_sleep and cancel_sleep.
 *    A past sleep goes through the pending log, as a new entry.
 *  - Weight: the value is in pounds. The menu shows it in the unit of the card.
 *  - Medicine: a new medicine is added (add_medicine) when Save is pressed, then the
 *    dose is saved with it.
 */

import type { HomeAssistant, TimelineEvent } from './types';
import type { PendingHooks, PendingLog } from './pending';
import { addMedicine, cancelSleep, endSleep, startSleep, updateEvent } from './services';
import { openMenu } from './menu-sheet';
import type { MenuSave } from './menu-sheet';
import { knownTimes, lastEventOf } from './menu-logic';
import type { LastEvent, MenuType } from './menu-logic';
import { sleepInfoOf } from './sleep-logic';
import { medicinesOf } from './medicine-logic';
import type { MedicineItem } from './medicine-logic';
import type { WeightUnit } from './weight-logic';
import { stateNum } from './utils';

export interface MenuCard {
  hass: HomeAssistant;
  dog: string;
  pending: PendingLog;
  /** The Recent Timeline sensor of the pet (its rows are the last 24 hours). */
  timelineEntity?: string;
  /** More rows that the card has loaded, such as the open log. */
  rows?: TimelineEvent[];
  /** The unit of the card, and the weight sensor of the pet. */
  weightUnit?: WeightUnit;
  weightEntity?: string;
}

export interface MenuLook {
  label: string;
  emoji: string;
  returnFocus?: HTMLElement | null;
}

/**
 * A new medicine of the Save: add it, and put its id on the entry. An entry that still
 * has newMedicine after a failure tells the menu that nothing was saved.
 */
async function addNewMedicine(card: MenuCard, entry: MenuSave): Promise<string | undefined> {
  if (!entry.newMedicine) return entry.medicineId;
  const { name, repeat } = entry.newMedicine;
  entry.medicineId = await addMedicine(card.hass, card.dog, name, repeat);
  delete entry.newMedicine;
  return entry.medicineId;
}

function medicineNameOf(items: MedicineItem[], entry: MenuSave, added?: string): string | undefined {
  return items.find((m) => m.id === entry.medicineId)?.name || added;
}

function knownRows(card: MenuCard): TimelineEvent[] {
  const attr = card.timelineEntity ? card.hass.states[card.timelineEntity]?.attributes?.events : null;
  const rows: TimelineEvent[] = Array.isArray(attr) ? [...(attr as TimelineEvent[])] : [];
  if (card.rows) rows.push(...card.rows);
  for (const e of card.pending.entries) {
    rows.push({ type: e.type, iso: e.iso, event_id: e.eventId || e.id, time: '', day: '', date: '', note: '' });
  }
  return rows;
}

/** The last entry of a type. For a weight with no recent sensor, the value of the weight sensor. */
function lastOf(card: MenuCard, type: MenuType): LastEvent | null {
  const last = lastEventOf(card.hass, card.dog, type);
  if (last || type !== 'weight' || !card.weightEntity) return last;
  const value = stateNum(card.hass, card.weightEntity);
  return value === null ? null : { iso: '', value };
}

/** The hooks of a menu. onSaved also gets the choice, for the action of the Sleep menu. */
export interface MenuHooks {
  onSaved?: (eventId: string | null, entry?: MenuSave) => void;
  onFailed?: () => void;
}

/** Open the menu for a new entry. Resolves with the saved entry, or null. */
export function openLogMenu(card: MenuCard, type: MenuType, look: MenuLook, hooks: MenuHooks = {}): Promise<MenuSave | null> {
  const last = lastOf(card, type);
  const medicines = type === 'medicine' ? medicinesOf(card.hass, card.dog) ?? [] : [];
  return openMenu({
    type,
    label: look.label,
    emoji: look.emoji,
    lang: card.hass.language,
    last,
    others: knownTimes(type, knownRows(card), last),
    returnFocus: look.returnFocus,
    sleep: type === 'sleep' ? sleepInfoOf(card.hass, card.dog) : undefined,
    dogName: card.dog,
    medicines,
    unit: card.weightUnit,
    save: async (entry) => {
      if (type === 'medicine') {
        const added = entry.newMedicine?.name;
        await addNewMedicine(card, entry);
        await addPending(card, type, entry, hooks, medicineNameOf(medicines, entry, added));
        return;
      }
      if (type === 'sleep' && entry.action !== 'past') {
        if (entry.action === 'asleep') await startSleep(card.hass, card.dog, entry.iso);
        else if (entry.action === 'woke') await endSleep(card.hass, card.dog, entry.iso);
        else if (entry.action === 'undo') await cancelSleep(card.hass, card.dog);
        hooks.onSaved?.(null, entry);
        return;
      }
      await addPending(card, type, entry, hooks);
    },
  });
}

/** Save a new entry through the pending log. Resolves when Home Assistant saved it. */
function addPending(card: MenuCard, type: MenuType, entry: MenuSave, hooks: PendingHooks, medicineName?: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    card.pending.add(
      {
        dog: card.dog, type, iso: entry.iso, note: entry.note || undefined, value: entry.value, quality: entry.quality,
        medicineId: entry.medicineId, medicineName,
      },
      {
        onSaved: (eventId) => {
          resolve();
          hooks.onSaved?.(eventId);
        },
        onFailed: () => {
          reject(new Error('not saved'));
          hooks.onFailed?.();
        },
      },
    );
  });
}

/** The data of a log row that an edit menu needs (from its data- attributes). */
export interface RowData {
  eventId: string;
  iso: string;
  value?: string;
  quality?: string;
  noteRepeats?: boolean;
  medicineId?: string;
  medicine?: string;
  note?: string;
}

export function rowDataOf(row: HTMLElement): RowData {
  return {
    eventId: row.dataset.id || '',
    iso: row.dataset.timestamp || '',
    value: row.dataset.value,
    quality: row.dataset.quality,
    noteRepeats: row.dataset.noteRepeats === 'true',
    medicineId: row.dataset.medicineId || undefined,
    medicine: row.dataset.medicine || undefined,
    note: row.dataset.note || undefined,
  };
}

/** Open the menu to change a saved entry. Resolves with the change, or null. */
export function openEditMenu(card: MenuCard, type: MenuType, row: RowData, look: MenuLook): Promise<MenuSave | null> {
  const value = row.value !== undefined && row.value !== '' ? Number(row.value) : null;
  const last = lastOf(card, type);
  const medicines = type === 'medicine' ? [...(medicinesOf(card.hass, card.dog) ?? [])] : [];
  // A removed medicine is not in the list: show it, so the dose keeps it.
  if (row.medicineId && type === 'medicine' && !medicines.some((m) => m.id === row.medicineId)) {
    medicines.push({
      id: row.medicineId, name: row.medicine || '?', repeat: 'once', nextDue: null, daysLeft: null, lastDose: null,
    });
  }
  return openMenu({
    type,
    label: look.label,
    emoji: look.emoji,
    lang: card.hass.language,
    last,
    others: knownTimes(type, knownRows(card), last, row.eventId),
    returnFocus: look.returnFocus,
    sleep: type === 'sleep' ? sleepInfoOf(card.hass, card.dog) : undefined,
    dogName: card.dog,
    medicines,
    unit: card.weightUnit,
    edit: {
      eventId: row.eventId,
      iso: row.iso,
      value: Number.isFinite(value) ? value : null,
      quality: row.quality || undefined,
      noteRepeats: row.noteRepeats,
      medicineId: row.medicineId,
      note: row.note,
    },
    save: async (entry) => {
      if (type === 'medicine') await addNewMedicine(card, entry);
      await updateEvent(card.hass, row.eventId, {
        timestamp: entry.iso,
        ...(entry.value !== undefined ? { value: entry.value } : {}),
        ...(entry.quality ? { quality: entry.quality } : {}),
        ...(entry.sleepKind ? { sleep_kind: entry.sleepKind } : {}),
        ...(entry.medicineId && entry.medicineId !== row.medicineId ? { medicine: entry.medicineId } : {}),
        ...(entry.note !== undefined ? { note: entry.note } : {}),
      });
    },
  });
}
