/**
 * Main card and its editor: every destructive action asks first, in the shared dialog.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';

function mockHass() {
  return {
    states: {
      'sensor.sharky_recent_timeline': {
        state: 'ok',
        attributes: { dog: 'Sharky', dog_id: 'sharky', friendly_name: 'Sharky Recent Timeline' },
      },
    },
    callService: vi.fn().mockResolvedValue(undefined),
    language: 'en',
    user: { is_admin: true },
  };
}

function makeCard(events = []) {
  const card = new PawsistantCard();
  card.setConfig({ type: 'custom:pawsistant-card', dog: 'Sharky' });
  card._timelineEvents = events;
  card._timelineFetched = true;
  card._fetchTimeline = vi.fn();
  card.hass = mockHass();
  return card;
}

/** The event types panel, which the editor of the card shows. */
function makePanel() {
  const panel = document.createElement('pawsistant-event-types');
  panel.setConfig({ type: 'custom:pawsistant-card', dog: 'Sharky' });
  return panel;
}

const scrim = () => document.querySelector('.pw-confirm-scrim');
const btn = (i) => document.querySelectorAll('.pw-confirm-scrim button')[i];

afterEach(() => {
  document.body.innerHTML = '';
});

describe('delete a log entry', () => {
  const ev = { type: 'pee', event_id: 'e1', time: '14:32', day: 'Today', date: 'Jun 12', iso: '2026-06-12T14:32:00.000Z', note: 'at the park' };

  it('asks first and does not delete on the first tap', () => {
    const card = makeCard([ev]);
    card._render();
    card.shadowRoot.querySelector('.delete-btn').click();
    expect(scrim()).not.toBeNull();
    expect(btn(1).textContent).toBe('Delete entry');
    expect(card._hass.callService).not.toHaveBeenCalledWith('pawsistant', 'delete_event', expect.anything());
  });

  it('deletes after the confirm button, and not after Cancel', async () => {
    const card = makeCard([ev]);
    card._render();
    card.shadowRoot.querySelector('.delete-btn').click();
    btn(0).click();
    expect(card._hass.callService).not.toHaveBeenCalledWith('pawsistant', 'delete_event', expect.anything());
    card.shadowRoot.querySelector('.delete-btn').click();
    btn(1).click();
    await Promise.resolve();
    expect(card._hass.callService).toHaveBeenCalledWith('pawsistant', 'delete_event', { event_id: 'e1' });
  });
});

describe('delete an event type', () => {
  function open() {
    const panel = makePanel();
    panel.hass = mockHass();
    return panel;
  }

  it('asks first, names the type and says that entries stay', () => {
    const panel = open();
    panel.shadowRoot.querySelector('.et-btn.delete').click();
    expect(scrim().querySelector('.pw-confirm-title').textContent).toMatch(/^Delete event type '.+'\?$/);
    expect(scrim().querySelector('.pw-confirm-body').textContent).toContain('Entries already logged stay in the log.');
    expect(btn(1).textContent).toBe('Delete event type');
    expect(panel._hass.callService).not.toHaveBeenCalledWith('pawsistant', 'delete_event_type', expect.anything());
  });

  it('deletes only after the confirm button', async () => {
    const panel = open();
    const row = panel.shadowRoot.querySelector('.et-btn.delete');
    const key = row.dataset.etKey;
    row.click();
    btn(1).click();
    await Promise.resolve();
    expect(panel._hass.callService).toHaveBeenCalledWith('pawsistant', 'delete_event_type', { event_type: key });
  });

  it('does not call the native confirm', () => {
    const native = vi.fn(() => true);
    vi.stubGlobal('confirm', native);
    const panel = open();
    panel.shadowRoot.querySelector('.et-btn.delete').click();
    vi.unstubAllGlobals();
    expect(native).not.toHaveBeenCalled();
  });
});

describe('stop using a supply', () => {
  it('asks before a save that clears the supply name', () => {
    const panel = makePanel();
    panel.hass = mockHass();
    panel._registryCache = { registry: { poop: { emoji: '💩', icon: 'mdi:paw', label: 'Poop', color: '#888', supply: { name: 'Poop bag rolls', amount: 1 } } }, metrics: {} };
    panel._openEventTypeForm('poop');
    const root = panel.shadowRoot;
    const nameInput = root.querySelector('#et-supply-name');
    expect(nameInput).not.toBeNull();
    nameInput.value = '';
    root.querySelector('#et-icon-input').value = 'mdi:paw';
    panel._saveEventTypeForm();
    expect(scrim().querySelector('.pw-confirm-title').textContent).toBe("Stop using the supply 'Poop bag rolls'?");
    expect(panel._hass.callService).not.toHaveBeenCalledWith('pawsistant', 'update_event_type', expect.anything());
  });
});
