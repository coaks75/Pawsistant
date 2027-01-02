/**
 * Pawsistant Card — the menu sheet for Food, Pee, Poop and Walk.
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
 * The rules are in menu-logic.ts.
 */

import { T } from './i18n';
import { _escapeHTML } from './utils';
import { toLocalInputValue } from './time-chooser';
import { fireHaptic } from './interactions';
import {
  POOP_QUALITIES, WALK_PICKS, WHOLE_CUPS, QUARTERS,
  checkEntry, editChoice, entryOf, initialChoice, isReady, lastText, longTime, qualityText,
  stepMinutes, whatText,
} from './menu-logic';
import type { LastEvent, MenuChoice, MenuEntry, MenuType, TextOpts } from './menu-logic';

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
  const text: TextOpts = { lang: opts.lang };
  const { type, edit } = opts;
  const choice: MenuChoice = edit ? editChoice(type, edit) : initialChoice(type, opts.last, now());
  const startChoice: MenuChoice = { ...choice };
  let state: SaveState = 'idle';
  let problem = '';

  const host = document.createElement('div');
  host.className = 'pawsistant-menu-host';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${MENU_STYLES}</style>${sheetHTML(opts, choice, text)}`;
  document.body.appendChild(host);

  const $ = <E extends Element = HTMLElement>(sel: string): E => root.querySelector<E>(sel)!;
  const sheet = $('.sheet');
  const saveBtn = $<HTMLButtonElement>('.save');
  const timeBtn = $<HTMLButtonElement>('.time');
  const timeInput = $<HTMLInputElement>('.time-input');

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

  const update = (): void => {
    root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => {
      const on = isPicked(b.dataset.pick!, b.dataset.val!, choice);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const minutes = root.querySelector('.minutes-value');
    if (minutes) minutes.textContent = choice.minutes ? String(choice.minutes) : '–';
    timeBtn.querySelector('.time-text')!.textContent = T('menu.time_change', { time: longTime(choice.time, text) });
    const ready = isReady(type, choice);
    const hint = $('.hint');
    hint.hidden = ready || state !== 'idle';
    const err = $('.error');
    err.textContent = problem;
    err.hidden = !problem;
    saveBtn.classList.toggle('ready', ready && state === 'idle' && !problem);
    saveBtn.classList.toggle('saved', state === 'saved');
    // With a problem shown, Save waits for a change (a new time or a new choice).
    saveBtn.disabled = !ready || !!problem || state === 'saving' || state === 'saved' || state === 'failed';
    const label = saveBtn.querySelector('.save-text')!;
    const what = ready ? whatText(type, choice, opts.label, text) : '';
    if (state === 'saving') label.textContent = T('menu.saving');
    else if (state === 'saved') label.textContent = T('menu.saved', { what });
    else if (!ready) label.textContent = T('menu.save_disabled');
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
      fireHaptic(host, 'selection');
      changed();
    });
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

  $('.close').addEventListener('click', closeFn);
  // A hold opens the menu while the finger is still down. Lifting it can land on the
  // backdrop, so a tap outside counts only after a short moment.
  const openedAt = Date.now();
  $('.backdrop').addEventListener('click', () => {
    if (Date.now() - openedAt >= BACKDROP_GRACE_MS) closeFn();
  });

  saveBtn.addEventListener('click', () => {
    if (state !== 'idle' || !isReady(type, choice)) return;
    const entry: MenuSave = entryOf(type, choice);
    const found = checkEntry(type, choice, entry, opts.others, now());
    if (found) {
      problem = found === 'future'
        ? T('menu.err_future')
        : T('menu.err_duplicate', { label: opts.label, time: longTime(new Date(entry.iso), text) });
      fireHaptic(host, 'failure');
      update();
      return;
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
        state = edit ? 'idle' : 'failed';
        const msg = (err as { message?: string })?.message || '';
        problem = edit ? T('menu.err_update', { msg }) : T('menu.err_failed');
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
  }
}

function detailsChanged(type: MenuType, a: MenuChoice, b: MenuChoice): boolean {
  if (type === 'food') return a.didntEat !== b.didntEat || a.whole !== b.whole || a.quarter !== b.quarter;
  if (type === 'poop') return a.quality !== b.quality;
  if (type === 'walk') return a.minutes !== b.minutes;
  return false;
}

/* ── HTML ────────────────────────────────────────────────────────────── */

function chip(kind: string, val: string | number, label: string, extra = ''): string {
  return `<button type="button" class="chip ${extra}" data-pick="${kind}" data-val="${_escapeHTML(String(val))}" aria-pressed="false">${label}</button>`;
}

/* Firm and Soft are drawn in CSS (a full and a half disc): the text symbols are tiny in some fonts. */
const QUALITY_ICONS: Record<string, string> = { firm: '', normal: '✓', soft: '', diarrhea: '!' };
const FRACTION = ['0', '¼', '½', '¾'];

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

function sheetHTML(opts: MenuOptions, c: MenuChoice, text: TextOpts): string {
  const title = opts.edit
    ? T('menu.edit_title', { label: opts.label })
    : opts.label;
  const last = opts.last
    ? `<div class="last"><b>${T('menu.last')}</b> ${_escapeHTML(lastText(opts.type, opts.last, text))}</div>`
    : `<div class="last">${T('menu.none_yet', { label: opts.label })}</div>`;
  return `
    <div class="backdrop"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pm-title" tabindex="-1">
      <div class="head">
        <div class="pill title"><span class="round ico-lg" aria-hidden="true">${opts.emoji}</span><span id="pm-title">${_escapeHTML(title)}</span></div>
        <button type="button" class="round close" aria-label="${T('menu.close')}">✕</button>
      </div>
      ${opts.edit ? '' : last}
      ${opts.type === 'walk' ? `<div class="label">${T('menu.walk_ended')}</div>` : ''}
      <button type="button" class="pill time" aria-expanded="false">
        <span class="round" aria-hidden="true">🕒</span><span class="time-text">${_escapeHTML(longTime(c.time, text))}</span>
      </button>
      <input type="datetime-local" class="time-input" hidden aria-label="${T('menu.time_label')}">
      ${choicesHTML(opts.type)}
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
  .time-input {
    box-sizing: border-box; width: 100%; min-height: 48px; padding: 8px 14px;
    border-radius: 16px; border: 1px solid var(--divider-color, #ccc);
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color, #212121); font: inherit;
  }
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
