/**
 * Pawsistant Card — the Sleep menu (sleep-logic.ts, and Sleep in menu-sheet.ts and
 * menu-open.ts).
 *
 * The times are made in the local time zone, so nap or night does not depend on where
 * the tests run.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  sleepKindFor, checkSleep, sleepEntry, sleepWhat, sleepStatusText, sleepInfoOf,
  initialSleepChoice, editSleepChoice, pickSleepAction, isSleepReady,
} from '../src/sleep-logic.js';
import { openMenu, closeMenu, SAVED_MS } from '../src/menu-sheet.js';
import { openLogMenu, openEditMenu } from '../src/menu-open.js';
import { setLang } from '../src/i18n/index.js';

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const NOW = at(31, 12);
const now = () => NOW;
const HOURS = [20, 5];
const o = { lang: 'en-US' };
const asleepSince = (since, extra = {}) => ({ asleep: true, since, awakeSince: null, hours: HOURS, ...extra });
const AWAKE = { asleep: false, since: null, awakeSince: at(31, 10), hours: HOURS };

beforeEach(() => setLang('en'));
afterEach(() => {
  closeMenu();
  vi.useRealTimers();
});

/* ── Rules ─────────────────────────────────────────────────────────────── */

describe('nap or night', () => {
  it('uses the night hours, from 8 PM up to 5 AM by default', () => {
    expect(sleepKindFor(at(31, 19, 59), HOURS)).toBe('nap');
    expect(sleepKindFor(at(31, 20), HOURS)).toBe('night');
    expect(sleepKindFor(at(31, 0, 30), HOURS)).toBe('night');
    expect(sleepKindFor(at(31, 4, 59), HOURS)).toBe('night');
    expect(sleepKindFor(at(31, 5), HOURS)).toBe('nap');
    expect(sleepKindFor(at(31, 13), [0, 6])).toBe('nap');
    expect(sleepKindFor(at(31, 3), [0, 6])).toBe('night');
    expect(sleepKindFor(at(31, 22), [20, 20])).toBe('nap');
  });
});

describe('the choice', () => {
  it('opens at the current time with nothing picked', () => {
    const c = initialSleepChoice(NOW);
    expect(c).toEqual({ time: NOW, action: null, start: null });
    expect(isSleepReady(c)).toBe(false);
  });

  it('Log past sleep suggests a start 1 hour before the end', () => {
    const c = initialSleepChoice(NOW);
    pickSleepAction(c, 'past');
    expect(c.start).toEqual(at(31, 11));
    expect(isSleepReady(c)).toBe(true);
    // A start that is set already stays.
    c.start = at(31, 9);
    pickSleepAction(c, 'asleep');
    pickSleepAction(c, 'past');
    expect(c.start).toEqual(at(31, 9));
  });

  it('an edit opens on the start and the end of the saved sleep', () => {
    const c = editSleepChoice({ iso: at(30, 21, 15).toISOString(), value: 525 });
    expect(c.start).toEqual(at(30, 21, 15));
    expect(c.time).toEqual(at(31, 6));
    expect(c.action).toBe('past');
  });
});

describe('the checks', () => {
  const choice = (action, time, start = null) => ({ time, action, start });

  it('the full first day gives a night of 8h 45m and a nap of 2h 30m', () => {
    const night = sleepEntry(choice('past', at(31, 6), at(30, 21, 15)), AWAKE);
    expect(night).toMatchObject({ value: 525, sleepKind: 'night', action: 'past' });
    expect(night.iso).toBe(at(30, 21, 15).toISOString());
    const nap = sleepEntry(choice('past', at(31, 10), at(31, 7, 30)), AWAKE);
    expect(nap).toMatchObject({ value: 150, sleepKind: 'nap' });
  });

  it('Woke up needs a sleep in progress, and a time after its start', () => {
    expect(checkSleep(choice('woke', at(31, 11)), AWAKE, [], NOW)).toBe('not_asleep');
    expect(checkSleep(choice('woke', at(31, 11)), null, [], NOW)).toBe('not_asleep');
    const info = asleepSince(at(31, 7, 30));
    expect(checkSleep(choice('woke', at(31, 7)), info, [], NOW)).toBe('before_start');
    expect(checkSleep(choice('woke', at(31, 7, 30)), info, [], NOW)).toBe('before_start');
    expect(checkSleep(choice('woke', at(31, 10)), info, [], NOW)).toBe(null);
    expect(checkSleep(choice('woke', at(31, 11)), asleepSince(at(30, 10)), [], NOW)).toBe('too_long');
  });

  it('refuses a time in the future (1 minute of clock drift is allowed)', () => {
    expect(checkSleep(choice('asleep', new Date(NOW.getTime() + 61_000)), AWAKE, [], NOW)).toBe('future');
    expect(checkSleep(choice('asleep', new Date(NOW.getTime() + 30_000)), AWAKE, [], NOW)).toBe(null);
  });

  it('Undo needs a sleep in progress', () => {
    expect(checkSleep(choice('undo', NOW), AWAKE, [], NOW)).toBe('not_asleep');
    expect(checkSleep(choice('undo', NOW), asleepSince(at(31, 11)), [], NOW)).toBe(null);
  });

  it('a past sleep ends after it starts, does not reach the sleep in progress, and is not a second entry', () => {
    expect(checkSleep(choice('past', at(31, 9), at(31, 10)), AWAKE, [], NOW)).toBe('end_before_start');
    expect(checkSleep(choice('past', at(31, 11), at(31, 9)), asleepSince(at(31, 10)), [], NOW)).toBe('overlap');
    expect(checkSleep(choice('past', at(31, 9, 30), at(31, 9)), asleepSince(at(31, 10)), [], NOW)).toBe(null);
    const others = [at(31, 9).toISOString()];
    expect(checkSleep(choice('past', at(31, 9, 30), at(31, 9)), AWAKE, others, NOW)).toBe('duplicate');
  });

  it('Fell asleep while asleep is allowed: it replaces the start', () => {
    expect(checkSleep(choice('asleep', at(31, 11)), asleepSince(at(31, 10)), [], NOW)).toBe(null);
  });
});

describe('the texts', () => {
  it('names what Save saves', () => {
    expect(sleepWhat({ time: at(31, 11, 5), action: 'asleep' }, AWAKE, o)).toBe('Fell asleep at Thu 11:05 AM');
    expect(sleepWhat({ time: at(31, 11, 5), action: 'asleep' }, asleepSince(at(31, 10)), o))
      .toBe('Fell asleep at Thu 11:05 AM, not 10:00 AM');
    expect(sleepWhat({ time: at(31, 6), action: 'woke' }, asleepSince(at(30, 21, 15)), o))
      .toBe('Woke up at Thu 6:00 AM (Night sleep, 8h 45m)');
    expect(sleepWhat({ time: NOW, action: 'undo' }, asleepSince(at(31, 10)), o)).toBe('Clear the sleep from 10:00 AM');
    expect(sleepWhat({ time: at(31, 10), start: at(31, 7, 30), action: 'past' }, AWAKE, o))
      .toBe('Nap 2h 30m, Thu 7:30 AM to 10:00 AM');
  });

  it('the status line', () => {
    expect(sleepStatusText(asleepSince(at(31, 10), { startedByName: 'Alex' }), NOW, o))
      .toBe('Asleep since Thu 10:00 AM (2h 0m), Alex');
    expect(sleepStatusText(AWAKE, NOW, o)).toBe('Awake since Thu 10:00 AM');
    expect(sleepStatusText(null, NOW, o)).toBe('');
  });
});

describe('reading Home Assistant', () => {
  it('finds the Sleep State sensor by its attributes', () => {
    const hass = { states: {
      'sensor.other': { state: 'asleep', attributes: { pawsistant_sensor: 'sleep_state', dog: 'Rex', sleeping_since: at(31, 1).toISOString() } },
      'sensor.x': { state: 'asleep', attributes: {
        pawsistant_sensor: 'sleep_state', dog: 'Biscuit', sleeping_since: at(31, 10).toISOString(),
        started_by_name: 'Alex', awake_since: null, night_start: 22, night_end: 6,
      } },
    } };
    expect(sleepInfoOf(hass, 'biscuit')).toEqual({
      asleep: true, since: at(31, 10), startedByName: 'Alex', awakeSince: null, hours: [22, 6],
    });
    expect(sleepInfoOf(hass, 'Nobody')).toBe(null);
    expect(sleepInfoOf({ states: {} }, 'Biscuit')).toBe(null);
  });
});

/* ── The sheet ─────────────────────────────────────────────────────────── */

const q = (sel) => document.querySelector('.pawsistant-menu-host').shadowRoot.querySelector(sel);
const saveText = () => q('.save-text').textContent;
const pick = (val) => q(`[data-pick="sleep"][data-val="${val}"]`).click();
const flush = () => new Promise((r) => setTimeout(r, 0));

function open(sleep, extra = {}) {
  const save = vi.fn().mockResolvedValue(undefined);
  const done = openMenu({
    type: 'sleep', label: 'Sleep', emoji: '😴', lang: 'en-US', last: null, others: [],
    save, now, sleep, dogName: 'Biscuit', ...extra,
  });
  return { save, done };
}

describe('the Sleep menu', () => {
  it('shows both Fell asleep and Woke up, with nothing picked and Save grey', () => {
    open(AWAKE);
    expect(q('[data-val="asleep"]').getAttribute('aria-pressed')).toBe('false');
    expect(q('[data-val="woke"]').getAttribute('aria-pressed')).toBe('false');
    expect(q('[data-val="undo"]')).toBe(null);
    expect(q('[data-val="past"]')).not.toBe(null);
    expect(q('.save').disabled).toBe(true);
    expect(q('.sleep-status').textContent).toBe('Awake since Thu 10:00 AM');
  });

  it('Woke up while awake shows the reason at once and keeps Save grey', () => {
    open(AWAKE);
    pick('woke');
    expect(q('.error').hidden).toBe(false);
    expect(q('.error').textContent).toBe('Biscuit is not marked asleep. Use Fell asleep, or Log past sleep.');
    expect(q('.save').disabled).toBe(true);
    expect(saveText()).toBe('Save: Woke up at Thu 12:00 PM');
    pick('asleep');
    expect(q('.error').hidden).toBe(true);
    expect(q('.save').disabled).toBe(false);
  });

  it('Fell asleep saves the time', async () => {
    const { save, done } = open(AWAKE);
    pick('asleep');
    expect(q('.time-label').textContent).toBe('Fell asleep');
    expect(saveText()).toBe('Save: Fell asleep at Thu 12:00 PM');
    vi.useFakeTimers();
    q('.save').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledWith({ iso: NOW.toISOString(), action: 'asleep' });
    expect(saveText()).toBe('Saved ✓ Fell asleep at Thu 12:00 PM');
    await vi.advanceTimersByTimeAsync(SAVED_MS);
    expect(await done).toMatchObject({ action: 'asleep' });
  });

  it('while asleep, it shows Undo and the status with the person', () => {
    const { save } = open(asleepSince(at(31, 10), { startedByName: 'Alex' }));
    expect(q('.sleep-status').textContent).toBe('Asleep since Thu 10:00 AM (2h 0m), Alex');
    pick('undo');
    // Undo needs no time.
    expect(q('.main-time').hidden).toBe(true);
    expect(saveText()).toBe('Save: Clear the sleep from 10:00 AM');
    q('.save').click();
    expect(save).toHaveBeenCalledWith({ iso: NOW.toISOString(), action: 'undo' });
  });

  it('Woke up shows the kind and the length', () => {
    open(asleepSince(at(31, 9, 30)));
    pick('woke');
    expect(q('.time-label').textContent).toBe('Woke up');
    expect(saveText()).toBe('Save: Woke up at Thu 12:00 PM (Nap, 2h 30m)');
  });

  it('Log past sleep shows 2 time pills and saves the start and the minutes', () => {
    const { save } = open(AWAKE);
    expect(q('.start-time').hidden).toBe(true);
    pick('past');
    expect(q('.start-time').hidden).toBe(false);
    expect(q('.start-label').textContent).toBe('Fell asleep');
    expect(q('.time-label').textContent).toBe('Woke up');
    expect(saveText()).toBe('Save: Nap 1h 0m, Thu 11:00 AM to 12:00 PM');
    // Change the start to 7:30 AM.
    q('.start-time').click();
    const input = q('.start-input');
    expect(input.hidden).toBe(false);
    input.value = '2026-12-31T07:30';
    input.dispatchEvent(new Event('change'));
    expect(saveText()).toBe('Save: Nap 4h 30m, Thu 7:30 AM to 12:00 PM');
    q('.save').click();
    expect(save).toHaveBeenCalledWith({
      iso: at(31, 7, 30).toISOString(), value: 270, sleepKind: 'nap', action: 'past',
    });
  });

  it('a past sleep that starts after it ends shows the reason', () => {
    open(AWAKE);
    pick('past');
    q('.start-time').click();
    q('.start-input').value = '2026-12-31T12:30';
    q('.start-input').dispatchEvent(new Event('change'));
    expect(q('.error').textContent).toBe('The wake-up time must be after the time of falling asleep.');
    expect(q('.save').disabled).toBe(true);
  });

  it('a failed sleep action shows the reason from Home Assistant and stays open', async () => {
    const { save } = open(AWAKE);
    save.mockRejectedValueOnce(new Error('The pet is not marked asleep.'));
    pick('asleep');
    q('.save').click();
    await flush();
    expect(q('.error').textContent).toBe('Not saved. The pet is not marked asleep.');
    // It can be tried again.
    expect(q('.save').disabled).toBe(true);
    pick('asleep');
    expect(q('.save').disabled).toBe(false);
  });

  it('the edit menu has the 2 times of the sleep and no actions', () => {
    const { save } = open(AWAKE, {
      edit: { eventId: 'e1', iso: at(30, 21, 15).toISOString(), value: 525 },
    });
    expect(q('#pm-title').textContent).toBe('Edit Sleep');
    expect(q('[data-pick="sleep"]')).toBe(null);
    expect(q('.start-time').hidden).toBe(false);
    expect(saveText()).toBe('Save changes: Night sleep 8h 45m, Wed 9:15 PM to 6:00 AM');
    q('.save').click();
    expect(save).toHaveBeenCalledWith({
      iso: at(30, 21, 15).toISOString(), value: 525, sleepKind: 'night', action: 'past',
    });
  });
});

/* ── Saving from a card ────────────────────────────────────────────────── */

function fakeCard(state = 'awake', attrs = {}) {
  const callService = vi.fn().mockResolvedValue({});
  const add = vi.fn();
  return {
    card: {
      hass: {
        language: 'en-US',
        callService,
        states: {
          'sensor.biscuit_sleep_state': { state, attributes: {
            pawsistant_sensor: 'sleep_state', dog: 'Biscuit', night_start: 20, night_end: 5, ...attrs,
          } },
        },
      },
      dog: 'Biscuit',
      pending: { entries: [], add },
    },
    callService,
    add,
  };
}

describe('the Sleep menu of a card', () => {
  it('Fell asleep calls start_sleep, and the button flashes', async () => {
    const { card, callService } = fakeCard();
    const onSaved = vi.fn();
    void openLogMenu(card, 'sleep', { label: 'Sleep', emoji: '😴' }, { onSaved });
    pick('asleep');
    q('.save').click();
    await flush();
    expect(callService).toHaveBeenCalledWith('pawsistant', 'start_sleep', expect.objectContaining({ dog: 'Biscuit' }));
    expect(onSaved).toHaveBeenCalledWith(null, expect.objectContaining({ action: 'asleep' }));
  });

  it('Woke up calls end_sleep, and Undo calls cancel_sleep', async () => {
    const since = new Date(Date.now() - 3_600_000).toISOString();
    let { card, callService } = fakeCard('asleep', { sleeping_since: since });
    void openLogMenu(card, 'sleep', { label: 'Sleep', emoji: '😴' });
    pick('woke');
    q('.save').click();
    await flush();
    expect(callService).toHaveBeenCalledWith('pawsistant', 'end_sleep', expect.objectContaining({ dog: 'Biscuit' }));
    closeMenu();

    ({ card, callService } = fakeCard('asleep', { sleeping_since: since }));
    void openLogMenu(card, 'sleep', { label: 'Sleep', emoji: '😴' });
    pick('undo');
    q('.save').click();
    await flush();
    expect(callService).toHaveBeenCalledWith('pawsistant', 'cancel_sleep', { dog: 'Biscuit' });
  });

  it('a past sleep goes through the pending log', () => {
    const { card, add, callService } = fakeCard();
    void openLogMenu(card, 'sleep', { label: 'Sleep', emoji: '😴' });
    pick('past');
    q('.save').click();
    expect(callService).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ dog: 'Biscuit', type: 'sleep', value: 60 }),
      expect.any(Object),
    );
  });

  it('an edit sends the start, the minutes and the kind', async () => {
    const { card, callService } = fakeCard();
    void openEditMenu(card, 'sleep',
      { eventId: 'e1', iso: at(30, 21, 15).toISOString(), value: '525' },
      { label: 'Sleep', emoji: '😴' });
    q('.save').click();
    await flush();
    expect(callService).toHaveBeenCalledWith('pawsistant', 'update_event', {
      event_id: 'e1', timestamp: at(30, 21, 15).toISOString(), value: 525, sleep_kind: 'night',
    });
  });
});
