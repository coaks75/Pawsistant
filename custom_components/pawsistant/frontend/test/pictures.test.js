/** The picture of the pet, and the Pictures panel in the editor. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PawsistantCard } from '../src/index.js';
import { DogPicture, playTime, playsOf } from '../src/pictures.js';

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
  it('plays 3 times, or as the card says', () => {
    expect(playTime(pic('', { ms: 2780 }))).toBe(8340);
    expect(playTime(pic('', { ms: 2780 }), 1)).toBe(5560); // 1 loop is less than 3 seconds.
    expect(playTime(pic('', { ms: 3210 }), 1)).toBe(3210);
    expect(playTime(pic('', { ms: 3210 }), 5)).toBe(16050);
    expect(playTime(pic('', { ms: 100 }), 5)).toBe(3000);
  });

  it('plays whole loops in 30 seconds at most, and a still image 3 seconds', () => {
    expect(playTime(pic('', { ms: 12000 }), 5)).toBe(24000);
    expect(playTime(pic('', { ms: 45000 }))).toBe(30000);
    expect(playTime(pic('', { animated: false, ms: 0 }), 5)).toBe(3000);
  });

  it('takes 1 to 5 from the config, and 3 for anything else', () => {
    expect([1, '5', 0, 6, 2.5, 'x', undefined, null].map(playsOf)).toEqual([1, 5, 3, 3, 3, 3, 3, 3]);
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
  it('plays an action as many times as its option says', async () => {
    vi.useFakeTimers();
    const card = new PawsistantCard();
    document.body.appendChild(card);
    card.setConfig({ ...CONFIG, animation_plays: 5 });
    card.hass = mockHass();
    card._playAction('food');
    await flush();
    const el = card.shadowRoot.querySelector('.dog-picture');
    expect(srcOf(el)).toBe('blob:1');
    el.click(); // A tap does not stop it.
    vi.advanceTimersByTime(4999);
    expect(srcOf(el)).toBe('blob:1');
    vi.advanceTimersByTime(1);
    expect(srcOf(el)).toBe('/p/awake');
  });

  it('has the option in the editor, and stores only a value that is not 3', () => {
    const editor = PawsistantCard.getConfigElement();
    document.body.appendChild(editor);
    editor.setConfig(CONFIG);
    editor.hass = mockHass();
    const changes = [];
    editor.addEventListener('config-changed', (e) => changes.push(e.detail.config));
    const select = editor.shadowRoot.querySelector('#ed-plays');
    expect(select.value).toBe('3');
    for (const value of ['5', '3']) {
      select.value = value;
      select.dispatchEvent(new Event('change'));
    }
    expect(changes[0].animation_plays).toBe(5);
    expect(changes[1]).not.toHaveProperty('animation_plays');
  });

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
