/**
 * Pawsistant Card — the Weight menu (weight-logic.ts, menu-sheet.ts, menu-open.ts) on both cards.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { PawsistantCard } from '../src/index.js';
import { openMenu, closeMenu, isMenuOpen } from '../src/menu-sheet.js';
import { openEditMenu } from '../src/menu-open.js';
import { stepWeight, weightChoice, weightNumber, weightPart } from '../src/weight-logic.js';
import { toLocalInputValue } from '../src/time-chooser.js';
import { setLang } from '../src/i18n/index.js';

const NOW = new Date('2026-12-31T16:38:20Z');
const OLD = '2026-12-20T14:05:33.000Z';
const flush = () => new Promise((r) => setTimeout(r, 0));
const q = (sel) => document.querySelector('.pawsistant-menu-host').shadowRoot.querySelector(sel);
const type = (sel, value) => {
  q(sel).value = value;
  q(sel).dispatchEvent(new Event('input'));
};
const setTime = (value) => {
  q('.main-time').click();
  q('.time-input').value = value;
  q('.time-input').dispatchEvent(new Event('change'));
};

afterEach(() => {
  closeMenu();
  setLang('en');
});

function open(extra = {}) {
  const save = vi.fn().mockResolvedValue(undefined);
  void openMenu({ type: 'weight', label: 'Weight', emoji: '⚖️', lang: 'en-US', last: null, others: [], save, now: () => NOW, ...extra });
  return save;
}

describe('the rules of the Weight menu', () => {
  it('accepts 1 to 999', () => {
    for (const [weight, want] of [['', null], ['x', null], ['0.9', null], ['1', 1], ['25.4', 25.4], ['999', 999], ['1000', null]]) {
      expect(weightNumber({ time: NOW, weight, unit: 'lbs' })).toBe(want);
    }
  });

  it('steps by 0.1 within the limits, with no float noise', () => {
    const c = weightChoice(NOW, 25.2, 'lbs');
    stepWeight(c, 1);
    expect(c.weight).toBe('25.3');
    stepWeight(c, -1);
    stepWeight(c, -1);
    expect(c.weight).toBe('25.1');
    c.weight = '';
    stepWeight(c, -1);
    expect(c.weight).toBe('1');
    c.weight = '999';
    stepWeight(c, 1);
    expect(c.weight).toBe('999');
  });

  it('stores pounds for a menu in kilograms, and keeps the stored value with no change', () => {
    const c = weightChoice(NOW, 25.4, 'kg', ' vet ');
    expect(c.weight).toBe('11.5');
    expect(weightPart(c)).toEqual({ value: 25.4, note: 'vet' });
    c.weight = '10';
    expect(weightPart(c).value).toBe(22);
  });
});

describe('the Weight menu', () => {
  it('starts on the last weight, and Save names the weight and its date', () => {
    const save = open({ last: { iso: '', value: 25.4 } });
    expect(q('.last').textContent).toBe('Last: 25.4 lbs');
    expect(q('.weight-input').value).toBe('25.4');
    type('.weight-input', '19');
    type('.note-input', ' at the vet ');
    setTime('2026-12-08T13:55');
    expect(q('.save-text').textContent).toMatch(/^Save: 19 lbs at Tue, Dec 8, 1:55/);
    expect(save).not.toHaveBeenCalled();
    q('.save').click();
    expect(save).toHaveBeenCalledWith({ iso: new Date('2026-12-08T13:55').toISOString(), value: 19, note: 'at the vet' });
  });

  it('keeps Save grey with no valid weight', () => {
    const save = open();
    expect(q('.save').disabled).toBe(true);
    expect(q('.save-text').textContent).toBe('Enter a weight from 1 to 999');
    type('.weight-input', '0');
    expect(q('.save').disabled).toBe(true);
    q('[data-pick="weight"][data-val="1"]').click();
    expect(q('.weight-input').value).toBe('1');
    expect(q('.save').disabled).toBe(false);
    q('.save').click();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('refuses a date in the future', () => {
    const save = open({ last: { iso: '', value: 20 } });
    setTime(toLocalInputValue(new Date(NOW.getTime() + 86_400_000)));
    q('.save').click();
    expect(save).not.toHaveBeenCalled();
    expect(q('.error').textContent).toMatch(/^That time is in the future/);
  });

  it('escapes the note of an edit', () => {
    open({ edit: { eventId: 'w1', iso: OLD, value: 20, note: 'vet "visit" <b>' } });
    expect(q('.note-input').value).toBe('vet "visit" <b>');
  });
});

describe('an edit of a weight', () => {
  const edit = (row) => {
    const hass = { states: {}, language: 'en', callService: vi.fn().mockResolvedValue(undefined) };
    void openEditMenu({ hass, dog: 'Sharky', pending: { entries: [] }, weightUnit: 'lbs' }, 'weight',
      { eventId: 'w1', iso: OLD, value: '80', note: 'vet visit', ...row }, { label: 'Weight', emoji: '⚖️' });
    return hass;
  };
  const sent = (hass) => hass.callService.mock.calls[0][2];

  it('keeps the note and the exact time when only the weight changes', async () => {
    const hass = edit();
    type('.weight-input', '81');
    q('.save').click();
    await flush();
    expect(sent(hass)).toMatchObject({ event_id: 'w1', value: 81, note: 'vet visit', timestamp: OLD });
  });

  it('sends an empty string to clear the note', async () => {
    const hass = edit();
    type('.note-input', '');
    q('.save').click();
    await flush();
    expect(sent(hass)).toMatchObject({ value: 80, note: '' });
  });
});

describe('the Weight button of the card', () => {
  function mount(config = {}) {
    const card = new PawsistantCard();
    card.setConfig({ type: 'custom:pawsistant-card', dog: 'Sharky', shown_types: ['weight'], ...config });
    card.hass = {
      language: 'en',
      callService: vi.fn().mockResolvedValue(undefined),
      states: {
        'sensor.sharky_recent_timeline': { state: 'ok', attributes: { dog: 'Sharky', dog_id: 'sharky' } },
        'sensor.sharky_weight': { state: '80', attributes: { dog: 'Sharky', friendly_name: 'Sharky Weight' } },
      },
    };
    return card;
  }
  const btn = (card) => card.shadowRoot.querySelector('.log-btn[data-type="weight"]');

  it('opens the menu with the weight of the sensor, and logs through the pending log', async () => {
    const card = mount();
    btn(card).click();
    expect(isMenuOpen()).toBe(true);
    expect(q('.weight-input').value).toBe('80');
    type('.note-input', 'fasted');
    q('.save').click();
    expect(card._pending.entries[0]).toMatchObject({ type: 'weight', value: 80, note: 'fasted' });
  });

  it('shows kilograms when the card does', () => {
    btn(mount({ weight_unit: 'kg' })).click();
    expect(q('.weight-input').value).toBe('36.3');
    expect(q('.weight-unit').textContent).toBe('kg');
  });
});
