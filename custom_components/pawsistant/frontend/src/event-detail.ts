/**
 * Pawsistant Card — the details of an event row: "¾ cup · Alex", "Soft · Alex", "Nap, 2h 30m".
 *
 * Shared by the big card's timeline and the button card's event log (through
 * timeline-render.ts). The row comes from the backend (event_rows.py):
 *
 *  - `quality` (poop) and `sleep_kind` (sleep) are optional fields of the event.
 *  - `medicine` is the name of the medicine of a dose.
 *  - `created_by_name` is the name of the person who logged it.
 *  - `note_repeats` is true when the note only states those details. Then the row
 *    shows the details in place of the note.
 *  - `value` is the cups of a food, and the minutes of a walk or a sleep, as in the
 *    menus and in the totals of the day (totals.py).
 */

import type { TimelineEvent } from './types';
import { T, TP } from './i18n';
import type { TranslationKey } from './i18n';

const QUALITIES = ['firm', 'normal', 'soft', 'diarrhea'];
const SLEEP_KINDS = ['nap', 'night'];
const FRACTIONS = ['', '¼', '½', '¾'];

function num(value: TimelineEvent['value']): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** "¾", "1", "1¼": an amount of cups in quarters. Null if not whole quarters. */
export function cupsAmount(cups: number): string | null {
  const quarters = Math.round(cups * 4);
  if (quarters <= 0 || Math.abs(quarters / 4 - cups) > 1e-9) return null;
  const whole = Math.floor(quarters / 4);
  const part = FRACTIONS[quarters % 4];
  return whole === 0 ? part : `${whole}${part}`;
}

/** "45m" or "2h 30m" for a number of minutes. */
export function durationText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0
    ? T('detail.hours_minutes', { h, m: m % 60 })
    : T('detail.minutes_short', { m });
}

/** The details of a row, or '' when it has none. The text is not escaped. */
export function eventDetail(ev: TimelineEvent): string {
  const parts: string[] = [];
  const value = num(ev.value);
  if (value !== null) {
    if (ev.type === 'food') {
      const amount = value === 0 ? null : cupsAmount(value);
      if (value === 0) parts.push(T('detail.food_none'));
      // The plural of the amount: up to 1 cup is "cup", more is "cups".
      else if (amount) parts.push(TP('detail.cups', value <= 1 ? 1 : 2, { amount }));
    } else if (ev.type === 'walk') {
      parts.push(TP('detail.walk_minutes', value));
    }
  }
  if (ev.type === 'poop' && ev.quality && QUALITIES.includes(ev.quality)) {
    parts.push(T(`detail.quality.${ev.quality}` as TranslationKey));
  }
  if (ev.type === 'sleep' && ev.sleep_kind && SLEEP_KINDS.includes(ev.sleep_kind)) {
    const kind = T(`detail.sleep.${ev.sleep_kind}` as TranslationKey);
    // A sleep with a kind has its length in minutes as the value.
    parts.push(value !== null && value > 0 ? `${kind}, ${durationText(value)}` : kind);
  }
  if (ev.type === 'medicine' && ev.medicine) parts.push(ev.medicine);
  if (ev.created_by_name) parts.push(ev.created_by_name);
  return parts.join(' · ');
}

/** True when the row shows the note. A note that only repeats the details is left out. */
export function showsNote(ev: TimelineEvent): boolean {
  return !!ev.note && !(ev.note_repeats && eventDetail(ev));
}
