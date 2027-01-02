/**
 * Pawsistant Card — the menus for Food, Pee, Poop and Walk (menu-logic.ts, menu-sheet.ts).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  hasMenu, holdLogsAtOnce, isReady, entryOf, initialChoice, editChoice, splitCups, stepMinutes,
  checkEntry, whatText, lastText, lastEventOf, knownTimes, cupsText,
} from '../src/menu-logic.js';
import { openMenu, closeMenu, isMenuOpen, SAVED_MS, BACKDROP_GRACE_MS } from '../src/menu-sheet.js';
import { setLang } from '../src/i18n/index.js';

const NOW = new Date('2026-12-31T16:38:00Z');
const now = () => NOW;
const o = { lang: 'en-US' };

afterEach(() => {
  closeMenu();
  setLang('en');
  vi.useRealTimers();
});

describe('which types have a menu', () => {
  it('Food, Pee, Poop, Walk, Sleep, Medicine and Weight', () => {
    expect(['food', 'pee', 'poop', 'walk', 'sleep', 'medicine', 'weight'].every(hasMenu)).toBe(true);
    expect(hasMenu('sick')).toBe(false);
    expect(hasMenu(undefined)).toBe(false);
  });

  it('a hold logs at once only for Pee and types with no menu', () => {
    expect(holdLogsAtOnce('pee')).toBe(true);
    expect(holdLogsAtOnce('treat')).toBe(true);
    expect(holdLogsAtOnce('food')).toBe(false);
    expect(holdLogsAtOnce('poop')).toBe(false);
    expect(holdLogsAtOnce('walk')).toBe(false);
    expect(holdLogsAtOnce('sleep')).toBe(false);
    expect(holdLogsAtOnce('weight')).toBe(false);
  });
});

describe('food', () => {
  it('opens on the last amount, and refuses 0 cups through the amounts', () => {
    const c = initialChoice('food', { iso: NOW.toISOString(), value: 1.5 }, NOW);
    expect([c.whole, c.quarter]).toEqual([1, 2]);
    expect(isReady('food', { time: NOW, whole: 0, quarter: 0 })).toBe(false);
    expect(isReady('food', { time: NOW, whole: 0, quarter: 1 })).toBe(true);
  });

  it('starts with nothing picked when the last meal was "Didn\'t eat" or there is none', () => {
    expect(initialChoice('food', { iso: '', value: 0 }, NOW).whole).toBeNull();
    expect(initialChoice('food', null, NOW).whole).toBeNull();
  });

  it('"Didn\'t eat" saves 0', () => {
    const c = { time: NOW, didntEat: true, whole: null, quarter: null };
    expect(isReady('food', c)).toBe(true);
    expect(entryOf('food', c)).toEqual({ iso: NOW.toISOString(), value: 0 });
  });

  it('splits amounts into cups and quarters', () => {
    expect(splitCups(2.75)).toEqual({ whole: 2, quarter: 3 });
    expect(splitCups(5)).toEqual({ whole: 3, quarter: 3 }); // capped to the buttons
    expect(splitCups(0.3)).toBeNull();
  });

  it('shows fractions, never decimals', () => {
    expect(cupsText(0.75)).toBe('¾ cup');
    expect(cupsText(1.5)).toBe('1½ cups');
    expect(cupsText(0)).toBe("Didn't eat");
  });
});

describe('poop', () => {
  it('has nothing preselected, and saves the quality with its value', () => {
    const c = initialChoice('poop', { iso: '', value: 3, quality: 'soft' }, NOW);
    expect(c.quality).toBeNull();
    expect(isReady('poop', c)).toBe(false);
    c.quality = 'diarrhea';
    expect(entryOf('poop', c)).toEqual({ iso: NOW.toISOString(), quality: 'diarrhea', value: 4 });
  });

  it('an edit finds the quality from the value when the field is missing', () => {
    expect(editChoice('poop', { iso: NOW.toISOString(), value: 2 }).quality).toBe('normal');
  });
});

describe('walk', () => {
  it('asks for the end, and stores the start', () => {
    const c = { time: NOW, minutes: 21 };
    expect(entryOf('walk', c)).toEqual({ iso: '2026-12-31T16:17:00.000Z', value: 21 });
  });

  it('an edit shows the end of the walk', () => {
    const c = editChoice('walk', { iso: '2026-12-31T16:17:00.000Z', value: 21 });
    expect(c.time.toISOString()).toBe(NOW.toISOString());
    expect(c.minutes).toBe(21);
  });

  it('remembers the last minutes, and steps by 1 within limits', () => {
    expect(initialChoice('walk', { iso: '', value: 25 }, NOW).minutes).toBe(25);
    expect(initialChoice('walk', null, NOW).minutes).toBeNull();
    expect(stepMinutes(1, -1)).toBe(1);
    expect(stepMinutes(null, 1)).toBe(1);
    expect(stepMinutes(600, 1)).toBe(600);
  });

  it('shows the whole span on Save', () => {
    const text = whatText('walk', { time: NOW, minutes: 21 }, 'Walk', { lang: 'en-US', timeZone: 'UTC' });
    expect(text).toBe('21 min, 4:17 PM to 4:38 PM');
  });
});

describe('checks', () => {
  it('refuses a time more than 60 seconds ahead', () => {
    const e = { iso: NOW.toISOString() };
    expect(checkEntry('pee', { time: new Date(NOW.getTime() + 59_000) }, e, [], NOW)).toBeNull();
    expect(checkEntry('pee', { time: new Date(NOW.getTime() + 61_000) }, e, [], NOW)).toBe('future');
  });

  it('refuses a second entry of the type in the same minute', () => {
    const e = { iso: '2026-12-31T16:38:30Z' };
    expect(checkEntry('pee', { time: NOW }, e, ['2026-12-31T16:38:05Z'], NOW)).toBe('duplicate');
    expect(checkEntry('pee', { time: NOW }, e, ['2026-12-31T16:37:59Z'], NOW)).toBeNull();
  });

  it('knows the times of the log rows and the last event, without the edited entry', () => {
    const rows = [
      { type: 'pee', iso: 'a', event_id: '1' },
      { type: 'poop', iso: 'b', event_id: '2' },
      { type: 'pee', iso: 'c', event_id: '3' },
    ];
    expect(knownTimes('pee', rows, { iso: 'd', event_id: '4' })).toEqual(['a', 'c', 'd']);
    expect(knownTimes('pee', rows, { iso: 'a', event_id: '1' }, '1')).toEqual(['c']);
  });
});

describe('the last entry', () => {
  const hass = {
    states: {
      'sensor.x_most_recent_poop': {
        state: '2026-12-31T15:27:00+00:00',
        attributes: { dog: 'Biscuit', event_type: 'poop', device_class: 'timestamp', value: 3, quality: 'soft', created_by_name: 'Alex' },
      },
      'sensor.x_daily_poop_count': { state: '2', attributes: { dog: 'Biscuit', event_type: 'poop' } },
      'sensor.y_most_recent_poop': {
        state: '2026-12-31T10:00:00+00:00',
        attributes: { dog: 'Other', event_type: 'poop', device_class: 'timestamp', value: 1 },
      },
    },
  };

  it('comes from the Most Recent sensor of the pet, found by its attributes', () => {
    const last = lastEventOf(hass, 'biscuit', 'poop');
    expect(last.quality).toBe('soft');
    expect(last.iso).toBe('2026-12-31T15:27:00+00:00');
    expect(lastEventOf(hass, 'Biscuit', 'walk')).toBeNull();
  });

  it('is written as time, details and person', () => {
    const last = lastEventOf(hass, 'Biscuit', 'poop');
    expect(lastText('poop', last, { lang: 'en-US', timeZone: 'UTC' })).toBe('Thu 3:27 PM, Soft, Alex');
    expect(lastText('food', { iso: NOW.toISOString(), value: 1.5 }, { lang: 'en-US', timeZone: 'UTC' }))
      .toBe('Thu 4:38 PM, 1½ cups');
  });
});

/* ── The sheet ────────────────────────────────────────────────────────── */

function sheet() {
  const host = document.querySelector('.pawsistant-menu-host');
  return host ? host.shadowRoot : null;
}
const q = (sel) => sheet().querySelector(sel);
const saveText = () => q('.save-text').textContent;
const pick = (kind, val) => q(`[data-pick="${kind}"][data-val="${val}"]`).click();

function open(extra = {}) {
  const save = vi.fn().mockResolvedValue(undefined);
  const done = openMenu({ type: 'poop', label: 'Poop', emoji: '💩', lang: 'en-US', last: null, others: [], save, now, ...extra });
  return { save, done };
}

describe('the menu sheet', () => {
  beforeEach(() => setLang('en'));

  it('is a modal dialog on the page, with the label and the time', () => {
    open();
    expect(isMenuOpen()).toBe(true);
    const dialog = q('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(q('#pm-title').textContent).toBe('Poop');
    expect(q('.time-text').textContent).toContain('(tap to change)');
    expect(q('.last').textContent).toBe('No Poop logged yet');
  });

  it('keeps Save grey until a choice, then names what it saves', () => {
    open();
    expect(q('.save').disabled).toBe(true);
    expect(saveText()).toBe('Pick one above to save');
    expect(q('.hint').hidden).toBe(false);
    pick('quality', 'soft');
    expect(q('.save').disabled).toBe(false);
    expect(q('.save').classList.contains('ready')).toBe(true);
    expect(saveText()).toMatch(/^Save: Soft at Thu /);
    expect(q('[data-val="soft"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('saves, shows "Saved", then closes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { save, done } = open();
    pick('quality', 'soft');
    q('.save').click();
    expect(save).toHaveBeenCalledWith({ iso: NOW.toISOString(), quality: 'soft', value: 3 });
    expect(saveText()).toBe('Saving…');
    await Promise.resolve();
    await Promise.resolve();
    expect(saveText()).toMatch(/^Saved ✓ Soft at /);
    vi.advanceTimersByTime(SAVED_MS);
    expect(isMenuOpen()).toBe(false);
    expect(await done).toEqual({ iso: NOW.toISOString(), quality: 'soft', value: 3 });
  });

  it('saves only once for a double tap', async () => {
    const { save } = open();
    pick('quality', 'firm');
    q('.save').click();
    q('.save').click();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('discards the entry when closed without Save', async () => {
    const { save, done } = open();
    pick('quality', 'soft');
    q('.close').click();
    expect(await done).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(document.querySelector('.pawsistant-menu-host')).toBeNull();
  });

  it('closes with Escape and with a tap outside', async () => {
    let { done } = open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await done).toBeNull();
    vi.useFakeTimers({ toFake: ['Date'] });
    ({ done } = open());
    q('.backdrop').click(); // the finger of a hold lifts on the backdrop: ignored
    expect(isMenuOpen()).toBe(true);
    vi.advanceTimersByTime(BACKDROP_GRACE_MS);
    q('.backdrop').click();
    expect(await done).toBeNull();
  });

  it('shows the reason when a second entry is in the same minute', () => {
    const { save } = open({ type: 'pee', label: 'Pee', others: [NOW.toISOString()] });
    q('.save').click();
    expect(save).not.toHaveBeenCalled();
    expect(q('.error').hidden).toBe(false);
    expect(q('.error').textContent).toMatch(/^A Pee entry is already logged at /);
    // Save waits for a change while the reason shows.
    expect(q('.save').disabled).toBe(true);
    expect(q('.save').classList.contains('ready')).toBe(false);
  });

  it('shows the reason for a time in the future', () => {
    const { save } = open({ type: 'pee', label: 'Pee' });
    const input = q('.time-input');
    q('.time').click();
    expect(input.hidden).toBe(false);
    const later = new Date(NOW.getTime() + 10 * 60_000);
    const pad = (n) => String(n).padStart(2, '0');
    input.value = `${later.getFullYear()}-${pad(later.getMonth() + 1)}-${pad(later.getDate())}T${pad(later.getHours())}:${pad(later.getMinutes())}`;
    input.dispatchEvent(new Event('change'));
    q('.save').click();
    expect(save).not.toHaveBeenCalled();
    expect(q('.error').textContent).toBe('That time is in the future. Pick a time that has passed.');
  });

  it('keeps the menu open with a reason when the save fails', async () => {
    const save = vi.fn().mockRejectedValue(new Error('offline'));
    openMenu({ type: 'pee', label: 'Pee', emoji: '💧', last: null, others: [], save, now });
    q('.save').click();
    await Promise.resolve();
    await Promise.resolve();
    expect(isMenuOpen()).toBe(true);
    expect(q('.error').textContent).toBe('Not saved yet. The entry is in the log with Retry.');
    expect(q('.save').disabled).toBe(true);
  });

  it('food: "Didn\'t eat" and the amounts exclude each other', () => {
    const { save } = open({ type: 'food', label: 'Food', last: { iso: NOW.toISOString(), value: 1 } });
    expect(q('[data-pick="whole"][data-val="1"]').classList.contains('on')).toBe(true);
    pick('didnt', 1);
    expect(q('[data-pick="whole"][data-val="1"]').classList.contains('on')).toBe(false);
    expect(saveText()).toMatch(/^Save: Didn't eat at /);
    pick('quarter', 2);
    expect(q('[data-pick="didnt"]').classList.contains('on')).toBe(false);
    expect(saveText()).toMatch(/^Save: 1½ cups at /);
    q('.save').click();
    expect(save).toHaveBeenCalledWith({ iso: NOW.toISOString(), value: 1.5 });
  });

  it('walk: the quick picks and the steps change the minutes', () => {
    open({ type: 'walk', label: 'Walk' });
    expect(q('.save').disabled).toBe(true);
    pick('minutes', 20);
    pick('step', 1);
    expect(q('.minutes-value').textContent).toBe('21');
    expect(saveText()).toMatch(/^Save: 21 min, /);
  });

  it('an edit starts from the entry, and clears a note that repeated the old details', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    openMenu({
      type: 'poop', label: 'Poop', emoji: '💩', last: null, others: [], save, now,
      edit: { eventId: 'e1', iso: '2026-12-31T15:00:00.000Z', value: 3, quality: 'soft', noteRepeats: true },
    });
    expect(q('#pm-title').textContent).toBe('Edit Poop');
    expect(q('[data-val="soft"]').classList.contains('on')).toBe(true);
    expect(saveText()).toMatch(/^Save changes: Soft at /);
    pick('quality', 'firm');
    q('.save').click();
    expect(save).toHaveBeenCalledWith({ iso: '2026-12-31T15:00:00.000Z', quality: 'firm', value: 1, note: '' });
  });

  it('an edit of the time only keeps the note', () => {
    const save = vi.fn().mockResolvedValue(undefined);
    openMenu({
      type: 'poop', label: 'Poop', emoji: '💩', last: null, others: [], save, now,
      edit: { eventId: 'e1', iso: '2026-12-31T15:00:00.000Z', value: 3, quality: 'soft', noteRepeats: true },
    });
    q('.save').click();
    expect(save.mock.calls[0][0]).not.toHaveProperty('note');
  });

  it('escapes the last entry text', () => {
    open({ last: { iso: NOW.toISOString(), value: 3, quality: 'soft', created_by_name: '<img src=x>' } });
    expect(q('.last').innerHTML).not.toContain('<img');
    expect(q('.last').textContent).toContain('<img src=x>');
  });

  it('opening a second menu closes the first', async () => {
    const first = open();
    open({ type: 'pee', label: 'Pee' });
    expect(await first.done).toBeNull();
    expect(document.querySelectorAll('.pawsistant-menu-host').length).toBe(1);
  });

  it('is translated', () => {
    setLang('de');
    open();
    expect(saveText()).toBe('Oben eine Option wählen');
    expect(q('[data-val="diarrhea"]').textContent).toContain('Durchfall');
  });
});
