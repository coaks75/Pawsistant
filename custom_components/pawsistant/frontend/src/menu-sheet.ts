/**
 * Pawsistant Card — the menu sheet for Food, Pee, Poop, Walk, Sleep, Medicine and Weight.
 *
 * Both cards open it from their buttons, and from the edit button of a row. It is a
 * bottom sheet on a phone and a dialog on a wide screen: a header pill with a round
 * close button, the last entry, a time pill, the choices, and 1 Save button that says
 * what it saves. Nothing is saved until Save. Closing the sheet discards the entry.
 *
 * The sheet is mounted on document.body in its own shadow root, so the layout of a
 * card (overflow, transforms) cannot clip it. The theme variables of Home Assistant
 * still reach it, because they are set on the page.
 *
 * The rules are in menu-logic.ts, for Sleep in sleep-logic.ts, for Medicine in
 * medicine-logic.ts and for Weight in weight-logic.ts. The Sleep menu checks its choice at once and shows the reason,
 * because a wrong sleep is hard to see later (for example, Woke up when the pet is not
 * marked asleep). The Medicine menu checks a new name at once in the same way.
 */

import { T } from './i18n';
import { _escapeHTML } from './utils';
import { DATE_INPUT_CSS, toLocalInputValue } from './time-chooser';
import { fireHaptic } from './interactions';
import {
  POOP_QUALITIES, WALK_PICKS, WHOLE_CUPS, QUARTERS,
  checkEntry, editChoice, entryOf, initialChoice, isReady, lastText, longTime, qualityText,
  stepMinutes, whatText,
} from './menu-logic';
import type { LastEvent, MenuChoice, MenuEntry, MenuType, TextOpts } from './menu-logic';
import {
  checkSleep, editSleepChoice, initialSleepChoice, pickSleepAction, sleepEntry, sleepProblemText,
  sleepStatusText, sleepWhat,
} from './sleep-logic';
import type { SleepAction, SleepInfo } from './sleep-logic';
import {
  REPEATS, checkName, dueText, editMedicineChoice, initialMedicineChoice, medicineName, nameProblemText,
  pickMedicine, repeatText,
} from './medicine-logic';
import type { MedicineItem } from './medicine-logic';
import { WEIGHT_MAX, WEIGHT_MIN, WEIGHT_STEP, stepWeight, weightChoice } from './weight-logic';
import type { WeightUnit } from './weight-logic';

/** How long "Saved ✓" shows before the sheet closes. */
export const SAVED_MS = 1500;
/** A tap outside in this time after opening does not close the sheet. */
export const BACKDROP_GRACE_MS = 400;

export interface MenuEdit {
  eventId: string;
  iso: string;
  value?: number | null;
  quality?: string;
  /** True when the note only repeats the details. A change of the details clears it. */
  noteRepeats?: boolean;
  /** Medicine: the medicine of the dose. */
  medicineId?: string;
  /** Weight: the note of the entry. */
  note?: string;
}

/** What Save sends. `note: ''` clears a note that no longer matches the details. */
export type MenuSave = MenuEntry & { note?: string };

export interface MenuOptions {
  type: MenuType;
  /** The display label of the type, such as "Poop". */
  label: string;
  emoji: string;
  lang?: string;
  last: LastEvent | null;
  /** Times (ISO) of the other entries of the type, for the same-minute check. */
  others: string[];
  edit?: MenuEdit;
  /** Saves the entry. Resolve when Home Assistant saved it, reject when it did not. */
  save: (entry: MenuSave) => Promise<void>;
  /** Gets the focus back when the sheet closes. */
  returnFocus?: HTMLElement | null;
  /** Sleep: the sleep state of the pet, and its name for the reasons. */
  sleep?: SleepInfo | null;
  dogName?: string;
  /** Medicine: the medicines of the pet. */
  medicines?: MedicineItem[];
  /** Weight: the unit of the card. */
  unit?: WeightUnit;
  /** The clock, for tests. */
  now?: () => Date;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

let current: { close: () => void } | null = null;

/** Close an open menu (discarding its entry). */
export function closeMenu(): void {
  current?.close();
}

/** True while a menu is open. */
export function isMenuOpen(): boolean {
  return current !== null;
}

/**
 * Open the menu. Resolves with the saved entry, or null when the user closed it
 * without a save.
 */
export function openMenu(opts: MenuOptions): Promise<MenuSave | null> {
  closeMenu();
  const now = opts.now || (() => new Date());
  const unit = opts.unit || 'lbs';
  const text: TextOpts = { lang: opts.lang, unit };
  const { type, edit } = opts;
  const medicines = opts.medicines || [];
  const choice: MenuChoice = type === 'sleep'
    ? (edit ? editSleepChoice(edit) : initialSleepChoice(now()))
    : type === 'medicine'
      ? (edit ? editMedicineChoice(edit) : initialMedicineChoice(medicines, now()))
      : type === 'weight'
        ? (edit ? weightChoice(new Date(edit.iso), edit.value, unit, edit.note) : weightChoice(now(), opts.last?.value, unit))
      : (edit ? editChoice(type, edit) : initialChoice(type, opts.last, now()));
  const startChoice: MenuChoice = { ...choice };
  let state: SaveState = 'idle';
  let problem = '';

  const host = document.createElement('div');
  host.className = 'pawsistant-menu-host';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${MENU_STYLES}</style>${sheetHTML(opts, choice, text, medicines)}`;
  document.body.appendChild(host);

  const $ = <E extends Element = HTMLElement>(sel: string): E => root.querySelector<E>(sel)!;
  const sheet = $('.sheet');
  const saveBtn = $<HTMLButtonElement>('.save');
  const timeBtn = $<HTMLButtonElement>('.main-time');
  const timeInput = $<HTMLInputElement>('.time-input:not(.start-input)');
  // Sleep only: the start of a past sleep, and the labels over the 2 time pills.
  const startBtn = root.querySelector<HTMLButtonElement>('.start-time');
  const startInput = root.querySelector<HTMLInputElement>('.start-input');
  const startLabel = root.querySelector<HTMLElement>('.start-label');
  const timeLabel = root.querySelector<HTMLElement>('.time-label');
  // Medicine only: the form of a new medicine.
  const newMed = root.querySelector<HTMLElement>('.new-med');
  const nameInput = root.querySelector<HTMLInputElement>('.med-name-input');
  // Weight only: the number and the note.
  const weightInput = root.querySelector<HTMLInputElement>('.weight-input');
  const noteInput = root.querySelector<HTMLInputElement>('.note-input');

  let resolveFn: (v: MenuSave | null) => void = () => {};
  const done = new Promise<MenuSave | null>((r) => { resolveFn = r; });
  let closed = false;
  let savedTimer: ReturnType<typeof setTimeout> | null = null;

  const close = (result: MenuSave | null = null): void => {
    if (closed) return;
    closed = true;
    if (savedTimer) clearTimeout(savedTimer);
    document.removeEventListener('keydown', onKey, true);
    host.remove();
    if (current?.close === closeFn) current = null;
    opts.returnFocus?.focus?.();
    resolveFn(result);
  };
  const closeFn = (): void => close(null);
  current = { close: closeFn };

  /* ── Drawing the state ─────────────────────────────────────────────── */

  /**
   * The reason a Sleep choice or a new medicine name cannot be saved: checked at once,
   * not only on Save.
   */
  const liveProblem = (): string => {
    if (state !== 'idle') return '';
    if (type === 'sleep') {
      return sleepProblemText(checkSleep(choice, opts.sleep ?? null, opts.others, now()), opts.sleep ?? null, opts.dogName || '', text);
    }
    if (type === 'medicine' && choice.adding) {
      return nameProblemText(checkName(choice.newName, medicines), opts.dogName || '');
    }
    return '';
  };

  const drawSleep = (): void => {
    const past = choice.action === 'past';
    if (startBtn && startInput && startLabel) {
      startLabel.hidden = !past;
      startBtn.hidden = !past;
      if (!past) startInput.hidden = true;
      if (choice.start) {
        startBtn.querySelector('.time-text')!.textContent = T('menu.time_change', { time: longTime(choice.start, text) });
      }
    }
    if (timeLabel) {
      timeLabel.hidden = !choice.action || choice.action === 'undo';
      timeLabel.textContent = T(choice.action === 'asleep' ? 'sleep.fell_asleep' : 'sleep.woke_up');
    }
    // Undo needs no time.
    timeBtn.hidden = choice.action === 'undo';
    if (timeBtn.hidden) timeInput.hidden = true;
  };

  const update = (): void => {
    if (type === 'sleep') drawSleep();
    if (newMed) newMed.hidden = !choice.adding;
    root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => {
      const on = isPicked(b.dataset.pick!, b.dataset.val!, choice);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const minutes = root.querySelector('.minutes-value');
    if (minutes) minutes.textContent = choice.minutes ? String(choice.minutes) : '–';
    timeBtn.querySelector('.time-text')!.textContent = T('menu.time_change', { time: longTime(choice.time, text) });
    // As wide as its number, so the number and the unit stay in the middle.
    if (weightInput) weightInput.style.width = `calc(${Math.max(3, (choice.weight || '').length)}ch + 10px)`;
    const ready = isReady(type, choice);
    const hint = $('.hint');
    hint.hidden = ready || type === 'weight' || state !== 'idle';
    const shown = problem || liveProblem();
    const err = $('.error');
    err.textContent = shown;
    err.hidden = !shown;
    saveBtn.classList.toggle('ready', ready && state === 'idle' && !shown);
    saveBtn.classList.toggle('saved', state === 'saved');
    // With a problem shown, Save waits for a change (a new time or a new choice).
    saveBtn.disabled = !ready || !!shown || state === 'saving' || state === 'saved' || state === 'failed';
    const label = saveBtn.querySelector('.save-text')!;
    const what = !ready ? ''
      : type === 'sleep' ? sleepWhat(choice, opts.sleep ?? null, text)
        : whatText(type, choice, type === 'medicine' ? medicineName(choice, medicines, opts.label) : opts.label, text);
    if (state === 'saving') label.textContent = T('menu.saving');
    else if (state === 'saved') label.textContent = T('menu.saved', { what });
    else if (!ready) label.textContent = T(type === 'weight' ? 'weight.enter' : 'menu.save_disabled');
    else label.textContent = T(edit ? 'menu.save_changes' : 'menu.save', { what });
  };

  /* ── Events ────────────────────────────────────────────────────────── */

  const changed = (): void => {
    if (state === 'failed') return;
    problem = '';
    update();
  };

  root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => {
    b.addEventListener('click', () => {
      if (state !== 'idle') return;
      pick(b.dataset.pick!, b.dataset.val!, choice);
      if (weightInput) weightInput.value = choice.weight || '';
      fireHaptic(host, 'selection');
      changed();
    });
  });

  nameInput?.addEventListener('input', () => {
    if (state !== 'idle') return;
    choice.newName = nameInput.value;
    changed();
  });

  weightInput?.addEventListener('input', () => {
    if (state !== 'idle') return;
    choice.weight = weightInput.value;
    changed();
  });
  noteInput?.addEventListener('input', () => {
    if (state === 'idle') choice.note = noteInput.value;
  });

  timeBtn.addEventListener('click', () => {
    const open = timeInput.hidden;
    timeInput.hidden = !open;
    timeBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      timeInput.value = toLocalInputValue(choice.time);
      timeInput.max = toLocalInputValue(now());
      timeInput.focus();
    }
  });
  timeInput.addEventListener('change', () => {
    const t = new Date(timeInput.value);
    if (!Number.isNaN(t.getTime())) {
      choice.time = t;
      changed();
    }
  });

  startBtn?.addEventListener('click', () => {
    const open = startInput!.hidden;
    startInput!.hidden = !open;
    startBtn.setAttribute('aria-expanded', String(open));
    if (open && choice.start) {
      startInput!.value = toLocalInputValue(choice.start);
      startInput!.max = toLocalInputValue(now());
      startInput!.focus();
    }
  });
  startInput?.addEventListener('change', () => {
    const t = new Date(startInput.value);
    if (!Number.isNaN(t.getTime())) {
      choice.start = t;
      changed();
    }
  });

  $('.close').addEventListener('click', closeFn);
  // A hold opens the menu while the finger is still down. Lifting it can land on the
  // backdrop, so a tap outside counts only after a short moment.
  const openedAt = Date.now();
  $('.backdrop').addEventListener('click', () => {
    if (Date.now() - openedAt >= BACKDROP_GRACE_MS) closeFn();
  });

  saveBtn.addEventListener('click', () => {
    if (state !== 'idle' || !isReady(type, choice)) return;
    let entry: MenuSave;
    if (type === 'sleep') {
      const reason = liveProblem();
      if (reason) {
        problem = reason;
        fireHaptic(host, 'failure');
        update();
        return;
      }
      entry = sleepEntry(choice, opts.sleep ?? null);
    } else {
      const reason = liveProblem();
      if (reason) {
        problem = reason;
        fireHaptic(host, 'failure');
        update();
        return;
      }
      entry = entryOf(type, choice);
      const found = checkEntry(type, choice, entry, opts.others, now());
      if (found) {
        problem = found === 'future'
          ? T('menu.err_future')
          : T('menu.err_duplicate', { label: opts.label, time: longTime(new Date(entry.iso), text) });
        fireHaptic(host, 'failure');
        update();
        return;
      }
    }
    if (edit?.noteRepeats && detailsChanged(type, startChoice, choice)) entry.note = '';
    state = 'saving';
    update();
    opts.save(entry).then(
      () => {
        if (closed) return;
        state = 'saved';
        fireHaptic(host, 'success');
        update();
        savedTimer = setTimeout(() => close(entry), SAVED_MS);
      },
      (err: unknown) => {
        if (closed) return;
        // A new entry of the pending log stays in the log with Retry. A sleep action
        // (Fell asleep, Woke up, Undo) and an edit are not in the log: try again here.
        // A new medicine that was not added leaves no entry: try again here too.
        const notAdded = !!entry.newMedicine;
        const pendingEntry = !edit && !notAdded && (type !== 'sleep' || entry.action === 'past');
        state = pendingEntry ? 'failed' : 'idle';
        const msg = (err as { message?: string })?.message || '';
        problem = notAdded ? T('med.err_add', { msg })
          : edit ? T('menu.err_update', { msg })
            : pendingEntry ? T('menu.err_failed') : T('sleep.err_failed', { msg });
        fireHaptic(host, 'failure');
        update();
      },
    );
  });

  /* The sheet is modal: Escape closes it and Tab stays inside. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeFn();
    } else if (e.key === 'Tab') {
      const items = Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([hidden])'));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = root.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !active)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', onKey, true);

  update();
  sheet.focus();
  return done;
}

/* ── Choices ─────────────────────────────────────────────────────────── */

function isPicked(kind: string, val: string, c: MenuChoice): boolean {
  switch (kind) {
    case 'whole': return !c.didntEat && c.whole === Number(val);
    case 'quarter': return !c.didntEat && c.quarter === Number(val);
    case 'didnt': return !!c.didntEat;
    case 'quality': return c.quality === val;
    case 'minutes': return c.minutes === Number(val);
    case 'sleep': return c.action === val;
    case 'med': return val === '+new' ? !!c.adding : !c.adding && c.medicineId === val;
    case 'repeat': return c.repeat === val;
    default: return false;
  }
}

function pick(kind: string, val: string, c: MenuChoice): void {
  switch (kind) {
    case 'whole':
    case 'quarter':
      if (c.didntEat) {
        c.didntEat = false;
        c.whole = c.whole ?? 0;
        c.quarter = c.quarter ?? 0;
      }
      if (kind === 'whole') {
        c.whole = Number(val);
        c.quarter = c.quarter ?? 0;
      } else {
        c.quarter = Number(val);
        c.whole = c.whole ?? 0;
      }
      break;
    case 'didnt':
      c.didntEat = !c.didntEat;
      break;
    case 'quality':
      c.quality = val;
      break;
    case 'minutes':
      c.minutes = Number(val);
      break;
    case 'step':
      c.minutes = stepMinutes(c.minutes, Number(val));
      break;
    case 'weight':
      stepWeight(c, Number(val));
      break;
    case 'sleep':
      pickSleepAction(c, val as SleepAction);
      break;
    case 'med':
      pickMedicine(c, val);
      break;
    case 'repeat':
      c.repeat = val;
      break;
  }
}

function detailsChanged(type: MenuType, a: MenuChoice, b: MenuChoice): boolean {
  if (type === 'food') return a.didntEat !== b.didntEat || a.whole !== b.whole || a.quarter !== b.quarter;
  if (type === 'poop') return a.quality !== b.quality;
  if (type === 'walk') return a.minutes !== b.minutes;
  if (type === 'medicine') return !!b.adding || a.medicineId !== b.medicineId;
  if (type === 'sleep') return a.start?.getTime() !== b.start?.getTime() || a.time.getTime() !== b.time.getTime();
  return false;
}

/* ── HTML ────────────────────────────────────────────────────────────── */

function chip(kind: string, val: string | number, label: string, extra = ''): string {
  return `<button type="button" class="chip ${extra}" data-pick="${kind}" data-val="${_escapeHTML(String(val))}" aria-pressed="false">${label}</button>`;
}

/* Firm and Soft are drawn in CSS (a full and a half disc): the text symbols are tiny in some fonts. */
const QUALITY_ICONS: Record<string, string> = { firm: '', normal: '✓', soft: '', diarrhea: '!' };
const FRACTION = ['0', '¼', '½', '¾'];

function sleepChoicesHTML(info: SleepInfo | null): string {
  const act = (a: SleepAction, ico: string, key: 'sleep.fell_asleep' | 'sleep.woke_up' | 'sleep.undo' | 'sleep.past', extra = '') =>
    chip('sleep', a, `<span class="ico" aria-hidden="true">${ico}</span>${T(key)}`, extra);
  // Both Fell asleep and Woke up show at all times, and nothing is picked.
  const undo = info?.asleep ? act('undo', '↩️', 'sleep.undo') : '';
  return `
    <div class="row two">${act('asleep', '😴', 'sleep.fell_asleep')}${act('woke', '☀️', 'sleep.woke_up')}</div>
    ${undo
    ? `<div class="row two">${undo}${act('past', '🕘', 'sleep.past')}</div>`
    : act('past', '🕘', 'sleep.past', 'wide')}`;
}

/** The time pills of the Sleep menu: the start of a past sleep, and the main time. */
function sleepTimesHTML(c: MenuChoice, text: TextOpts): string {
  return `
    <div class="label start-label" hidden>${T('sleep.fell_asleep')}</div>
    <button type="button" class="pill time start-time" aria-expanded="false" hidden>
      <span class="round" aria-hidden="true">🌙</span><span class="time-text">${c.start ? _escapeHTML(longTime(c.start, text)) : ''}</span>
    </button>
    <input type="datetime-local" class="time-input start-input" hidden aria-label="${T('sleep.fell_asleep')}">
    <div class="label time-label" hidden></div>`;
}

/** The medicines of the pet, each with its due day, and the form of a new medicine. */
function medicineChoicesHTML(items: MedicineItem[], text: TextOpts): string {
  const meds = items.map((m) => chip('med', m.id,
    `<span class="ico" aria-hidden="true">💊</span><span class="med-text"><span class="med-name">${_escapeHTML(m.name)}</span>`
    + `<span class="med-due">${_escapeHTML(dueText(m, text))}</span></span>`, 'wide')).join('');
  return `
    <div class="label">${T('med.which')}</div>
    ${meds}
    ${chip('med', '+new', `<span class="ico" aria-hidden="true">＋</span>${T('med.new')}`, 'wide')}
    <div class="new-med" hidden>
      <label class="label" for="pm-med-name">${T('med.name')}</label>
      <input type="text" id="pm-med-name" class="med-name-input" autocomplete="off" placeholder="${_escapeHTML(T('med.name_placeholder'))}">
      <div class="label">${T('med.repeat')}</div>
      <div class="row two">${REPEATS.map((r) => chip('repeat', r, _escapeHTML(repeatText(r)))).join('')}</div>
    </div>`;
}

/** The number with its unit between a minus and a plus button, and the note. */
function weightChoicesHTML(c: MenuChoice): string {
  const unit = _escapeHTML(c.unit || 'lbs');
  const step = (val: number, sign: string) =>
    `<button type="button" class="round" data-pick="weight" data-val="${val}" aria-label="${sign}${WEIGHT_STEP} ${unit}">${sign}</button>`;
  return `
    <label class="label" for="pm-weight">${T('form.weight_label', { unit })}</label>
    <div class="pill weight-row">
      ${step(-1, '−')}
      <span class="weight-box">
        <input type="number" id="pm-weight" class="weight-input" min="${WEIGHT_MIN}" max="${WEIGHT_MAX}" step="${WEIGHT_STEP}"
          inputmode="decimal" autocomplete="off" placeholder="0.0" value="${_escapeHTML(c.weight || '')}">
        <span class="weight-unit">${unit}</span>
      </span>
      ${step(1, '+')}
    </div>
    <label class="label" for="pm-note">${T('form.note_optional')}</label>
    <input type="text" id="pm-note" class="note-input" autocomplete="off" placeholder="${_escapeHTML(T('form.note_placeholder'))}" value="${_escapeHTML(c.note || '')}">`;
}

function choicesHTML(type: MenuType): string {
  if (type === 'food') {
    return `
      <div class="label">${T('menu.cups')}</div>
      <div class="row four">${WHOLE_CUPS.map((n) => chip('whole', n, String(n))).join('')}</div>
      <div class="label">${T('menu.plus')}</div>
      <div class="row four">${QUARTERS.map((q) => chip('quarter', q, FRACTION[q], q ? 'frac' : '')).join('')}</div>
      ${chip('didnt', 1, `<span class="ico" aria-hidden="true">🥣</span>${T('detail.food_none')}`, 'wide')}`;
  }
  if (type === 'poop') {
    return `<div class="row two">${POOP_QUALITIES.map((q) =>
      chip('quality', q, `<span class="ico q-${q}" aria-hidden="true">${QUALITY_ICONS[q]}</span>${qualityText(q)}`)).join('')}</div>`;
  }
  if (type === 'walk') {
    return `
      <div class="label">${T('menu.minutes_walked')} <span class="minutes-value"></span></div>
      <div class="row four">${WALK_PICKS.map((m) => chip('minutes', m, String(m))).join('')}</div>
      <div class="row two">
        <button type="button" class="chip" data-pick="step" data-val="-1">${T('menu.minus_one')}</button>
        <button type="button" class="chip" data-pick="step" data-val="1">${T('menu.plus_one')}</button>
      </div>`;
  }
  return '';
}

function sheetHTML(opts: MenuOptions, c: MenuChoice, text: TextOpts, medicines: MedicineItem[]): string {
  const title = opts.edit
    ? T('menu.edit_title', { label: opts.label })
    : opts.label;
  const sleepStatus = opts.type === 'sleep' ? sleepStatusText(opts.sleep ?? null, opts.now ? opts.now() : new Date(), text) : '';
  const last = sleepStatus
    ? `<div class="last sleep-status">${_escapeHTML(sleepStatus)}</div>`
    : opts.last
      ? `<div class="last"><b>${T('menu.last')}</b> ${_escapeHTML(lastText(opts.type, opts.last, text))}</div>`
      : `<div class="last">${T('menu.none_yet', { label: opts.label })}</div>`;
  const isSleep = opts.type === 'sleep';
  // The Sleep menu shows its actions first: the action says what the time means.
  const sleepChoices = isSleep && !opts.edit ? sleepChoicesHTML(opts.sleep ?? null) : '';
  return `
    <div class="backdrop"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pm-title" tabindex="-1">
      <div class="head">
        <div class="pill title"><span class="round ico-lg" aria-hidden="true">${opts.emoji}</span><span id="pm-title">${_escapeHTML(title)}</span></div>
        <button type="button" class="round close" aria-label="${T('menu.close')}">✕</button>
      </div>
      ${opts.edit ? '' : last}
      ${sleepChoices}
      ${isSleep ? sleepTimesHTML(c, text) : ''}
      ${opts.type === 'walk' ? `<div class="label">${T('menu.walk_ended')}</div>` : ''}
      <button type="button" class="pill time main-time" aria-expanded="false">
        <span class="round" aria-hidden="true">🕒</span><span class="time-text">${_escapeHTML(longTime(c.time, text))}</span>
      </button>
      <input type="datetime-local" class="time-input" hidden aria-label="${T('menu.time_label')}">
      ${opts.type === 'medicine' ? medicineChoicesHTML(medicines, text)
    : opts.type === 'weight' ? weightChoicesHTML(c) : choicesHTML(opts.type)}
      <div class="hint">${T('menu.pick_hint')}</div>
      <div class="error" role="alert" hidden></div>
      <button type="button" class="pill save" disabled>
        <span class="round" aria-hidden="true">✓</span><span class="save-text"></span>
      </button>
    </div>`;
}

/* ── Styles: the look of a bottom sheet with pills and round icons ──── */

const MENU_STYLES = `
  :host { all: initial; }
  .backdrop {
    position: fixed; inset: 0; z-index: 9998;
    background: rgba(0, 0, 0, 0.32);
  }
  .sheet {
    position: fixed; z-index: 9999; left: 50%; bottom: 0;
    transform: translateX(-50%);
    box-sizing: border-box;
    width: min(100vw, 560px);
    max-height: calc(100vh - 24px);
    overflow-y: auto;
    padding: 20px 20px calc(20px + env(safe-area-inset-bottom, 0px));
    border-radius: 32px 32px 0 0;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color, #212121);
    font-family: var(--paper-font-body1_-_font-family, var(--ha-font-family-body, Roboto, system-ui, sans-serif));
    font-size: 16px;
    display: flex; flex-direction: column; gap: 12px;
    box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.18);
    animation: pm-up 0.22s ease-out;
    outline: none;
  }
  @media (min-width: 700px) {
    .sheet { bottom: auto; top: 50%; transform: translate(-50%, -50%); border-radius: 32px; animation: none; }
  }
  @media (prefers-reduced-motion: reduce) { .sheet { animation: none; } }
  @keyframes pm-up { from { transform: translate(-50%, 40px); opacity: 0.4; } to { transform: translate(-50%, 0); opacity: 1; } }
  button { font: inherit; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 2px; }
  .head { display: flex; gap: 12px; align-items: center; }
  .pill {
    display: flex; align-items: center; gap: 14px;
    min-height: 60px; padding: 6px 18px 6px 6px;
    border: 0; border-radius: 999px;
    background: var(--secondary-background-color, #e8e8e8);
    font-weight: 600; text-align: left;
  }
  .title { flex: 1; min-width: 0; }
  .title span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .round {
    flex: none; display: inline-flex; align-items: center; justify-content: center;
    width: 48px; height: 48px; border-radius: 50%;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    font-size: 20px; border: 0;
  }
  .close { width: 60px; height: 60px; background: var(--secondary-background-color, #e8e8e8); font-size: 22px; }
  .last { font-size: 15px; }
  .label { font-weight: 600; font-size: 15px; }
  .time { width: 100%; }
  .time-input, .med-name-input, .note-input {
    box-sizing: border-box; width: 100%; min-height: 48px; padding: 8px 14px;
    border-radius: 16px; border: 1px solid var(--divider-color, #ccc);
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color, #212121); font: inherit;
  }
  ${DATE_INPUT_CSS}
  .weight-row { gap: 10px; padding: 6px; }
  .weight-box { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: center; gap: 6px; }
  .weight-input {
    box-sizing: border-box; min-width: 0; padding: 4px; border: 0; border-radius: 12px;
    background: transparent; color: inherit; font: inherit; font-size: 28px; font-weight: 700; text-align: right;
    appearance: none; -moz-appearance: textfield;
  }
  .weight-input::-webkit-inner-spin-button, .weight-input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .weight-unit { font-size: 17px; }
  .weight-row button.round { font-size: 26px; }
  .row { display: grid; gap: 10px; }
  .row.four { grid-template-columns: repeat(4, 1fr); }
  .row.two { grid-template-columns: repeat(2, 1fr); }
  .chip {
    display: flex; align-items: center; justify-content: center; gap: 10px;
    min-height: 60px; padding: 6px 12px;
    border: 0; border-radius: 999px;
    background: var(--secondary-background-color, #e8e8e8);
    font-size: 17px; font-weight: 600;
  }
  .row.two .chip { justify-content: flex-start; padding-left: 8px; }
  .row.two .chip:not(:has(.ico)) { justify-content: center; padding-left: 12px; }
  .chip .ico {
    display: inline-flex; align-items: center; justify-content: center;
    width: 44px; height: 44px; border-radius: 50%; font-size: 18px;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color, #212121);
  }
  .chip.wide { justify-content: flex-start; padding-left: 8px; }
  .chip.frac { font-size: 26px; }
  .med-text { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; text-align: left; }
  .med-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .med-due { font-size: 14px; font-weight: 400; opacity: 0.8; }
  .new-med { display: flex; flex-direction: column; gap: 12px; }
  .q-firm::before, .q-soft::before {
    content: ''; width: 18px; height: 18px; border-radius: 50%;
    border: 2px solid currentColor; box-sizing: border-box;
  }
  .q-firm::before { background: currentColor; }
  .q-soft::before { background: linear-gradient(90deg, currentColor 50%, transparent 50%); }
  .chip.on { background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); }
  .hint { font-size: 15px; color: var(--secondary-text-color, #727272); }
  .error {
    font-size: 15px; font-weight: 600; padding: 10px 14px; border-radius: 16px;
    color: var(--error-color, #db4437);
    background: color-mix(in srgb, var(--error-color, #db4437) 12%, transparent);
  }
  [hidden] { display: none !important; }
  .save { width: 100%; color: var(--secondary-text-color, #727272); }
  .save.ready, .save.saved {
    background: var(--success-color, #43a047); color: #fff;
  }
  .save .round { color: var(--primary-text-color, #212121); }
  .save:disabled { cursor: default; }
`;
