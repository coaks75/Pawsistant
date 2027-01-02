/** The picture of the pet, and the Pictures panel in the editor. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';
import { DogPicture, playTime } from '../src/pictures.js';

const pic = (url, extra = {}) => ({ url, animated: true, ms: 1000, size: 2048, ...extra });
const ALL = { awake: pic('/p/awake'), asleep: pic('/p/asleep'), action_food: pic('/p/food') };

function mockHass({ pictures = ALL, asleep = false, admin = true } = {}) {
  return {
    language: 'en',
    user: { is_admin: admin },
    callService: vi.fn().mockResolvedValue({ response: { event_id: 'e1' } }),
    fetchWithAuth: vi.fn(),
    states: {
      'sensor.t': { state: '1', attributes: { dog: 'Biscuit', dog_id: 'b1', friendly_name: 'Biscuit Recent Timeline', shown_types: ['sick'] } },
      'sensor.s': { state: asleep ? 'asleep' : 'awake', attributes: {
        dog: 'Biscuit', pawsistant_sensor: 'sleep_state', pictures,
        sleeping_since: asleep ? new Date().toISOString() : null, awake_since: null,
      } },
    },
  };
}
const CONFIG = { type: 'custom:pawsistant-card', dog: 'Biscuit' };
const answer = (body, ok = true, status = 200) => ({ ok, status, json: async () => body, blob: async () => new Blob() });
const srcOf = (el) => el.querySelector('img')?.getAttribute('src');
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

let blobs;
beforeEach(() => {
  blobs = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++blobs}`);
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({})));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('playTime', () => {
  it('shows whole loops for 3 to 8 seconds', () => {
    expect(playTime(pic('', { ms: 1000 }))).toBe(3000);
    expect(playTime(pic('', { ms: 2000 }))).toBe(4000);
    expect(playTime(pic('', { ms: 30000 }))).toBe(8000);
    expect(playTime(pic('', { animated: false, ms: 0 }))).toBe(3000);
  });
});

describe('DogPicture', () => {
  it('follows awake and asleep, and hides with no picture', () => {
    const p = new DogPicture();
    p.update(mockHass(), 'Biscuit');
    expect(srcOf(p.el)).toBe('/p/awake');
    expect(p.el.querySelector('img').alt).toBe('Biscuit is awake');
    p.update(mockHass({ asleep: true }), 'Biscuit');
    expect(srcOf(p.el)).toBe('/p/asleep');
    p.update(mockHass({ pictures: {} }), 'Biscuit');
    expect(p.el.hidden).toBe(true);
    p.update(mockHass({ pictures: null }), 'Biscuit');
    expect(p.el.hidden).toBe(true);
  });

  it('plays an action, keeps it through updates, then goes back', async () => {
    vi.useFakeTimers();
    const p = new DogPicture();
    p.update(mockHass(), 'Biscuit');
    await p.play('food', 'Food');
    expect(srcOf(p.el)).toBe('blob:1');
    p.update(mockHass({ asleep: true }), 'Biscuit');
    expect(srcOf(p.el)).toBe('blob:1');
    vi.advanceTimersByTime(3000);
    expect(srcOf(p.el)).toBe('/p/asleep');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });

  it('does nothing for a type with no animation, or a file that does not load', async () => {
    const p = new DogPicture();
    p.update(mockHass(), 'Biscuit');
    await p.play('pee', 'Pee');
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRejectedValue(new Error('offline'));
    await p.play('food', 'Food');
    expect(srcOf(p.el)).toBe('/p/awake');
  });
});

describe('the card', () => {
  it('keeps the same picture element through a redraw', () => {
    const card = new PawsistantCard();
    document.body.appendChild(card);
    card.setConfig(CONFIG);
    card.hass = mockHass();
    const img = card.shadowRoot.querySelector('.dog-picture img');
    expect(img.getAttribute('src')).toBe('/p/awake');
    card._render();
    expect(card.shadowRoot.querySelector('.dog-picture img')).toBe(img);
  });
});

describe('the Pictures panel', () => {
  function mount(hass) {
    const editor = PawsistantCard.getConfigElement();
    document.body.appendChild(editor);
    editor.setConfig(CONFIG);
    editor.hass = hass;
    return editor.shadowRoot.querySelector('pawsistant-pictures');
  }
  const row = (panel, slot) => panel.shadowRoot.querySelector(`li[data-slot="${slot}"]`);
  const act = (panel, slot, name) => row(panel, slot).querySelector(`[data-act="${name}"]`);
  async function pick(panel, slot, file = new File(['x'], 'a.gif')) {
    act(panel, slot, 'choose').click();
    const input = panel.shadowRoot.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await flush();
  }

  it('checks a file first, and saves it only on Save', async () => {
    const hass = mockHass({ pictures: {} });
    hass.fetchWithAuth.mockResolvedValue(answer({ animated: true }));
    const panel = mount(hass);
    await pick(panel, 'action_food');
    expect(hass.fetchWithAuth.mock.calls.map((c) => c[0])).toEqual(['/api/pawsistant/pictures/b1/action_food?check=1']);
    expect(row(panel, 'action_food').textContent).toContain('Animated');
    act(panel, 'action_food', 'save').click();
    await flush();
    expect(hass.fetchWithAuth.mock.calls[1][0]).toBe('/api/pawsistant/pictures/b1/action_food');
    expect(act(panel, 'action_food', 'save')).toBeNull();
  });

  it('says when a file does not move, and Cancel saves nothing', async () => {
    const hass = mockHass({ pictures: {} });
    hass.fetchWithAuth.mockResolvedValue(answer({ animated: false }));
    const panel = mount(hass);
    await pick(panel, 'awake');
    expect(row(panel, 'awake').textContent).toContain('This file does not move');
    act(panel, 'awake', 'cancel').click();
    expect(hass.fetchWithAuth).toHaveBeenCalledTimes(1);
    expect(act(panel, 'awake', 'choose')).not.toBeNull();
  });

  it('shows why a file is refused', async () => {
    const hass = mockHass({ pictures: {} });
    const panel = mount(hass);
    hass.fetchWithAuth.mockResolvedValue(answer({ code: 'type' }, false, 400));
    await pick(panel, 'awake');
    expect(row(panel, 'awake').querySelector('.error').textContent).toContain('Use a WebP');
    const big = new File(['x'], 'b.gif');
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    await pick(panel, 'awake', big);
    expect(row(panel, 'awake').querySelector('.error').textContent).toContain('larger than 5 MB');
    expect(hass.fetchWithAuth).toHaveBeenCalledTimes(1);
  });

  it('has no buttons for a person who is not an administrator', () => {
    const panel = mount(mockHass({ admin: false }));
    expect(panel.shadowRoot.querySelector('button')).toBeNull();
    expect(panel.shadowRoot.textContent).toContain('Only an administrator');
  });

  it('is hidden when Home Assistant has an older Pawsistant', () => {
    expect(mount(mockHass({ pictures: null })).hidden).toBe(true);
  });
});
