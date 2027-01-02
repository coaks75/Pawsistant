/**
 * Pawsistant Card — Editor element (card picker / lovelace editor)
 */

import type { HomeAssistant, PawsistantCardConfig } from './types';
import { PLAYS_DEFAULT, PLAYS_MAX, playsOf } from './pictures';
import { _escapeHTML, dogNamesFromHass } from './utils';
import { T } from './i18n';
import type { PawsistantEventTypes } from './event-types-panel';
import './pictures-panel';
import type { PawsistantPictures } from './pictures-panel';

export class PawsistantCardEditor extends HTMLElement {
  _config: PawsistantCardConfig = { type: 'custom:pawsistant-card', dog: '' };
  __hass: HomeAssistant | null = null;
  _lastDogNamesKey: string = '';
  /** The event types panel. It stays the same element, so a redraw keeps an open form. */
  _panel: PawsistantEventTypes | null = null;
  /** The Pictures panel, the same element too, so a redraw keeps a chosen file. */
  _pictures: PawsistantPictures | null = null;

  setConfig(config: PawsistantCardConfig) {
    this._config = { ...config };
    this._render();
  }

  get _hass() { return this.__hass; }
  set hass(h: HomeAssistant | null) {
    this.__hass = h;
    // Re-render only if the available dog list changed (avoids thrashing).
    const names = this._dogNamesFromHass(h);
    const key = names.join(',');
    if (key !== this._lastDogNamesKey) {
      this._lastDogNamesKey = key;
      this._render();
    } else if (this._panel) {
      this._panel.hass = h;
      if (this._pictures) this._pictures.hass = h;
    }
  }

  _dogNamesFromHass(h: HomeAssistant | null): string[] {
    return dogNamesFromHass(h);
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    const cfg = this._config;
    const esc = _escapeHTML;
    const weightUnit = cfg.weight_unit || 'lbs';

    // Discover registered dog names from any sensor's `dog` attribute.
    // This is rename-safe: doesn't depend on entity ID patterns.
    const dogNames = this._dogNamesFromHass(this.__hass);



    this.shadowRoot!.innerHTML = `
      <style>
        .form { display: flex; flex-direction: column; gap: 14px; padding: 8px 0; }
        .field-label { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 4px; display: block; font-weight: 500; }
        input[type="text"], input[type="number"], select {
          width: 100%;
          box-sizing: border-box;
          padding: 8px 10px;
          border: 1px solid var(--divider-color);
          border-radius: 6px;
          background: var(--card-background-color);
          color: var(--primary-text-color);
          font-size: 14px;
        }
        input:focus, select:focus { outline: 2px solid var(--primary-color); border-color: transparent; }
        .check { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 14px; color: var(--primary-text-color); cursor: pointer; }
        .check input { width: 20px; height: 20px; accent-color: var(--primary-color); }
        .types { border-top: 1px solid var(--divider-color); padding-top: 12px; }
        .panels { display: flex; flex-direction: column; gap: 20px; }
        .hint { font-size: 11px; color: var(--secondary-text-color); margin-top: 3px; }

      </style>
      <div class="form">
        <div>
          <label class="field-label" for="ed-dog">${T('editor.pet')}</label>
          ${dogNames.length > 0
            ? `<select id="ed-dog" name="dog">
                <option value="">${T('editor.select_pet')}</option>
                ${dogNames.map(n => `<option value="${esc(n)}"${cfg.dog === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}
              </select>`
            : `<input id="ed-dog" name="dog" value="${esc(cfg.dog || '')}" placeholder="${esc(T('editor.pet_placeholder'))}" />
               <div class="hint">${T('editor.no_dogs_hint')}</div>`
          }
        </div>
        <div>
          <label class="field-label" for="ed-weight-unit">${T('editor.weight_unit')}</label>
          <select id="ed-weight-unit" name="weight_unit">
            <option value="lbs" ${weightUnit === 'lbs' ? 'selected' : ''}>lbs</option>
            <option value="kg" ${weightUnit === 'kg' ? 'selected' : ''}>kg</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="ed-plays">${T('editor.animation_plays')}</label>
          <select id="ed-plays" name="animation_plays">
            ${Array.from({ length: PLAYS_MAX }, (_, i) => i + 1).map((n) =>
              `<option value="${n}"${n === playsOf(cfg.animation_plays) ? ' selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>
        <label class="check">
          <input type="checkbox" id="ed-show-summary" ${cfg.show_summary === false ? '' : 'checked'} />
          ${T('editor.show_summary')}
        </label>
        <section class="types" id="ed-types">
          <div class="hint">${T('editor.event_types_hint')}</div>
          <div class="panels"></div>
        </section>
      </div>
    `;
    this._mountPanel(dogNames);

    // Attach listeners on text/select inputs
    this.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="number"], select').forEach(el => {
      el.addEventListener('change', () => this._valueChanged());
    });
    this.shadowRoot!.querySelector('#ed-show-summary')?.addEventListener('change', () => this._valueChanged());

  }

  /** Put the event types panel and the Pictures panel in the editor, if the pet exists. */
  _mountPanel(dogNames: string[]) {
    const slot = this.shadowRoot!.querySelector<HTMLElement>('#ed-types')!;
    const known = dogNames.some((n) => n.toLowerCase() === (this._config.dog || '').toLowerCase());
    slot.hidden = !known;
    if (!known) return;
    this._panel ??= document.createElement('pawsistant-event-types') as PawsistantEventTypes;
    this._pictures ??= document.createElement('pawsistant-pictures') as PawsistantPictures;
    slot.querySelector('.panels')!.append(this._panel, this._pictures);
    for (const panel of [this._panel, this._pictures]) {
      panel.setConfig(this._config);
      panel.hass = this.__hass;
    }
  }

  _valueChanged() {
    const newConfig = { ...this._config } as Record<string, unknown>;

    // Scalar inputs
    this.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="number"], select').forEach(el => {
      const key = el.name;
      const val = el.value.trim();
      if (val) {
        newConfig[key] = val;
      } else {
        delete newConfig[key];
      }
    });

    const plays = playsOf(newConfig.animation_plays);
    if (plays === PLAYS_DEFAULT) delete newConfig.animation_plays;
    else newConfig.animation_plays = plays;

    // The summary shows unless the config says false, so the default adds no key.
    const summary = this.shadowRoot!.querySelector<HTMLInputElement>('#ed-show-summary');
    if (summary && !summary.checked) newConfig.show_summary = false;
    else delete newConfig.show_summary;

    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: newConfig }, bubbles: true, composed: true }));
  }
}
