/**
 * Pawsistant Card — the rules of the Weight menu (no DOM).
 *
 * The store always keeps pounds. The menu shows and reads the unit of the card, and
 * weightPart converts the value back. An edit that does not change the number keeps the
 * stored pounds, so a display in kilograms does not round them.
 */

import type { MenuChoice, MenuEntry } from './menu-logic';
import { toDisplayWeight } from './utils';

export type WeightUnit = 'kg' | 'lbs';
export const WEIGHT_MIN = 1;
export const WEIGHT_MAX = 999;
/** One tap on the minus or the plus button. */
export const WEIGHT_STEP = 0.1;
/** Pounds per kilogram. */
const LBS_PER_KG = 2.20462;

/** The start of the menu: the last weight, or the saved weight and note of an edit. */
export function weightChoice(time: Date, lbs: number | null | undefined, unit: WeightUnit, note = ''): MenuChoice {
  const shown = toDisplayWeight(lbs, unit);
  const weight = shown === null ? '' : String(shown);
  return { time, weight, unit, note, startWeight: weight, startLbs: lbs ?? null };
}

/** The number in the menu, or null when it is not from 1 to 999. */
export function weightNumber(c: MenuChoice): number | null {
  const n = parseFloat(c.weight || '');
  return Number.isNaN(n) || n < WEIGHT_MIN || n > WEIGHT_MAX ? null : n;
}

/** The weight and the note to save. Call only when weightNumber is not null. */
export function weightPart(c: MenuChoice): Pick<MenuEntry, 'value' | 'note'> {
  const n = weightNumber(c)!;
  const same = typeof c.startLbs === 'number' && c.weight === c.startWeight;
  const value = same ? c.startLbs! : c.unit === 'kg' ? Math.round(n * LBS_PER_KG * 10) / 10 : n;
  return { value, note: (c.note || '').trim() };
}

/** Add 1 step up (1) or down (-1) to the number, within the limits. */
export function stepWeight(c: MenuChoice, direction: number): void {
  const n = parseFloat(c.weight || '');
  const next = (Number.isNaN(n) ? 0 : n) + direction * WEIGHT_STEP;
  c.weight = String(Math.round(Math.max(WEIGHT_MIN, Math.min(WEIGHT_MAX, next)) * 10) / 10);
}

/** "25.4 lbs", from stored pounds. */
export function weightText(lbs: number, unit: WeightUnit): string {
  return `${toDisplayWeight(lbs, unit)} ${unit}`;
}
