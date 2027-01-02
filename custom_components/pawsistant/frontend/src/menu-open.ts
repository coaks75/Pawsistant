/**
 * Pawsistant Card — open a menu from a card.
 *
 * Both cards call these 2 functions. They find the last entry of the type, collect the
 * times of the known entries for the same-minute check, and connect Save:
 *
 *  - A new entry goes through the pending log of the card, so it shows in the log at
 *    once. The menu says "Saved" when Home Assistant has saved it.
 *  - An edit calls update_event.
 */

import type { HomeAssistant, TimelineEvent } from './types';
import type { PendingHooks, PendingLog } from './pending';
import { updateEvent } from './services';
import { openMenu } from './menu-sheet';
import type { MenuSave } from './menu-sheet';
import { knownTimes, lastEventOf } from './menu-logic';
import type { MenuType } from './menu-logic';

export interface MenuCard {
  hass: HomeAssistant;
  dog: string;
  pending: PendingLog;
  /** The Recent Timeline sensor of the pet (its rows are the last 24 hours). */
  timelineEntity?: string;
  /** More rows that the card has loaded, such as the open log. */
  rows?: TimelineEvent[];
}

export interface MenuLook {
  label: string;
  emoji: string;
  returnFocus?: HTMLElement | null;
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

/** Open the menu for a new entry. Resolves with the saved entry, or null. */
export function openLogMenu(card: MenuCard, type: MenuType, look: MenuLook, hooks: PendingHooks = {}): Promise<MenuSave | null> {
  const last = lastEventOf(card.hass, card.dog, type);
  return openMenu({
    type,
    label: look.label,
    emoji: look.emoji,
    lang: card.hass.language,
    last,
    others: knownTimes(type, knownRows(card), last),
    returnFocus: look.returnFocus,
    save: (entry) => new Promise<void>((resolve, reject) => {
      card.pending.add(
        { dog: card.dog, type, iso: entry.iso, value: entry.value, quality: entry.quality },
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
    }),
  });
}

/** The data of a log row that an edit menu needs (from its data- attributes). */
export interface RowData {
  eventId: string;
  iso: string;
  value?: string;
  quality?: string;
  noteRepeats?: boolean;
}

export function rowDataOf(row: HTMLElement): RowData {
  return {
    eventId: row.dataset.id || '',
    iso: row.dataset.timestamp || '',
    value: row.dataset.value,
    quality: row.dataset.quality,
    noteRepeats: row.dataset.noteRepeats === 'true',
  };
}

/** Open the menu to change a saved entry. Resolves with the change, or null. */
export function openEditMenu(card: MenuCard, type: MenuType, row: RowData, look: MenuLook): Promise<MenuSave | null> {
  const value = row.value !== undefined && row.value !== '' ? Number(row.value) : null;
  const last = lastEventOf(card.hass, card.dog, type);
  return openMenu({
    type,
    label: look.label,
    emoji: look.emoji,
    lang: card.hass.language,
    last,
    others: knownTimes(type, knownRows(card), last, row.eventId),
    returnFocus: look.returnFocus,
    edit: {
      eventId: row.eventId,
      iso: row.iso,
      value: Number.isFinite(value) ? value : null,
      quality: row.quality || undefined,
      noteRepeats: row.noteRepeats,
    },
    save: async (entry) => {
      await updateEvent(card.hass, row.eventId, {
        timestamp: entry.iso,
        ...(entry.value !== undefined ? { value: entry.value } : {}),
        ...(entry.quality ? { quality: entry.quality } : {}),
        ...(entry.note !== undefined ? { note: entry.note } : {}),
      });
    },
  });
}
