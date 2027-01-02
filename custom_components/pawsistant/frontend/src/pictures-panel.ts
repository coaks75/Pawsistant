/**
 * Pawsistant Card — the Pictures panel, in the visual editor of the card.
 *
 * A row for Awake, for Asleep and for each event type. A chosen file goes to Home Assistant
 * for a check first. The row then shows the picture and says if it moves, and nothing is
 * saved before Save. Home Assistant has the rules for the files (pictures.py), so the panel
 * and the server cannot disagree.
 */

import type { HomeAssistant, PawsistantCardConfig } from './types';
import { buildRegistry, getMeta } from './registry';
import { displayLabel } from './timeline-render';
import { _escapeHTML, getDogId } from './utils';
import { T } from './i18n';
import type { TranslationKey } from './i18n';
import { closeConfirm, confirmDestructive } from './confirm-dialog';
import { picturesOf } from './pictures';

export const MAX_MB = 5;
const ACCEPT = 'image/webp,image/gif,image/png,image/jpeg';

interface Draft {
  slot: string;
  file: File;
  url: string;
  animated: boolean;
}

/** An answer of the server that is not OK. The code names the text to show. */
class UploadError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function errorText(err: unknown): string {
  const code = err instanceof UploadError ? err.code : 'failed';
  const known: Record<string, TranslationKey> = {
    type: 'pictures.err_type', size: 'pictures.err_size', broken: 'pictures.err_broken', admin: 'pictures.admin_only',
  };
  return T(known[code] ?? 'pictures.err_failed', { max: MAX_MB });
}

function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export class PawsistantPictures extends HTMLElement {
  _config: PawsistantCardConfig = { type: 'custom:pawsistant-card', dog: '' };
  _hass: HomeAssistant | null = null;
  _draft: Draft | null = null;
  _busy: string | null = null;
  _error: { slot: string; text: string } | null = null;
  _lastKey = '';
  /** Counts the checks, so the answer for an older file is dropped. */
  _turn = 0;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    // 1 listener for all rows: a redraw replaces the buttons.
    this.shadowRoot!.addEventListener('click', (e) => this._click(e));
    this.shadowRoot!.addEventListener('change', (e) => this._picked(e));
  }

  disconnectedCallback() {
    closeConfirm();
    this._dropDraft();
  }

  setConfig(config: PawsistantCardConfig) {
    if (config.dog !== this._config.dog) {
      this._dropDraft();
      this._error = null;
    }
    this._config = config;
    this._update();
  }

  set hass(hass: HomeAssistant | null) {
    this._hass = hass;
    this._update();
  }

  _slots(): { slot: string; label: string; emoji: string }[] {
    const { registry } = buildRegistry(this._hass);
    return [
      { slot: 'awake', label: T('pictures.awake'), emoji: '🐶' },
      { slot: 'asleep', label: T('pictures.asleep'), emoji: '😴' },
      ...Object.keys(registry).map((type) => {
        const meta = getMeta(type, registry);
        return { slot: `action_${type}`, label: displayLabel(type, meta), emoji: meta.emoji };
      }),
    ];
  }

  _update() {
    if (!this._hass) return;
    const pictures = picturesOf(this._hass, this._config.dog);
    // An older Pawsistant in Home Assistant cannot store pictures.
    this.hidden = !pictures;
    const key = JSON.stringify([
      this._hass.language, this._hass.user?.is_admin, pictures, this._slots(),
      this._draft?.url, this._busy, this._error,
    ]);
    if (!pictures || key === this._lastKey) return;
    this._lastKey = key;
    this._render();
  }

  _render() {
    const slots = this._slots();
    const admin = this._hass?.user?.is_admin !== false;
    this.shadowRoot!.innerHTML = `
      <style>${CSS}</style>
      <h3>${T('pictures.title')}</h3>
      <p class="hint">${admin ? T('pictures.hint', { max: MAX_MB }) : T('pictures.admin_only')}</p>
      <ul>${slots.slice(0, 2).map((s) => this._rowHTML(s, admin)).join('')}</ul>
      <h4>${T('pictures.after_log')}</h4>
      <ul>${slots.slice(2).map((s) => this._rowHTML(s, admin)).join('')}</ul>
      <input type="file" accept="${ACCEPT}" hidden />
    `;
  }

  _rowHTML({ slot, label, emoji }: { slot: string; label: string; emoji: string }, admin: boolean): string {
    const esc = _escapeHTML;
    const saved = picturesOf(this._hass, this._config.dog)?.[slot];
    const draft = this._draft?.slot === slot ? this._draft : null;
    const busy = this._busy === slot;
    const shown = draft
      ? { url: draft.url, animated: draft.animated, size: draft.file.size }
      : saved;
    const about = busy
      ? T('pictures.uploading')
      : shown ? `${T(shown.animated ? 'pictures.animated' : 'pictures.still')} · ${sizeText(shown.size)}` : '';
    const error = this._error?.slot === slot ? this._error.text : '';
    const button = (act: string, text: string, cls = '') =>
      `<button type="button" data-act="${act}" class="${cls}" aria-label="${esc(`${text}: ${label}`)}"${this._busy ? ' disabled' : ''}>${esc(text)}</button>`;
    const buttons = !admin ? '' : draft
      ? button('save', T('pictures.save'), 'primary') + button('cancel', T('form.cancel'))
      : button('choose', T(saved ? 'pictures.replace' : 'pictures.choose')) + (saved ? button('remove', T('pictures.remove')) : '');
    return `
      <li data-slot="${esc(slot)}">
        <div class="thumb">${shown ? `<img src="${esc(shown.url)}" alt="" />` : `<span aria-hidden="true">${esc(emoji)}</span>`}</div>
        <div class="text">
          <span class="label">${esc(label)}</span>
          ${about ? `<span class="about" role="status">${esc(about)}</span>` : ''}
        </div>
        <div class="buttons">${buttons}</div>
        ${draft && !draft.animated ? `<p class="note">${esc(T('pictures.still_hint'))}</p>` : ''}
        ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
      </li>`;
  }

  _pickSlot: string | null = null;

  _click(e: Event) {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    const slot = btn?.closest<HTMLElement>('li')?.dataset.slot;
    if (!btn || !slot) return;
    const act = btn.dataset.act;
    if (act === 'choose') {
      this._pickSlot = slot;
      this.shadowRoot!.querySelector<HTMLInputElement>('input[type="file"]')!.click();
    } else if (act === 'cancel') {
      this._dropDraft();
      this._update();
    } else if (act === 'save') {
      void this._save();
    } else if (act === 'remove') {
      confirmDestructive(
        { title: T('pictures.remove_title'), body: T('pictures.remove_body'), confirmLabel: T('pictures.remove') },
        () => void this._run(slot, () => this._request(slot, 'DELETE')),
      );
    }
  }

  async _picked(e: Event) {
    // The change event of the file field. It must not reach the editor as a config change.
    e.stopPropagation();
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    const slot = this._pickSlot;
    input.value = '';
    if (!file || !slot) return;
    this._dropDraft();
    const turn = this._turn;
    await this._run(slot, async () => {
      const info = await this._request(slot, 'POST', file, true);
      if (turn !== this._turn) return;
      this._draft = { slot, file, url: URL.createObjectURL(file), animated: info.animated === true };
    });
  }

  async _save() {
    const draft = this._draft;
    if (!draft) return;
    await this._run(draft.slot, async () => {
      await this._request(draft.slot, 'POST', draft.file);
      this._dropDraft();
    });
  }

  /** Do 1 request for a row: show that it works, then its error if it has one. */
  async _run(slot: string, action: () => Promise<unknown>) {
    this._error = null;
    this._busy = slot;
    this._update();
    try {
      await action();
    } catch (err) {
      this._error = { slot, text: errorText(err) };
    }
    this._busy = null;
    this._update();
  }

  async _request(slot: string, method: 'POST' | 'DELETE', file?: File, check = false): Promise<{ animated?: boolean }> {
    if (file && file.size > MAX_MB * 1024 * 1024) throw new UploadError('size');
    const dogId = getDogId(this._hass, this._config.dog);
    const path = `/api/pawsistant/pictures/${encodeURIComponent(dogId ?? '')}/${encodeURIComponent(slot)}${check ? '?check=1' : ''}`;
    let body: FormData | undefined;
    if (file) {
      body = new FormData();
      body.append('file', file);
    }
    const response = await this._hass!.fetchWithAuth!(path, { method, body });
    const answer = await response.json().catch(() => ({}));
    // A proxy in front of Home Assistant can refuse a large file with no code.
    if (!response.ok) throw new UploadError(answer.code ?? (response.status === 413 ? 'size' : 'failed'));
    return answer;
  }

  _dropDraft() {
    this._turn++;
    if (this._draft) URL.revokeObjectURL(this._draft.url);
    this._draft = null;
  }
}

const CSS = `
  :host { display: block; border-top: 1px solid var(--divider-color); padding-top: 12px; }
  :host([hidden]) { display: none; }
  h3 { margin: 0; font-size: 16px; font-weight: 600; color: var(--primary-text-color); }
  h4 { margin: 12px 0 0; font-size: 13px; font-weight: 600; color: var(--secondary-text-color); }
  .hint { margin: 4px 0 0; font-size: 12px; color: var(--secondary-text-color); }
  ul { list-style: none; margin: 0; padding: 0; }
  li {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
    padding: 8px 0; border-bottom: 1px solid var(--divider-color, #e0e0e0);
  }
  .thumb {
    width: 56px; height: 56px; flex-shrink: 0; border-radius: 8px; font-size: 24px;
    display: flex; align-items: center; justify-content: center;
    background: var(--secondary-background-color, #f5f5f5);
  }
  .thumb span { opacity: 0.5; }
  .thumb img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .text { flex: 1; min-width: 80px; display: flex; flex-direction: column; gap: 2px; }
  .label { font-size: 14px; font-weight: 500; color: var(--primary-text-color); overflow-wrap: anywhere; }
  .about { font-size: 12px; color: var(--secondary-text-color); }
  .buttons { display: flex; flex-wrap: wrap; gap: 6px; }
  button {
    min-height: 44px; padding: 0 12px; border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer;
    border: 1px solid var(--divider-color, #e0e0e0); background: transparent; color: var(--primary-text-color);
  }
  button.primary { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  button:disabled { opacity: 0.5; cursor: default; }
  button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
  .note, .error { flex-basis: 100%; margin: 0; font-size: 12px; color: var(--secondary-text-color); }
  .error { color: var(--error-color, #db4437); }
`;

if (!customElements.get('pawsistant-pictures')) customElements.define('pawsistant-pictures', PawsistantPictures);
