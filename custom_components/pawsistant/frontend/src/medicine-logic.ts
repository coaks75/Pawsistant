/**
 * Pawsistant Card — the rules of the Medicine menu (no DOM).
 *
 * Each pet has its own medicines. A medicine has a name and 1 schedule (repeat). The
 * Medicine Next Due sensor of the pet lists them with their due state, and the menu
 * reads that list. Home Assistant counts the due days (medicines.py), so the card only
 * shows them.
 *
 *  - A new dose needs a medicine: 1 of the list, or a new one (a name and a repeat).
 *    A new medicine is added when Save is pressed, and not before.
 *  - An edit can keep a dose with no medicine (a dose from before this menu).
 */

import type { HomeAssistant } from './types';
import { T } from './i18n';
import type { TranslationKey } from './i18n';
import type { MenuChoice, TextOpts } from './menu-logic';

export const REPEATS = ['once', 'daily', 'weekly', 'biweekly', 'monthly', 'quarterly'] as const;
export type Repeat = typeof REPEATS[number];
export const MAX_NAME_LEN = 40;

/** A medicine of the pet, as the Medicine Next Due sensor lists it. */
export interface MedicineItem {
  id: string;
  name: string;
  repeat: string;
  /** ISO date (YYYY-MM-DD) of the next dose, or null (no dose yet, or one-time). */
  nextDue: string | null;
  /** Days to the next dose: 0 is today, negative is overdue. */
  daysLeft: number | null;
  lastDose: string | null;
}

/* ── Reading Home Assistant ─────────────────────────────────────────── */

/**
 * The medicines of a pet, or null when Home Assistant has no Medicine Next Due sensor
 * for it (an older version). The sensor is found by its attributes, never by an entity
 * id built from the name.
 */
export function medicinesOf(hass: HomeAssistant | null | undefined, dog: string): MedicineItem[] | null {
  if (!hass || !dog) return null;
  const want = dog.toLowerCase();
  for (const state of Object.values(hass.states)) {
    const a = state.attributes || {};
    if (a.pawsistant_sensor !== 'medicines') continue;
    if (typeof a.dog !== 'string' || a.dog.toLowerCase() !== want) continue;
    const list = Array.isArray(a.medicines) ? a.medicines : [];
    return list
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string')
      .map((m) => ({
        id: m.id as string,
        name: typeof m.name === 'string' ? m.name : '',
        repeat: typeof m.repeat === 'string' ? m.repeat : 'once',
        nextDue: typeof m.next_due === 'string' ? m.next_due : null,
        daysLeft: typeof m.days_left === 'number' ? m.days_left : null,
        lastDose: typeof m.last_dose === 'string' ? m.last_dose : null,
      }));
  }
  return null;
}

/* ── Rules ──────────────────────────────────────────────────────────── */

/** The name without outer spaces and with single spaces. */
export function cleanName(name: string | null | undefined): string {
  return (name || '').split(/\s+/).filter(Boolean).join(' ');
}

export type NameProblem = 'long' | 'taken' | null;

/** A problem of a new name that the menu shows at once. An empty name is not ready. */
export function checkName(name: string | null | undefined, items: MedicineItem[]): NameProblem {
  const clean = cleanName(name);
  if (clean.length > MAX_NAME_LEN) return 'long';
  const want = clean.toLocaleLowerCase();
  if (clean && items.some((m) => m.name.toLocaleLowerCase() === want)) return 'taken';
  return null;
}

/** The choice a new Medicine menu opens with. A pet with 1 medicine has it picked. */
export function initialMedicineChoice(items: MedicineItem[], now: Date): MenuChoice {
  return {
    time: now,
    medicineId: items.length === 1 ? items[0].id : null,
    adding: items.length === 0,
    newName: '',
    repeat: null,
  };
}

/** The choice of an edit menu, from the saved dose. */
export function editMedicineChoice(ev: { iso: string; medicineId?: string }): MenuChoice {
  return {
    time: new Date(ev.iso),
    medicineId: ev.medicineId || null,
    medicineOptional: true,
    adding: false,
    newName: '',
    repeat: null,
  };
}

/** Pick a medicine of the list, or open the form of a new one. */
export function pickMedicine(c: MenuChoice, id: string): void {
  if (id === '+new') {
    c.adding = true;
    c.medicineId = null;
  } else {
    c.adding = false;
    c.medicineId = id;
  }
}

/** True when the choice has a medicine. A name problem (checkName) is shown apart. */
export function isMedicineReady(c: MenuChoice): boolean {
  if (c.adding) {
    return !!cleanName(c.newName) && !!c.repeat && (REPEATS as readonly string[]).includes(c.repeat);
  }
  return !!c.medicineId || !!c.medicineOptional;
}

/** What a Medicine menu saves: a medicine of the list, or a new one to add first. */
export interface MedicinePart {
  medicineId?: string;
  newMedicine?: { name: string; repeat: string };
}

export function medicinePart(c: MenuChoice): MedicinePart {
  if (c.adding) return { newMedicine: { name: cleanName(c.newName), repeat: c.repeat! } };
  return c.medicineId ? { medicineId: c.medicineId } : {};
}

/* ── Texts ──────────────────────────────────────────────────────────── */

export function repeatText(repeat: string): string {
  return (REPEATS as readonly string[]).includes(repeat)
    ? T(`med.repeat.${repeat}` as TranslationKey)
    : repeat;
}

/** "Fri, Jan 11" for an ISO date, in the date of the calendar (no time zone shift). */
export function dueDate(iso: string, o: TextOpts = {}): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(o.lang || undefined, {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** The line under a medicine: "Due today", "Due Fri, Jan 11", "Overdue since …". */
export function dueText(m: MedicineItem, o: TextOpts = {}): string {
  if (m.nextDue && m.daysLeft !== null) {
    if (m.daysLeft === 0) return T('med.due_today');
    if (m.daysLeft < 0) return T('med.overdue', { date: dueDate(m.nextDue, o) });
    return T('med.due_on', { date: dueDate(m.nextDue, o) });
  }
  if (!m.lastDose) return T('med.no_dose');
  return repeatText(m.repeat);
}

/** The name of the medicine that the choice saves, for the Save button. */
export function medicineName(c: MenuChoice, items: MedicineItem[], fallback: string): string {
  if (c.adding) return cleanName(c.newName) || fallback;
  return items.find((m) => m.id === c.medicineId)?.name || fallback;
}

export function nameProblemText(p: NameProblem, dogName: string): string {
  if (p === 'long') return T('med.err_name_long', { max: MAX_NAME_LEN });
  if (p === 'taken') return T('med.err_name_taken', { name: dogName });
  return '';
}
