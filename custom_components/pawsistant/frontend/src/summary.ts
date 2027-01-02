/**
 * Pawsistant Card — the summary at the top of the card.
 *
 * "Right now: awake for 1h 12m", the last pee and poop, the food, walks and sleep of today,
 * and the next medicine. Every number comes from a sensor, so the card and an automation
 * always agree. A row shows only when the pet has data for it: a pet with no logged walk
 * has no walk row.
 *
 * The rows are text with no DOM. The card draws them again each half minute, because the
 * durations grow with no change in Home Assistant.
 */

import type { HomeAssistant } from './types';
import { T, TP, getLang } from './i18n';
import type { TranslationKey } from './i18n';
import { _escapeHTML } from './utils';
import { cupsAmount, durationText } from './event-detail';
import { lastEventOf } from './menu-logic';
import { sleepInfoOf } from './sleep-logic';
import { dueText, medicinesOf } from './medicine-logic';

/** The time between 2 draws, in milliseconds. */
export const SUMMARY_TICK_MS = 30_000;

export interface SummaryRow {
  key: 'now' | 'pee' | 'poop' | 'food' | 'walk' | 'sleep' | 'medicine';
  label: string;
  text: string;
  /** A medicine that is due today or overdue. */
  due?: boolean;
}

/** "45m", "2h 30m" or "2d 3h" since *then*. A time in the future is "0m". */
function sinceText(then: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 60_000));
  if (minutes < 24 * 60) return durationText(minutes);
  const hours = Math.floor(minutes / 60);
  return T('summary.days_hours', { d: Math.floor(hours / 24), h: hours % 24 });
}

/** A day total: the state of the sensor with this pawsistant_sensor, and 1 count attribute. */
function totalOf(hass: HomeAssistant, dog: string, kind: string, countKey: string): { amount: number; count: number } | null {
  const want = dog.toLowerCase();
  for (const state of Object.values(hass.states)) {
    const a = state.attributes || {};
    if (a.pawsistant_sensor !== kind || typeof a.dog !== 'string' || a.dog.toLowerCase() !== want) continue;
    const amount = parseFloat(state.state);
    return Number.isFinite(amount) ? { amount, count: Number(a[countKey]) || 0 } : null;
  }
  return null;
}

function numberText(n: number, digits: number): string {
  return new Intl.NumberFormat(getLang() || undefined, { maximumFractionDigits: digits }).format(n);
}

function cupsText(cups: number): string {
  // Up to 1 cup is "cup", as in the timeline. 0 and more than 1 are "cups".
  return TP('detail.cups', cups > 0 && cups <= 1 ? 1 : 2, { amount: cupsAmount(cups) ?? numberText(cups, 2) });
}

/** "(soft)": the quality of a poop. German writes its nouns with a capital. */
function qualityText(quality: string | undefined): string {
  if (!quality || !['firm', 'normal', 'soft', 'diarrhea'].includes(quality)) return '';
  const text = T(`detail.quality.${quality}` as TranslationKey);
  const lang = getLang() || 'en';
  return ` (${lang.startsWith('de') ? text : text.toLocaleLowerCase(lang)})`;
}

/** The rows for a pet, in order. Empty when the pet has no data, or an old Pawsistant. */
export function summaryRows(hass: HomeAssistant, dog: string, now: Date): SummaryRow[] {
  const rows: SummaryRow[] = [];

  const sleep = sleepInfoOf(hass, dog);
  if (sleep?.asleep && sleep.since) {
    rows.push({ key: 'now', label: T('summary.now'), text: T('summary.asleep', { duration: sinceText(sleep.since, now) }) });
  } else if (sleep?.awakeSince) {
    rows.push({ key: 'now', label: T('summary.now'), text: T('summary.awake', { duration: sinceText(sleep.awakeSince, now) }) });
  }

  for (const key of ['pee', 'poop'] as const) {
    const last = lastEventOf(hass, dog, key);
    if (!last) continue;
    const ago = T('summary.ago', { duration: sinceText(new Date(last.iso), now) });
    rows.push({ key, label: T(`summary.last_${key}`), text: ago + (key === 'poop' ? qualityText(last.quality) : '') });
  }

  const food = lastEventOf(hass, dog, 'food') && totalOf(hass, dog, 'daily_food_amount', 'meals');
  if (food) {
    rows.push({ key: 'food', label: T('summary.food'), text: `${cupsText(food.amount)}, ${TP('summary.meals', food.count)}` });
  }
  const walk = lastEventOf(hass, dog, 'walk') && totalOf(hass, dog, 'daily_walk_minutes', 'walks');
  if (walk) {
    rows.push({ key: 'walk', label: T('summary.walk'), text: `${TP('detail.walk_minutes', walk.amount)}, ${TP('summary.walks', walk.count)}` });
  }
  const slept = lastEventOf(hass, dog, 'sleep') && totalOf(hass, dog, 'daily_sleep_hours', 'naps');
  if (slept) {
    const hours = T('summary.hours', { n: numberText(slept.amount, 1) });
    rows.push({ key: 'sleep', label: T('summary.sleep'), text: `${hours}, ${TP('summary.naps', slept.count)}` });
  }

  const [next] = (medicinesOf(hass, dog) ?? [])
    .filter((m) => m.nextDue)
    .sort((a, b) => a.nextDue!.localeCompare(b.nextDue!));
  if (next) {
    rows.push({
      key: 'medicine',
      label: T('summary.medicine'),
      text: `${next.name}: ${dueText(next, { lang: getLang() || undefined })}`,
      due: next.daysLeft !== null && next.daysLeft <= 0,
    });
  }
  return rows;
}

/** The HTML of the rows. The names in it are escaped. */
export function summaryHTML(rows: SummaryRow[]): string {
  return rows.map((r) => `
    <div class="sum-row${r.due ? ' due' : ''}" data-key="${r.key}">
      <dt>${_escapeHTML(r.label)}</dt><dd>${_escapeHTML(r.text)}</dd>
    </div>`).join('');
}

export const SUMMARY_CSS = `
  .summary {
    margin: 0;
    padding: 10px 16px;
    display: grid;
    gap: 6px;
    border-bottom: 1px solid var(--divider-color, #e0e0e0);
    font-size: 14px;
    line-height: 1.35;
  }
  .summary:empty { display: none; }
  .sum-row { display: flex; gap: 12px; justify-content: space-between; align-items: baseline; }
  .sum-row dt { color: var(--secondary-text-color); flex-shrink: 0; }
  .sum-row dd {
    margin: 0;
    color: var(--primary-text-color);
    font-weight: 500;
    text-align: end;
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .sum-row.due dd { color: var(--error-color, #db4437); }
`;
