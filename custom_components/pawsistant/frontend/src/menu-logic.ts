/**
 * Pawsistant Card — the rules of the menus for Food, Pee, Poop and Walk (no DOM).
 * The rules of the Sleep menu are in sleep-logic.ts, of the Medicine menu in medicine-logic.ts,
 * and of the Weight menu in weight-logic.ts.
 *
 * menu-sheet.ts draws a menu and calls these functions. Both cards use the menus.
 *
 *  - Food: the value is the cups eaten, in quarters. 0 is "Didn't eat".
 *  - Poop: the quality is firm, normal, soft or diarrhea (value 1 to 4).
 *  - Walk: the value is the minutes. The menu asks for the end of the walk, and the
 *    stored time is the start.
 *  - Pee: only a time.
 */

import type { HomeAssistant, TimelineEvent } from './types';
import { T, TP } from './i18n';
import type { TranslationKey } from './i18n';
import { cupsAmount } from './event-detail';
import { isMedicineReady, medicinePart } from './medicine-logic';
import { weightNumber, weightPart, weightText } from './weight-logic';
import type { WeightUnit } from './weight-logic';

export type MenuType = 'food' | 'pee' | 'poop' | 'walk' | 'sleep' | 'medicine' | 'weight';
export const MENU_TYPES: readonly MenuType[] = ['food', 'pee', 'poop', 'walk', 'sleep', 'medicine', 'weight'];
export const POOP_QUALITIES = ['firm', 'normal', 'soft', 'diarrhea'] as const;
export const WALK_PICKS = [10, 15, 20, 30];
export const WHOLE_CUPS = [0, 1, 2, 3];
export const QUARTERS = [0, 1, 2, 3];
export const WALK_MAX = 600;
/** A time up to this much ahead of the phone clock is allowed (clocks drift). */
export const FUTURE_SLACK_MS = 60_000;

export function hasMenu(type: string | undefined | null): type is MenuType {
  return !!type && (MENU_TYPES as readonly string[]).includes(type);
}

/** Types whose hold logs at once. A type with a menu that needs a choice opens the menu. */
export function holdLogsAtOnce(type: string): boolean {
  return !hasMenu(type) || type === 'pee';
}

/** What the user picked in a menu. */
export interface MenuChoice {
  /** The time in the menu: the end of a walk, else the time of the event. */
  time: Date;
  /** Food: whole cups and quarters, or "Didn't eat". */
  whole?: number | null;
  quarter?: number | null;
  didntEat?: boolean;
  /** Poop. */
  quality?: string | null;
  /** Walk. */
  minutes?: number | null;
  /** Sleep: the action, and the start of a past sleep (time is then its end). */
  action?: 'asleep' | 'woke' | 'undo' | 'past' | null;
  start?: Date | null;
  /** Medicine: the picked medicine, or a new one (name and repeat) when adding. */
  medicineId?: string | null;
  adding?: boolean;
  newName?: string;
  repeat?: string | null;
  /** An edit can keep a dose with no medicine. */
  medicineOptional?: boolean;
  /** Weight: the number as typed, in the unit of the card, and the note. */
  weight?: string;
  unit?: WeightUnit;
  note?: string;
  /** Weight: what the menu opened with, to keep the exact stored value. */
  startWeight?: string;
  startLbs?: number | null;
}

/** What a menu saves. */
export interface MenuEntry {
  iso: string;
  value?: number;
  quality?: string;
  /** Sleep: what to do, and the kind of a past sleep. */
  action?: 'asleep' | 'woke' | 'undo' | 'past';
  sleepKind?: string;
  /** Medicine: the medicine of the dose, or a new medicine to add first. */
  medicineId?: string;
  newMedicine?: { name: string; repeat: string };
  /** Weight: the note of the user. In an edit, '' clears it. */
  note?: string;
}

/** The last event of a type, as the Most Recent sensor gives it. */
export interface LastEvent {
  /** Empty when only the value is known. */
  iso: string;
  value?: number | null;
  quality?: string;
  created_by_name?: string;
  note?: string;
  event_id?: string;
  /** Medicine: the name of the medicine. */
  medicine?: string;
}

/* ── Reading a choice ───────────────────────────────────────────────── */

export function foodCups(c: MenuChoice): number | null {
  if (c.didntEat) return 0;
  if (c.whole === null || c.whole === undefined || c.quarter === null || c.quarter === undefined) return null;
  return c.whole + c.quarter / 4;
}

/** True when the menu has every choice it needs. */
export function isReady(type: MenuType, c: MenuChoice): boolean {
  switch (type) {
    case 'pee':
      return true;
    case 'sleep':
      return !!c.action && (c.action !== 'past' || !!c.start);
    case 'medicine':
      return isMedicineReady(c);
    case 'weight':
      return weightNumber(c) !== null;
    case 'poop':
      return !!c.quality && (POOP_QUALITIES as readonly string[]).includes(c.quality);
    case 'walk':
      return !!c.minutes && c.minutes > 0;
    case 'food': {
      const cups = foodCups(c);
      // 0 cups through the amount buttons is refused. "Didn't eat" saves 0.
      return cups !== null && (cups > 0 || !!c.didntEat);
    }
  }
}

/** The entry that the choice saves. Call only when isReady is true. */
export function entryOf(type: MenuType, c: MenuChoice): MenuEntry {
  switch (type) {
    case 'pee':
    case 'sleep': // The Sleep menu saves with sleepEntry (sleep-logic.ts).
      return { iso: c.time.toISOString() };
    case 'medicine':
      return { iso: c.time.toISOString(), ...medicinePart(c) };
    case 'weight':
      return { iso: c.time.toISOString(), ...weightPart(c) };
    case 'poop':
      return {
        iso: c.time.toISOString(),
        quality: c.quality!,
        value: POOP_QUALITIES.indexOf(c.quality as typeof POOP_QUALITIES[number]) + 1,
      };
    case 'walk':
      return { iso: walkStart(c.time, c.minutes!).toISOString(), value: c.minutes! };
    case 'food':
      return { iso: c.time.toISOString(), value: foodCups(c)! };
  }
}

export function walkStart(end: Date, minutes: number): Date {
  return new Date(end.getTime() - minutes * 60_000);
}

/* ── Starting values ────────────────────────────────────────────────── */

/** The choice a new menu opens with. Food and Walk start on the last amount. */
export function initialChoice(type: MenuType, last: LastEvent | null, now: Date): MenuChoice {
  const c: MenuChoice = { time: now };
  const v = last && typeof last.value === 'number' ? last.value : null;
  if (type === 'food') {
    const split = v !== null && v > 0 ? splitCups(v) : null;
    c.whole = split ? split.whole : null;
    c.quarter = split ? split.quarter : null;
    c.didntEat = false;
  } else if (type === 'walk') {
    c.minutes = v !== null && v > 0 ? Math.min(WALK_MAX, Math.round(v)) : null;
  } else if (type === 'poop') {
    c.quality = null;
  }
  return c;
}

/** The choice of an edit menu, from the saved event. */
export function editChoice(type: MenuType, ev: { iso: string; value?: number | null; quality?: string }): MenuChoice {
  const start = new Date(ev.iso);
  const v = typeof ev.value === 'number' ? ev.value : null;
  const c: MenuChoice = { time: start };
  if (type === 'food') {
    if (v === 0) {
      c.didntEat = true;
      c.whole = null;
      c.quarter = null;
    } else {
      const split = v !== null ? splitCups(v) : null;
      c.whole = split ? split.whole : null;
      c.quarter = split ? split.quarter : null;
      c.didntEat = false;
    }
  } else if (type === 'walk') {
    c.minutes = v !== null && v > 0 ? Math.round(v) : null;
    // The menu shows the end of the walk.
    if (c.minutes) c.time = new Date(start.getTime() + c.minutes * 60_000);
  } else if (type === 'poop') {
    c.quality = ev.quality && (POOP_QUALITIES as readonly string[]).includes(ev.quality)
      ? ev.quality
      : qualityOfValue(v);
  }
  return c;
}

function qualityOfValue(v: number | null): string | null {
  if (v === null || !Number.isInteger(v) || v < 1 || v > 4) return null;
  return POOP_QUALITIES[v - 1];
}

/** Whole cups and quarters of an amount, capped to the buttons (3 ¾). Null if not in quarters. */
export function splitCups(cups: number): { whole: number; quarter: number } | null {
  const q = Math.round(cups * 4);
  if (q < 0 || Math.abs(q / 4 - cups) > 1e-9) return null;
  const capped = Math.min(q, 15);
  return { whole: Math.floor(capped / 4), quarter: capped % 4 };
}

export function stepMinutes(minutes: number | null | undefined, delta: number): number {
  const base = minutes && minutes > 0 ? minutes : 0;
  return Math.max(1, Math.min(WALK_MAX, base + delta));
}

/* ── Checks ─────────────────────────────────────────────────────────── */

export type MenuProblem = 'future' | 'duplicate' | null;

/**
 * Refuse a time in the future, and a second entry of the type in the same minute (not
 * for Medicine).
 * *others* are the times (ISO) of the entries of the type that the card knows, without
 * the entry that an edit changes.
 */
export function checkEntry(type: MenuType, c: MenuChoice, entry: MenuEntry, others: string[], now: Date): MenuProblem {
  // For a walk, the end is in the menu. It must not be in the future.
  if (c.time.getTime() > now.getTime() + FUTURE_SLACK_MS) return 'future';
  // Doses of 2 medicines are often given at the same minute.
  if (type === 'medicine') return null;
  const minute = minuteOf(entry.iso);
  if (others.some((iso) => minuteOf(iso) === minute)) return 'duplicate';
  return null;
}

function minuteOf(iso: string): number {
  return Math.floor(Date.parse(iso) / 60_000);
}

/* ── Texts ──────────────────────────────────────────────────────────── */

export interface TextOpts {
  lang?: string;
  timeZone?: string;
  /** The weight unit of the card. */
  unit?: WeightUnit;
}

/** "Thu 11:38 AM" */
export function shortTime(d: Date, o: TextOpts = {}): string {
  return new Intl.DateTimeFormat(o.lang || undefined, {
    weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: o.timeZone,
  }).format(d);
}

/** "11:38 AM" */
export function clockTime(d: Date, o: TextOpts = {}): string {
  return new Intl.DateTimeFormat(o.lang || undefined, {
    hour: 'numeric', minute: '2-digit', timeZone: o.timeZone,
  }).format(d);
}

/** "Thu, Dec 31, 11:38 AM": the time pill. */
export function longTime(d: Date, o: TextOpts = {}): string {
  return new Intl.DateTimeFormat(o.lang || undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZone: o.timeZone,
  }).format(d);
}

/** "1¼ cups", "Didn't eat" */
export function cupsText(cups: number): string {
  if (cups === 0) return T('detail.food_none');
  const amount = cupsAmount(cups);
  if (!amount) return String(cups);
  return TP('detail.cups', cups <= 1 ? 1 : 2, { amount });
}

export function qualityText(quality: string): string {
  return T(`detail.quality.${quality}` as TranslationKey);
}

/**
 * What the choice saves, for the Save button: "Soft at Thu 11:38 AM",
 * "21 min, 11:34 to 11:55 AM".
 */
export function whatText(type: MenuType, c: MenuChoice, label: string, o: TextOpts = {}): string {
  if (type === 'walk' && c.minutes) {
    return T('menu.walk_span', {
      minutes: c.minutes,
      start: clockTime(walkStart(c.time, c.minutes), o),
      end: clockTime(c.time, o),
    });
  }
  // A weight is often from an earlier week, so its time has the date.
  if (type === 'weight') {
    const n = weightNumber(c);
    return T('menu.what_at', { what: n === null ? label : `${n} ${c.unit}`, time: longTime(c.time, o) });
  }
  let what = label;
  if (type === 'poop' && c.quality) what = qualityText(c.quality);
  if (type === 'food') {
    const cups = foodCups(c);
    if (cups !== null) what = cupsText(cups);
  }
  return T('menu.what_at', { what, time: shortTime(c.time, o) });
}

/** The "Last" line: "Thu 10:26 AM, 1½ cups, Alex". */
export function lastText(type: MenuType, last: LastEvent, o: TextOpts = {}): string {
  const parts: string[] = [];
  if (last.iso) parts.push((type === 'weight' ? longTime : shortTime)(new Date(last.iso), o));
  const v = typeof last.value === 'number' ? last.value : null;
  if (type === 'weight' && v !== null) parts.push(weightText(v, o.unit || 'lbs'));
  if (type === 'food' && v !== null) parts.push(cupsText(v));
  if (type === 'walk' && v !== null && v > 0) parts.push(TP('detail.walk_minutes', v));
  if (type === 'poop') {
    const q = last.quality || qualityOfValue(v);
    if (q) parts.push(qualityText(q));
  }
  if (type === 'medicine' && last.medicine) parts.push(last.medicine);
  if (last.created_by_name) parts.push(last.created_by_name);
  return parts.join(', ');
}

/* ── Reading Home Assistant ─────────────────────────────────────────── */

/**
 * The last event of a type for a pet, from its Most Recent sensor. The sensor is found
 * by its attributes (dog and event_type), never by an entity id built from the name.
 */
export function lastEventOf(hass: HomeAssistant | null | undefined, dog: string, type: string): LastEvent | null {
  if (!hass || !dog) return null;
  const want = dog.toLowerCase();
  for (const state of Object.values(hass.states)) {
    const a = state.attributes || {};
    if (a.event_type !== type || a.device_class !== 'timestamp') continue;
    if (typeof a.dog !== 'string' || a.dog.toLowerCase() !== want) continue;
    if (!state.state || Number.isNaN(Date.parse(state.state))) return null;
    return {
      iso: state.state,
      value: typeof a.value === 'number' ? a.value : null,
      quality: typeof a.quality === 'string' ? a.quality : undefined,
      created_by_name: typeof a.created_by_name === 'string' ? a.created_by_name : undefined,
      note: typeof a.note === 'string' ? a.note : undefined,
      event_id: typeof a.event_id === 'string' ? a.event_id : undefined,
      medicine: typeof a.medicine === 'string' ? a.medicine : undefined,
    };
  }
  return null;
}

/** The times of the known entries of a type: the log rows and the last event. */
export function knownTimes(type: string, rows: TimelineEvent[], last: LastEvent | null, skipId?: string): string[] {
  const out = rows
    .filter((r) => r.type === type && r.iso && (!skipId || r.event_id !== skipId))
    .map((r) => r.iso);
  if (last?.iso && (!skipId || last.event_id !== skipId)) out.push(last.iso);
  return out;
}
