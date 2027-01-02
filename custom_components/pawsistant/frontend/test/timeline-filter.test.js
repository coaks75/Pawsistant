/**
 * The filter chips of the event log, in the card and in the popup of the button card.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';
import { createEventLog } from '../src/standalone-timeline.js';
import { filterTypes } from '../src/timeline-filter.js';
import { buildRegistry } from '../src/registry.js';

const ROWS = [
  { type: 'pee', event_id: 'p1', time: '9:00 AM', day: 'Mon', date: '06/01', iso: '2026-06-01T13:00:00Z', note: '' },
  { type: 'medicine', event_id: 'm1', time: '8:00 AM', day: 'Mon', date: '05/01', iso: '2026-05-01T12:00:00Z', note: '' },
];

/** A Home Assistant that filters as the integration does. */
function mockHass() {
  const sendMessagePromise = vi.fn(async (msg) => {
    const events = ROWS.filter((r) => !msg.event_type || r.type === msg.event_type);
    return { events, total: events.length };
  });
  return {
    language: 'en',
    callService: vi.fn().mockResolvedValue(undefined),
    connection: { sendMessagePromise },
    states: {
      'sensor.t': {
        state: '1',
        attributes: {
          dog: 'Biscuit', dog_id: 'b1', friendly_name: 'Biscuit Recent Timeline', shown_types: ['medicine', 'sick'],
          last_event_ts: { pee: 'x', medicine: 'x', gone: 'x' },
        },
      },
    },
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const ids = (root) => [...root.querySelectorAll('.event-row')].map((r) => r.dataset.id);
const chip = (root, type) => root.querySelector(`.filter-chip[data-filter="${type}"]`);

async function mountCard(hass = mockHass()) {
  const card = new PawsistantCard();
  card.setConfig({ type: 'custom:pawsistant-card', dog: 'Biscuit' });
  document.body.appendChild(card);
  card.hass = hass;
  await flush();
  return card;
}

vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
afterEach(() => { document.body.innerHTML = ''; });

describe('filterTypes', () => {
  it('has the buttons first, then the other types with an event, and no deleted type', () => {
    const hass = mockHass();
    expect(filterTypes(hass, 'Biscuit', ['medicine', 'sick'], buildRegistry(hass).registry)).toEqual(['medicine', 'sick', 'pee']);
  });
});

describe('the filter of the card', () => {
  it('asks Home Assistant for 1 type, and All shows all again', async () => {
    const hass = mockHass();
    const card = await mountCard(hass);
    const root = card.shadowRoot;
    expect(ids(root)).toEqual(['p1', 'm1']);
    expect(chip(root, '').getAttribute('aria-pressed')).toBe('true');

    chip(root, 'medicine').click();
    await flush();
    expect(hass.connection.sendMessagePromise).toHaveBeenLastCalledWith(expect.objectContaining({ event_type: 'medicine', offset: 0 }));
    expect(ids(root)).toEqual(['m1']);
    expect(chip(root, 'medicine').getAttribute('aria-pressed')).toBe('true');
    expect(chip(root, '').getAttribute('aria-pressed')).toBe('false');

    chip(root, '').click();
    await flush();
    expect(hass.connection.sendMessagePromise.mock.lastCall[0]).not.toHaveProperty('event_type');
    expect(ids(root)).toEqual(['p1', 'm1']);
  });

  it('a second tap on the active type goes back to all', async () => {
    const card = await mountCard();
    chip(card.shadowRoot, 'pee').click();
    await flush();
    chip(card.shadowRoot, 'pee').click();
    await flush();
    expect(ids(card.shadowRoot)).toEqual(['p1', 'm1']);
  });

  it('says so when the type has no entry', async () => {
    const card = await mountCard();
    chip(card.shadowRoot, 'sick').click();
    await flush();
    expect(card.shadowRoot.querySelector('.empty').textContent).toBe('No entries of this type yet');
  });

  it('drops the late answer of an older filter', async () => {
    const hass = mockHass();
    const card = await mountCard(hass);
    let answerOld;
    hass.connection.sendMessagePromise.mockImplementationOnce(() => new Promise((r) => { answerOld = r; }));
    chip(card.shadowRoot, 'pee').click();
    chip(card.shadowRoot, 'medicine').click();
    await flush();
    answerOld({ events: [ROWS[0]], total: 1 });
    await flush();
    expect(ids(card.shadowRoot)).toEqual(['m1']);
    expect(card._timelineLoading).toBe(false);
  });

  it('keeps the filter and an open form on an update of Home Assistant', async () => {
    const card = await mountCard();
    chip(card.shadowRoot, 'medicine').click();
    await flush();
    card.hass = { ...mockHass(), language: 'en-GB' };
    expect(chip(card.shadowRoot, 'medicine').getAttribute('aria-pressed')).toBe('true');
    expect(ids(card.shadowRoot)).toEqual(['m1']);
  });

  it('keeps the rows of the other types for the same-minute check', async () => {
    const card = await mountCard();
    chip(card.shadowRoot, 'medicine').click();
    await flush();
    expect(card._menuCard().rows.map((r) => r.event_id)).toEqual(['p1', 'm1']);
  });

  it('starts with all types when the card shows again', async () => {
    const card = await mountCard();
    chip(card.shadowRoot, 'medicine').click();
    await flush();
    card.remove();
    await flush();
    document.body.appendChild(card);
    expect(card._filter).toBeNull();
    expect(ids(card.shadowRoot)).toEqual(['p1', 'm1']);
  });

  it('shows a pending entry only under its own type', async () => {
    const hass = mockHass();
    hass.callService.mockReturnValue(new Promise(() => {}));
    const card = await mountCard(hass);
    chip(card.shadowRoot, 'medicine').click();
    await flush();
    card._pending.add({ dog: 'Biscuit', type: 'pee', iso: '2026-06-01T14:00:00Z' }, {});
    expect(card.shadowRoot.querySelectorAll('.event-row.pending')).toHaveLength(0);
    chip(card.shadowRoot, 'pee').click();
    await flush();
    expect(card.shadowRoot.querySelectorAll('.event-row.pending')).toHaveLength(1);
    card._pending.dispose();
  });
});

describe('the filter of the popup log', () => {
  it('filters with the same chips', async () => {
    const hass = mockHass();
    const container = document.createElement('div');
    const filterSlot = document.createElement('div');
    document.body.append(filterSlot, container);
    const log = createEventLog({
      container, formSlot: document.createElement('div'), filterSlot, hass, dogId: 'b1', dog: 'Biscuit',
      registry: buildRegistry(hass).registry, weightUnit: 'lbs', shownTypes: ['pee'],
    });
    await flush();
    expect(ids(container)).toEqual(['p1', 'm1']);
    chip(filterSlot, 'medicine').click();
    await flush();
    expect(ids(container)).toEqual(['m1']);
    log.cleanup();
  });
});
