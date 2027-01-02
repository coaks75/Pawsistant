/**
 * The summary at the top of the card: the rows, their texts, and when it draws again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';
import { summaryHTML, summaryRows } from '../src/summary.js';
import { setLang } from '../src/i18n/index.js';

const NOW = new Date('2026-06-01T18:00:00Z');
const ago = (minutes) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

function last(type, iso, extra = {}) {
  return { state: iso, attributes: { dog: 'Biscuit', event_type: type, device_class: 'timestamp', ...extra } };
}
function total(kind, state, extra) {
  return { state: String(state), attributes: { dog: 'Biscuit', pawsistant_sensor: kind, ...extra } };
}
function fullHass(over = {}) {
  return {
    language: 'en',
    callService: vi.fn().mockResolvedValue(undefined),
    states: {
      'sensor.t': { state: '1', attributes: { dog: 'Biscuit', dog_id: 'b1', friendly_name: 'Biscuit Recent Timeline' } },
      'sensor.a': { state: 'awake', attributes: { dog: 'Biscuit', pawsistant_sensor: 'sleep_state', awake_since: ago(263) } },
      'sensor.b': last('pee', ago(107)),
      'sensor.c': last('poop', ago(103), { quality: 'soft' }),
      'sensor.d': last('food', ago(60)),
      'sensor.e': last('walk', ago(60)),
      'sensor.f': last('sleep', ago(600)),
      'sensor.g': total('daily_food_amount', 1.5, { meals: 2 }),
      'sensor.h': total('daily_walk_minutes', 51, { walks: 2 }),
      'sensor.i': total('daily_sleep_hours', 11.2, { naps: 1 }),
      'sensor.j': {
        state: '2026-06-04',
        attributes: {
          dog: 'Biscuit', pawsistant_sensor: 'medicines',
          medicines: [
            { id: 'm2', name: 'Later', repeat: 'monthly', next_due: '2026-06-20', days_left: 19, last_dose: 'x' },
            { id: 'm1', name: 'Heartworm', repeat: 'monthly', next_due: '2026-06-04', days_left: 3, last_dose: 'x' },
          ],
        },
      },
      ...over,
    },
  };
}
const texts = (hass, dog = 'Biscuit') => Object.fromEntries(summaryRows(hass, dog, NOW).map((r) => [r.key, r.text]));

beforeEach(() => setLang('en'));
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('summaryRows', () => {
  it('gives every row in order', () => {
    const rows = summaryRows(fullHass(), 'biscuit', NOW);
    expect(rows.map((r) => `${r.label}: ${r.text}`)).toEqual([
      'Right now: awake for 4h 23m',
      'Last pee: 1h 47m ago',
      'Last poop: 1h 43m ago (soft)',
      'Food today: 1½ cups, 2 meals',
      'Walks today: 51 min, 2 walks',
      'Sleep today: 11.2 h, 1 nap',
      'Next medicine: Heartworm: Due Thu, Jun 4',
    ]);
  });

  it('shows a sleep in progress', () => {
    const hass = fullHass({ 'sensor.a': { state: 'asleep', attributes: { dog: 'Biscuit', pawsistant_sensor: 'sleep_state', sleeping_since: ago(12) } } });
    expect(texts(hass).now).toBe('asleep for 12m');
  });

  it('shows no row for a type with no data', () => {
    expect(summaryRows(fullHass(), 'Sharky', NOW)).toEqual([]);
    const hass = fullHass();
    delete hass.states['sensor.e'];
    expect(texts(hass)).not.toHaveProperty('walk');
  });

  it('leaves out a total that is unavailable', () => {
    expect(texts(fullHass({ 'sensor.g': total('daily_food_amount', 'unavailable', {}) }))).not.toHaveProperty('food');
  });

  it('shows days after 24 hours, and zero for a time in the future', () => {
    expect(texts(fullHass({ 'sensor.b': last('pee', ago(49 * 60 + 5)) })).pee).toBe('2d 1h ago');
    expect(texts(fullHass({ 'sensor.b': last('pee', ago(-1)) })).pee).toBe('0m ago');
  });

  it('writes the food amounts', () => {
    const food = (n, meals) => texts(fullHass({ 'sensor.g': total('daily_food_amount', n, { meals }) })).food;
    expect(food(0, 0)).toBe('0 cups, 0 meals');
    expect(food(0.75, 1)).toBe('¾ cup, 1 meal');
    expect(food(1, 1)).toBe('1 cup, 1 meal');
    expect(food(1.1, 2)).toBe('1.1 cups, 2 meals');
  });

  it('marks a medicine that is due or overdue', () => {
    const med = (days_left, next_due) => summaryRows(fullHass({
      'sensor.j': { state: next_due, attributes: { dog: 'Biscuit', pawsistant_sensor: 'medicines', medicines: [{ id: 'm', name: 'H', repeat: 'daily', next_due, days_left, last_dose: 'x' }] } },
    }), 'Biscuit', NOW).at(-1);
    expect(med(1, '2026-06-02').due).toBe(false);
    expect(med(0, '2026-06-01')).toMatchObject({ due: true, text: 'H: Due today' });
    expect(med(-2, '2026-05-30').due).toBe(true);
  });

  it('follows the language', () => {
    setLang('de');
    expect(texts(fullHass()).sleep).toBe('11,2 Std, 1 Nickerchen');
    expect(texts(fullHass()).poop).toContain('(Weich)');
  });

  it('escapes a medicine name', () => {
    expect(summaryHTML([{ key: 'medicine', label: 'x', text: '<img src=x>' }])).not.toContain('<img');
  });
});

describe('the summary in the card', () => {
  function mount(config = {}) {
    vi.useFakeTimers({ now: NOW });
    const card = new PawsistantCard();
    card.setConfig({ type: 'custom:pawsistant-card', dog: 'Biscuit', ...config });
    document.body.appendChild(card);
    card.hass = fullHass();
    return card;
  }
  const pee = (card) => card.shadowRoot.querySelector('.sum-row[data-key="pee"] dd')?.textContent;

  it('counts up with no update of Home Assistant, and stops when the card leaves', () => {
    const card = mount();
    expect(pee(card)).toBe('1h 47m ago');
    vi.advanceTimersByTime(60_000);
    expect(pee(card)).toBe('1h 48m ago');
    card.remove();
    expect(card._summaryTimer).toBeNull();
  });

  it('updates while a form is open, and the form stays', () => {
    const card = mount();
    card._activeForm = 'backdate';
    card.shadowRoot.getElementById('inline-form').textContent = 'typed';
    card.hass = fullHass({ 'sensor.b': last('pee', NOW.toISOString()) });
    expect(pee(card)).toBe('0m ago');
    expect(card.shadowRoot.getElementById('inline-form').textContent).toBe('typed');
  });

  it('show_summary: false hides it', () => {
    const card = mount({ show_summary: false });
    expect(card.shadowRoot.getElementById('summary')).toBeNull();
  });
});
