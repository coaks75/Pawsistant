/**
 * The event types panel is in the editor of the card, and not in the card.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';

function mockHass(shown = ['poop', 'pee']) {
  return {
    language: 'en',
    user: { is_admin: true },
    callService: vi.fn().mockResolvedValue(undefined),
    states: {
      'sensor.t': { state: '1', attributes: { dog: 'Biscuit', dog_id: 'b1', friendly_name: 'Biscuit Recent Timeline', shown_types: shown } },
      'sensor.u': { state: '1', attributes: { dog: 'Sharky', dog_id: 's1', friendly_name: 'Sharky Recent Timeline' } },
    },
  };
}
const CONFIG = { type: 'custom:pawsistant-card', dog: 'Biscuit' };

function mountEditor(config = CONFIG, hass = mockHass()) {
  const editor = PawsistantCard.getConfigElement();
  document.body.appendChild(editor);
  editor.setConfig(config);
  editor.hass = hass;
  return editor;
}
const panelOf = (editor) => editor.shadowRoot.querySelector('pawsistant-event-types');
const visible = (panel) => [...panel.shadowRoot.querySelectorAll('.et-visible-cb:checked')].map((c) => c.dataset.etKey);

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the card', () => {
  it('has no control that opens the event types', () => {
    const card = new PawsistantCard();
    card.setConfig(CONFIG);
    card.hass = mockHass();
    expect(card.shadowRoot.querySelector('#et-gear-btn')).toBeNull();
    expect(card.shadowRoot.innerHTML).not.toContain('⚙️');
    expect(card.shadowRoot.querySelector('.event-type-row')).toBeNull();
  });
});

describe('the editor', () => {
  it('shows the panel of the pet', () => {
    const panel = panelOf(mountEditor());
    expect(visible(panel)).toEqual(['poop', 'pee']);
  });

  it('has no panel for a pet that does not exist', () => {
    const editor = mountEditor({ ...CONFIG, dog: 'Nobody' });
    expect(editor.shadowRoot.querySelector('#ed-types').hidden).toBe(true);
    expect(panelOf(editor)).toBeNull();
  });

  it('follows the pet of the config', () => {
    const editor = mountEditor();
    editor.setConfig({ ...CONFIG, dog: 'Sharky' });
    expect(visible(panelOf(editor))).toEqual(['poop', 'pee', 'medicine', 'sick', 'weight']);
  });

  it('keeps an open form and its text when the config or Home Assistant changes', () => {
    const editor = mountEditor();
    const panel = panelOf(editor);
    panel.shadowRoot.querySelector('#et-add-btn').click();
    panel.shadowRoot.querySelector('#et-name-input').value = 'Zoomies';
    editor.setConfig({ ...CONFIG, weight_unit: 'kg' });
    editor.hass = mockHass(['pee']);
    expect(panelOf(editor)).toBe(panel);
    expect(panel.shadowRoot.querySelector('#et-name-input').value).toBe('Zoomies');
    panel.shadowRoot.querySelector('#et-form-cancel').click();
    expect(visible(panel)).toEqual(['pee']);
  });

  it('saves a changed button at once and shows it before the answer', () => {
    const editor = mountEditor();
    const panel = panelOf(editor);
    const box = panel.shadowRoot.querySelector('.et-visible-cb[data-et-key="pee"]');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(panel._hass.callService.mock.calls[0].slice(0, 3)).toEqual(['pawsistant', 'set_shown_types', { dog: 'Biscuit', shown_types: ['poop'] }]);
    expect(visible(panel)).toEqual(['poop']);
  });

  it('goes back to the stored buttons when the save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const hass = mockHass();
    hass.callService.mockRejectedValue(new Error('no'));
    const panel = panelOf(mountEditor(CONFIG, hass));
    panel._saveShownTypes(['poop']);
    expect(visible(panel)).toEqual(['poop']);
    await new Promise((r) => setTimeout(r, 0));
    expect(visible(panel)).toEqual(['poop', 'pee']);
  });

  it('sets show_summary only when it is off', () => {
    const editor = mountEditor();
    const changes = [];
    editor.addEventListener('config-changed', (e) => changes.push(e.detail.config));
    const box = editor.shadowRoot.querySelector('#ed-show-summary');
    expect(box.checked).toBe(true);
    box.click();
    expect(changes.at(-1)).toMatchObject({ dog: 'Biscuit', show_summary: false });
    box.click();
    expect(changes.at(-1)).not.toHaveProperty('show_summary');
  });
});
