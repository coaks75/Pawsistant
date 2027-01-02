/**
 * Pawsistant Card — the rules of the Sleep menu (no DOM).
 *
 * A sleep in progress is not an event. Home Assistant keeps it, and the Sleep State
 * sensor shows it. The menu always shows both Fell asleep and Woke up, with nothing
 * picked, because a single button that switched between them caused wrong entries.
 *
 *  - Fell asleep: starts the sleep. If the pet is asleep already, it replaces the start.
 *  - Woke up: ends the sleep, and Home Assistant logs 1 sleep event. Refused when the pet
 *    is not asleep, or when the time is not after the start.
 *  - Undo (not asleep): clears the sleep in progress with no log.
 *  - Log past sleep: a start and an end together. It does not touch the sleep in progress.
 *
 * Home Assistant sets nap or night from the night hours. The menu uses the same hours
 * (from the sensor) to show the kind before a save.
 */

import type { HomeAssistant } from './types';
import { T } from './i18n';
import type { TranslationKey } from './i18n';
import { durationText } from './event-detail';
import { FUTURE_SLACK_MS, clockTime, shortTime } from './menu-logic';
import type { MenuChoice, MenuEntry, TextOpts } from './menu-logic';

export type SleepAction = 'asleep' | 'woke' | 'undo' | 'past';
export const SLEEP_ACTIONS: readonly SleepAction[] = ['asleep', 'woke', 'undo', 'past'];
/** The longest sleep, in minutes (as in Home Assistant). */
export const SLEEP_MAX_MINUTES = 24 * 60;
/** The start that Log past sleep suggests: this many minutes before the end. */
export const PAST_DEFAULT_MINUTES = 60;

/** The sleep state of a pet, from its Sleep State sensor. */
export interface SleepInfo {
  asleep: boolean;
  since: Date | null;
  startedByName?: string;
  awakeSince: Date | null;
  /** The night hours [start, end], for nap or night. */
  hours: [number, number];
}

export const DEFAULT_HOURS: [number, number] = [20, 5];

/* ── Reading Home Assistant ─────────────────────────────────────────── */

function dateOf(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function hourOf(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23 ? v : fallback;
}

/**
 * The sleep state of a pet. The sensor is found by its attributes
 * (pawsistant_sensor: sleep_state, and dog), never by an entity id built from the name.
 * Null when Home Assistant has no such sensor (an older Pawsistant).
 */
export function sleepInfoOf(hass: HomeAssistant | null | undefined, dog: string): SleepInfo | null {
  if (!hass || !dog) return null;
  const want = dog.toLowerCase();
  for (const state of Object.values(hass.states)) {
    const a = state.attributes || {};
    if (a.pawsistant_sensor !== 'sleep_state') continue;
    if (typeof a.dog !== 'string' || a.dog.toLowerCase() !== want) continue;
    const since = dateOf(a.sleeping_since);
    return {
      asleep: state.state === 'asleep' && since !== null,
      since,
      startedByName: typeof a.started_by_name === 'string' ? a.started_by_name : undefined,
      awakeSince: dateOf(a.awake_since),
      hours: [hourOf(a.night_start, DEFAULT_HOURS[0]), hourOf(a.night_end, DEFAULT_HOURS[1])],
    };
  }
  return null;
}

/* ── Rules ──────────────────────────────────────────────────────────── */

/** Nap or night for a sleep that starts at *start* (local time of the phone). */
export function sleepKindFor(start: Date, hours: [number, number]): 'nap' | 'night' {
  const [from, to] = hours;
  const h = start.getHours();
  if (from === to) return 'nap';
  const night = from < to ? h >= from && h < to : h >= from || h < to;
  return night ? 'night' : 'nap';
}

function minutesBetween(start: Date, end: Date): number {
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));
}

/** The start and end of the sleep that a choice describes, or null. */
export function sleepSpan(c: MenuChoice, info: SleepInfo | null): { start: Date; end: Date } | null {
  if (c.action === 'woke' && info?.since) return { start: info.since, end: c.time };
  if (c.action === 'past' && c.start) return { start: c.start, end: c.time };
  return null;
}

/** The choice a new Sleep menu opens with: the current time and no action. */
export function initialSleepChoice(now: Date): MenuChoice {
  return { time: now, action: null, start: null };
}

/** The choice of an edit menu: the start and the end of the saved sleep. */
export function editSleepChoice(ev: { iso: string; value?: number | null }): MenuChoice {
  const start = new Date(ev.iso);
  const minutes = typeof ev.value === 'number' && ev.value > 0 ? ev.value : PAST_DEFAULT_MINUTES;
  return { time: new Date(start.getTime() + minutes * 60_000), start, action: 'past' };
}

/** Pick an action. Log past sleep gets a start 1 hour before the end, if it has none. */
export function pickSleepAction(c: MenuChoice, action: SleepAction): void {
  c.action = action;
  if (action === 'past' && !c.start) {
    c.start = new Date(c.time.getTime() - PAST_DEFAULT_MINUTES * 60_000);
  }
}

export function isSleepReady(c: MenuChoice): boolean {
  return !!c.action && (c.action !== 'past' || !!c.start);
}

export type SleepProblem =
  | 'future' | 'not_asleep' | 'before_start' | 'too_long' | 'end_before_start' | 'overlap'
  | 'duplicate' | null;

/**
 * The reason the choice cannot be saved, or null. *others* are the times (ISO) of the
 * known sleep entries, for the same-minute check of a past sleep.
 */
export function checkSleep(c: MenuChoice, info: SleepInfo | null, others: string[], now: Date): SleepProblem {
  if (!c.action) return null;
  if (c.time.getTime() > now.getTime() + FUTURE_SLACK_MS) return 'future';
  if (c.action === 'woke' || c.action === 'undo') {
    if (!info?.asleep || !info.since) return 'not_asleep';
  }
  const span = sleepSpan(c, info);
  if (c.action === 'woke' && span) {
    if (span.end.getTime() <= span.start.getTime()) return 'before_start';
    if (span.end.getTime() - span.start.getTime() > SLEEP_MAX_MINUTES * 60_000) return 'too_long';
  }
  if (c.action === 'past' && span) {
    if (span.end.getTime() <= span.start.getTime()) return 'end_before_start';
    if (span.end.getTime() - span.start.getTime() > SLEEP_MAX_MINUTES * 60_000) return 'too_long';
    if (info?.asleep && info.since && span.end.getTime() > info.since.getTime()) return 'overlap';
    const minute = Math.floor(span.start.getTime() / 60_000);
    if (others.some((iso) => Math.floor(Date.parse(iso) / 60_000) === minute)) return 'duplicate';
  }
  return null;
}

/** The entry that a ready choice saves. A past sleep is stored as start + minutes. */
export function sleepEntry(c: MenuChoice, info: SleepInfo | null): MenuEntry {
  if (c.action === 'past' && c.start) {
    return {
      iso: c.start.toISOString(),
      value: minutesBetween(c.start, c.time),
      sleepKind: sleepKindFor(c.start, info?.hours ?? DEFAULT_HOURS),
      action: 'past',
    };
  }
  return { iso: c.time.toISOString(), action: c.action ?? undefined };
}

/* ── Texts ──────────────────────────────────────────────────────────── */

function kindText(kind: string): string {
  return T(`detail.sleep.${kind}` as TranslationKey);
}

/** What a ready choice saves, for the Save button. */
export function sleepWhat(c: MenuChoice, info: SleepInfo | null, o: TextOpts = {}): string {
  const hours = info?.hours ?? DEFAULT_HOURS;
  const span = sleepSpan(c, info);
  switch (c.action) {
    case 'asleep':
      return info?.asleep && info.since
        ? T('sleep.what_restart', { time: shortTime(c.time, o), old: clockTime(info.since, o) })
        : T('sleep.what_asleep', { time: shortTime(c.time, o) });
    case 'woke':
      return span
        ? T('sleep.what_woke', {
          time: shortTime(c.time, o),
          kind: kindText(sleepKindFor(span.start, hours)),
          duration: durationText(minutesBetween(span.start, span.end)),
        })
        // Not asleep: the menu shows the reason, and Save names the action only.
        : T('menu.what_at', { what: T('sleep.woke_up'), time: shortTime(c.time, o) });
    case 'undo':
      return T('sleep.what_undo', { time: info?.since ? clockTime(info.since, o) : '' });
    case 'past':
      return span
        ? T('sleep.what_past', {
          kind: kindText(sleepKindFor(span.start, hours)),
          duration: durationText(minutesBetween(span.start, span.end)),
          start: shortTime(span.start, o),
          end: clockTime(span.end, o),
        })
        : '';
    default:
      return '';
  }
}

/** The top line: "Asleep since 9:15 PM (2h 10m), Alex" or "Awake since 6:00 AM". */
export function sleepStatusText(info: SleepInfo | null, now: Date, o: TextOpts = {}): string {
  if (info?.asleep && info.since) {
    const text = T('sleep.asleep_since', {
      time: shortTime(info.since, o),
      duration: durationText((now.getTime() - info.since.getTime()) / 60_000),
    });
    return info.startedByName ? `${text}, ${info.startedByName}` : text;
  }
  if (info?.awakeSince) return T('sleep.awake_since', { time: shortTime(info.awakeSince, o) });
  return '';
}

/** The reason text of a problem. */
export function sleepProblemText(p: SleepProblem, info: SleepInfo | null, dog: string, o: TextOpts = {}): string {
  switch (p) {
    case 'future': return T('menu.err_future');
    case 'not_asleep': return T('sleep.err_not_asleep', { name: dog });
    case 'before_start': return T('sleep.err_before_start', { time: info?.since ? shortTime(info.since, o) : '' });
    case 'too_long': return T('sleep.err_too_long');
    case 'end_before_start': return T('sleep.err_end_before_start');
    case 'overlap': return T('sleep.err_overlap', { time: info?.since ? shortTime(info.since, o) : '' });
    case 'duplicate': return T('sleep.err_duplicate');
    default: return '';
  }
}
