/** A redraw during a press waits for the release, so the tap is not lost. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';
import { PawsistantButtonCard } from '../src/button-card.js';
import { PRESS_MAX_MS } from '../src/press-guard.js';

const hass = (count) => ({
  language: 'en',
  callService: vi.fn().mockResolvedValue(undefined),
  states: { 'sensor.t': { state: '1', attributes: {
    dog: 'Biscuit', dog_id: 'b1', friendly_name: 'Biscuit Recent Timeline',
    shown_types: ['sick'], daily_counts: { sick: count },
  } } },
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe.each([
  ['the card', PawsistantCard, { dog: 'Biscuit' }, '.log-btn'],
  ['the button card', PawsistantButtonCard, { dog: 'Biscuit', buttons: [{ event_type: 'sick' }] }, '.log-btn'],
])('%s', (_name, Card, config, selector) => {
  function mount() {
    const card = new Card();
    document.body.appendChild(card);
    card.setConfig({ type: 'x', ...config });
    card.hass = hass(1);
    const btn = card.shadowRoot.querySelector(selector);
    expect(btn).not.toBeNull();
    return { card, btn };
  }
  const press = (btn) => btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
  const release = () => window.dispatchEvent(new MouseEvent('pointerup'));

  it('keeps the pressed button until the release, then draws the new data', () => {
    const { card, btn } = mount();
    press(btn);
    card.hass = hass(2);
    expect(btn.isConnected).toBe(true);
    release();
    expect(btn.isConnected).toBe(true); // The click comes now.
    vi.advanceTimersByTime(1);
    expect(btn.isConnected).toBe(false);
    expect(card.shadowRoot.querySelector(selector).textContent).toContain('2');
  });

  it('draws again when the release never comes', () => {
    const { card, btn } = mount();
    press(btn);
    card.hass = hass(2);
    vi.advanceTimersByTime(PRESS_MAX_MS);
    expect(btn.isConnected).toBe(false);
  });

  it('draws at once with no press', () => {
    const { card, btn } = mount();
    card.hass = hass(2);
    expect(btn.isConnected).toBe(false);
  });
});
