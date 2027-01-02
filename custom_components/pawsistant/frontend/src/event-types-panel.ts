/**
 * Pawsistant Card — the event types panel, in the visual editor of the card.
 *
 * It sets which buttons a pet has and their order, and it adds, changes and deletes event
 * types and their supplies. It is an element of its own in the editor, and not a part of
 * the card, so a tap during normal use cannot change the buttons. Only a person who can
 * edit the dashboard gets to it.
 *
 * The list follows Home Assistant. An open form does not redraw on an update, so it keeps
 * what the user typed.
 */

import type { HomeAssistant, EventTypeFormState, PawsistantCardConfig, Registry, RegistryResult, SupplyFormState } from './types';
import { buildRegistry, getMeta, iconToEmoji } from './registry';
import { METRIC_LABELS } from './metrics';
import { updateSupply, setShownTypes, addEventType, updateEventType, deleteEventType } from './services';
import { _escapeHTML } from './utils';
import { shownTypesOf } from './shown-types';
import { displayLabel } from './timeline-render';
import { stockOf } from './supply';
import { T } from './i18n';
import { closeConfirm, confirmDestructive } from './confirm-dialog';
import { eventTypeDeleteText, supplyUnlinkText } from './confirm-texts';

/* ── Slugify helper for auto-generating event type keys ─────────────── */
function slugifyEventKey(name: string): string {
  return name.toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .substring(0, 30);
}
export class PawsistantEventTypes extends HTMLElement {
  _config: PawsistantCardConfig = { type: 'custom:pawsistant-card', dog: '' };
  _hass: HomeAssistant | null = null;
  _registryCache: RegistryResult | null = null;
  _editingEventType: EventTypeFormState | '__ADD__' | null = null;
  _eventTypeFormError: string | null = null;
  _eventTypeFormDraft: EventTypeFormState | null = null;
  /** What the list shows now, to draw it again only when it changes. */
  _lastKey: string = '';
  /** The shown types of a change that Home Assistant has not confirmed yet. */
  _wantedShown: string[] | null = null;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  disconnectedCallback() {
    closeConfirm();
  }

  /** Set the card config. Another pet closes an open form: it belongs to the old pet. */
  setConfig(config: PawsistantCardConfig) {
    if (config.dog !== this._config.dog) {
      this._wantedShown = null;
      this._editingEventType = null;
      this._eventTypeFormDraft = null;
      this._eventTypeFormError = null;
    }
    this._config = config;
    this._update();
  }

  set hass(hass: HomeAssistant | null) {
    this._hass = hass;
    this._registryCache = null;
    this._update();
  }

  /** Draw the list again if it changed. An open form stays as it is. */
  _update() {
    if (!this._hass || this._editingEventType !== null) return;
    const key = JSON.stringify([
      this._hass.language, this._config.dog, this._registry(), this._shownTypes(), this._hass.user?.is_admin,
    ]);
    if (key === this._lastKey) return;
    this._lastKey = key;
    this._render();
  }

  _registry(): RegistryResult {
    this._registryCache ??= buildRegistry(this._hass);
    return this._registryCache;
  }

  _shownTypes(): string[] {
    return this._wantedShown ?? shownTypesOf(this._hass, this._config, this._registry().registry);
  }

  _render() {
    this.shadowRoot!.innerHTML = `
      <style>
        :host { display: block; }
        /* ── Event Types Manager Panel ── */
        .event-types-panel {
          padding: 12px 0 0;
        }
        .event-types-panel-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 0 0 10px;
          border-bottom: 1px solid var(--divider-color, #e0e0e0);
        }
        .event-types-panel-title {
          font-size: 16px;
          font-weight: 600;
          color: var(--primary-text-color);
          flex: 1;
        }
        .event-types-back-btn {
          background: none;
          border: none;
          cursor: pointer;
          font-size: 18px;
          padding: 6px 10px;
          border-radius: 6px;
          color: var(--secondary-text-color);
          min-width: 44px;
          min-height: 44px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .event-types-back-btn:hover { background: var(--secondary-background-color, #f5f5f5); }

        .event-types-list {
          list-style: none;
          padding: 8px 0;
          margin: 0;
        }
        .event-type-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 4px;
          border-radius: 8px;
          transition: background 0.15s;
        }
        .event-type-row:hover { background: var(--secondary-background-color, #f5f5f5); }
        .event-type-row.et-dragging { opacity: 0.4; }
        .event-type-row.et-drag-over { background: var(--primary-color-light, #e3f2fd); outline: 2px dashed var(--primary-color, #2196f3); }
        .et-drag-handle {
          cursor: grab;
          font-size: 16px;
          color: var(--secondary-text-color);
          flex-shrink: 0;
          user-select: none;
          padding: 0 2px;
        }
        .et-drag-handle:active { cursor: grabbing; }
        .et-visibility-toggle {
          cursor: pointer;
          display: flex;
          align-items: center;
          flex-shrink: 0;
        }
        .et-visibility-toggle input[type="checkbox"] { display: none; }
        .et-visible-icon { font-size: 16px; line-height: 1; }
        .et-hint {
          font-size: 11px;
          color: var(--secondary-text-color);
          margin: 0 0 8px 0;
          padding: 0 4px;
        }
        .et-color-swatch {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          flex-shrink: 0;
          border: 1px solid rgba(0,0,0,0.1);
        }
        .et-icon { font-size: 20px; flex-shrink: 0; width: 26px; text-align: center; }
        .et-name {
          flex: 1;
          font-size: 14px;
          font-weight: 500;
          color: var(--primary-text-color);
        }
        .et-badge {
          font-size: 10px;
          padding: 2px 7px;
          border-radius: 10px;
          background: var(--divider-color, #e0e0e0);
          color: var(--secondary-text-color);
          flex-shrink: 0;
        }
        .et-badge.custom { background: var(--primary-color, #2196f3); color: var(--text-primary-color, #fff); }
        .et-badge.builtin { background: var(--divider-color, #e0e0e0); color: var(--secondary-text-color); }
        .et-actions { display: flex; gap: 4px; flex-shrink: 0; }
        .et-btn {
          background: none;
          border: 1px solid var(--divider-color, #e0e0e0);
          cursor: pointer;
          font-size: 12px;
          padding: 5px 10px;
          border-radius: 6px;
          color: var(--secondary-text-color);
          min-width: 44px;
          min-height: 44px;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background 0.15s;
        }
        .et-btn:hover { background: var(--secondary-background-color, #f5f5f5); }
        .et-btn.delete:hover { background: color-mix(in srgb, var(--error-color, #EF5350) 12%, transparent); color: var(--error-color, #EF5350); border-color: var(--error-color, #EF5350); }

        .add-event-type-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          width: calc(100% - 24px);
          margin: 8px 12px;
          padding: 10px;
          border: 2px dashed var(--divider-color, #e0e0e0);
          border-radius: 8px;
          background: transparent;
          color: var(--secondary-text-color);
          font-size: 13px;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }
        .add-event-type-btn:hover { border-color: var(--primary-color, #2196f3); background: color-mix(in srgb, var(--primary-color, #2196f3) 8%, transparent); color: var(--primary-color, #2196f3); }

        /* Event Type Edit Form */
        .et-form {
          padding: 12px 16px 8px;
          border-top: 1px solid var(--divider-color, #e0e0e0);
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .et-form-title {
          font-size: 15px;
          font-weight: 600;
          color: var(--primary-text-color);
        }
        .et-supply {
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 8px;
          padding: 8px 12px 12px;
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .et-supply legend { padding: 0 4px; }
        .et-supply-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .et-supply .et-form-field { margin: 0; }
        .et-form-field {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .et-form-label {
          font-size: 12px;
          font-weight: 500;
          color: var(--secondary-text-color);
        }
        .et-form-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .et-form-row input[type="text"] {
          flex: 1;
        }
        .et-browse-btn {
          padding: 8px 12px;
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 6px;
          background: var(--secondary-background-color, #f5f5f5);
          color: var(--primary-text-color);
          font-size: 12px;
          cursor: pointer;
          white-space: nowrap;
          flex-shrink: 0;
          min-height: 40px;
        }
        .et-browse-btn:hover { background: var(--divider-color, #e0e0e0); }
        .et-color-row {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .et-color-input {
          width: 44px;
          height: 44px;
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 8px;
          padding: 2px;
          cursor: pointer;
          background: none;
          flex-shrink: 0;
        }
        .et-color-hex {
          font-size: 13px;
          color: var(--secondary-text-color);
          font-family: monospace;
        }
        .et-form-error {
          color: var(--error-color, #EF5350);
          font-size: 12px;
          padding: 6px 10px;
          border-radius: 6px;
          background: color-mix(in srgb, var(--error-color, #EF5350) 10%, transparent);
          display: none;
        }
        .et-form-error.visible { display: block; }
        .et-form-actions {
          display: flex;
          gap: 8px;
          padding-bottom: 8px;
        }
        .et-btn-submit {
          flex: 1;
          padding: 12px;
          border: none;
          border-radius: 8px;
          background: var(--primary-color, #2196f3);
          color: var(--text-primary-color, #fff);
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          min-height: 44px;
        }
        .et-btn-submit:active { opacity: 0.85; }
        .et-btn-cancel {
          padding: 12px 18px;
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 8px;
          background: transparent;
          color: var(--secondary-text-color);
          font-size: 14px;
          cursor: pointer;
          min-height: 44px;
        }
        .et-btn-cancel:active { background: var(--secondary-background-color, #f5f5f5); }
      </style>
      ${this._editingEventType !== null
        ? this._renderEventTypeForm(this._editingEventType)
        : this._renderList()}
    `;
    this._bind();
  }

  /* ── Render Event Types Manager Panel ──────────────────────────────── */
  _renderList() {
    const esc = _escapeHTML;
    const { registry: allTypes, metrics: buttonMetrics } = this._registry();

    // Determine order: shown_types first (in order), then remaining unchecked types
    const shownTypes = this._shownTypes();
    const allKeys = Object.keys(allTypes);
    const shownInOrder = shownTypes.filter(k => allKeys.includes(k));
    const hiddenKeys = allKeys.filter(k => !shownInOrder.includes(k));
    const orderedKeys = [...shownInOrder, ...hiddenKeys];

    // The delete_event_type service is admin-only. Show the delete button
    // only to an admin user. A missing user is not an admin.
    const isAdmin = this._hass?.user?.is_admin === true;

    // List view — drag handle + visibility checkbox + edit/delete
    const rows = orderedKeys.map(key => {
      const displayMeta = getMeta(key, allTypes);
      const metric = buttonMetrics[key] || 'daily_count';
      const metricBadge = (METRIC_LABELS as Record<string, unknown>)[metric] ? metric.replace(/_/g, ' ') : metric;
      const icon = displayMeta.icon ? iconToEmoji(displayMeta.icon) : displayMeta.emoji;
      const isVisible = shownInOrder.includes(key);
      return `
        <li class="event-type-row" data-et-key="${esc(key)}" draggable="true">
          <span class="et-drag-handle" title="${T('panel.drag_to_reorder')}">☰</span>
          <span class="et-color-swatch" style="background:${esc(displayMeta.color)}" title="${esc(displayMeta.color)}"></span>
          <span class="et-icon" title="${esc(displayMeta.icon || '')}">${icon}</span>
          <span class="et-name">${esc(displayLabel(key, displayMeta))}</span>
          <span class="et-badge">${metricBadge}</span>
          <div class="et-actions">
            <label class="et-visibility-toggle" title="${isVisible ? T('panel.hide_from_card') : T('panel.show_on_card')}">
              <input type="checkbox" class="et-visible-cb" data-et-key="${esc(key)}" ${isVisible ? 'checked' : ''} />
              <span class="et-visible-icon">${isVisible ? '👁' : '🚫'}</span>
            </label>
            <button class="et-btn edit" data-et-key="${esc(key)}" title="${T('panel.edit_key', { key: esc(key) })}">✎</button>
            ${isAdmin ? `<button class="et-btn delete" data-et-key="${esc(key)}" title="${T('panel.delete_key', { key: esc(key) })}">✕</button>` : ''}
          </div>
        </li>`;
    }).join('');

    return `
        <div class="event-types-panel">
          <div class="event-types-panel-header">
            <span class="event-types-panel-title">${T('panel.title')}</span>
          </div>
          <p class="et-hint">${T('panel.hint')}</p>
          ${this._eventTypeFormError ? `<div class="et-form-error visible" role="alert">${esc(this._eventTypeFormError)}</div>` : ''}
          <ul class="event-types-list" id="et-list">
            ${rows}
          </ul>
          <button class="add-event-type-btn" id="et-add-btn">
            <span>+</span> ${T('panel.add_event_type')}
          </button>
        </div>
      `;
  }

  /* ── Render Event Type Edit/Add Form ──────────────────────────────── */
  _renderEventTypeForm(editing: EventTypeFormState | '__ADD__') {
    // editing = null means ADD mode; otherwise it's {event_type, name, icon, color, metric}
    const isAdd = editing === '__ADD__';
    const isEdit = !isAdd && editing !== null;
    const esc = _escapeHTML;

    let keyVal = '', nameVal = '', iconVal = '', colorVal = '#4CAF50', metricVal = 'daily_count';
    let formTitle = T('panel.form.add_title');

    if (isEdit) {
      const editingState = editing as EventTypeFormState;
      const meta = getMeta(editingState.event_type, this._registry().registry) || {};
      const { metrics } = this._registry();
      keyVal = editingState.event_type;
      nameVal = editingState.name || meta.label || editingState.event_type;
      iconVal = editingState.icon || meta.icon || '';
      colorVal = editingState.color || meta.color || '#4CAF50';
      metricVal = editingState.metric || metrics[editingState.event_type] || 'daily_count';
      formTitle = T('panel.form.edit_title');
    }

    // Restore draft values on validation error re-render
    if (this._eventTypeFormDraft) {
      if (isAdd) {
        nameVal = this._eventTypeFormDraft.name || nameVal;
        iconVal = this._eventTypeFormDraft.icon || iconVal;
        colorVal = this._eventTypeFormDraft.color || colorVal;
        metricVal = this._eventTypeFormDraft.metric || metricVal;
      } else {
        nameVal = this._eventTypeFormDraft.name || nameVal;
        iconVal = this._eventTypeFormDraft.icon || iconVal;
        colorVal = this._eventTypeFormDraft.color || colorVal;
        metricVal = this._eventTypeFormDraft.metric || metricVal;
      }
    }

    const metricOptions = ['daily_count', 'days_since', 'last_value', 'hours_since']
      .map(m => `<option value="${m}"${metricVal === m ? ' selected' : ''}>${m.replace(/_/g, ' ')}</option>`)
      .join('');

    // In add mode: key is auto-generated from name; in edit mode: show as read-only
    const keyPreview = isAdd ? slugifyEventKey(nameVal) : keyVal;

    // "Uses a supply": what the type has now, or what the user typed before an error.
    const current = isEdit ? getMeta(keyVal, this._registry().registry) : null;
    const stock = current ? stockOf(this._hass, current.supply) : null;
    const sup: SupplyFormState = this._eventTypeFormDraft?.supply || {
      name: current?.supply?.name || '',
      amount: current?.supply?.amount !== undefined ? String(current.supply.amount) : '1',
      stock: stock ? String(stock.count) : '',
      reorder_at: stock?.reorderAt !== null && stock?.reorderAt !== undefined ? String(stock.reorderAt) : '',
      unit: stock?.unit || '',
      pack: stock?.pack !== null && stock?.pack !== undefined ? String(stock.pack) : '',
    };
    const inputStyle = 'width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);font-size:15px;';
    const supField = (id: string, label: string, value: string, type = 'text', placeholder = '') => `
      <div class="et-form-field">
        <label class="et-form-label" for="${id}">${esc(label)}</label>
        <input type="${type}" id="${id}" value="${esc(value)}"${type === 'number' ? ' min="0" step="any" inputmode="decimal"' : ''}
          ${placeholder ? `placeholder="${esc(placeholder)}"` : ''} style="${inputStyle}" />
      </div>`;
    const supplyHTML = `
      <fieldset class="et-supply">
        <legend class="et-form-label">${esc(T('panel.form.supply_section'))}</legend>
        ${supField('et-supply-name', T('panel.form.supply_name'), sup.name, 'text', T('panel.form.supply_name_placeholder'))}
        <div class="et-supply-row">
          ${supField('et-supply-amount', T('panel.form.supply_amount'), sup.amount, 'number')}
          ${supField('et-supply-unit', T('panel.form.supply_unit'), sup.unit)}
        </div>
        <div class="et-supply-row">
          ${supField('et-supply-stock', T('panel.form.supply_stock'), sup.stock, 'number')}
          ${supField('et-supply-reorder', T('panel.form.supply_reorder'), sup.reorder_at, 'number')}
        </div>
        ${supField('et-supply-pack', T('panel.form.supply_pack'), sup.pack, 'number')}
        <div style="font-size:11px;color:var(--secondary-text-color);">${esc(T('panel.form.supply_hint'))}</div>
      </fieldset>`;

    const errorHTML = this._eventTypeFormError
      ? `<div class="et-form-error visible" role="alert">${_escapeHTML(this._eventTypeFormError)}</div>`
      : `<div class="et-form-error" role="alert"></div>`;

    return `
        <div class="event-types-panel">
          <div class="event-types-panel-header">
            <button class="event-types-back-btn" id="et-form-back-btn" title="${T('panel.back_to_list')}">←</button>
            <span class="event-types-panel-title">${esc(formTitle)}</span>
          </div>
          <div class="et-form" id="et-form">
            <div class="et-form-field">
              <label class="et-form-label" for="et-name-input">${T('panel.form.display_name')}</label>
              <input type="text" id="et-name-input" value="${esc(nameVal)}"
                placeholder="${esc(T('panel.form.display_name_placeholder'))}"
                style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);font-size:15px;" />
              ${isAdd ? `<div class="hint" style="font-size:11px;color:var(--secondary-text-color);margin-top:3px;">
                ${T('panel.form.key_prefix')} <code id="et-key-preview">${esc(keyPreview) || '—'}</code>
              </div>` : ''}
            </div>
            ${!isAdd ? `<div class="et-form-field">
              <label class="et-form-label">${T('panel.form.event_type_key')}</label>
              <div style="font-size:14px;color:var(--secondary-text-color);padding:4px 0;font-family:monospace;">${esc(keyVal)}</div>
            </div>` : ''}
            <div class="et-form-field">
              <label class="et-form-label" for="et-icon-input">${T('panel.form.icon')}</label>
              <ha-icon-picker id="et-icon-input" value="${esc(iconVal)}" label="${esc(T('panel.form.icon'))}"
                style="width:100%;"></ha-icon-picker>
            </div>
            <div class="et-form-field">
              <label class="et-form-label" for="et-color-input">${T('panel.form.color')}</label>
              <div class="et-color-row">
                <input type="color" id="et-color-input" class="et-color-input"
                  value="${esc(colorVal)}" />
                <span class="et-color-hex" id="et-color-hex">${esc(colorVal)}</span>
              </div>
            </div>
            <div class="et-form-field">
              <label class="et-form-label" for="et-metric-select">${T('panel.form.button_metric')}</label>
              <select id="et-metric-select"
                style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);font-size:15px;">
                ${metricOptions}
              </select>
              <div style="font-size:11px;color:var(--secondary-text-color);margin-top:3px;">
                ${T('panel.form.metric_hint')}
              </div>
            </div>
            ${supplyHTML}
            ${errorHTML}
            <div class="et-form-actions">
              <button class="et-btn-cancel" id="et-form-cancel">${T('panel.form.cancel')}</button>
              <button class="et-btn-submit" id="et-form-submit">${isAdd ? T('panel.form.add_submit') : T('panel.form.save_submit')}</button>
            </div>
          </div>
        </div>
      `;
  }

  /* ── Open Edit/Add Form ───────────────────────────────────────────── */
  _openEventTypeForm(key: string) {
    // key = event_type key to edit, or '__ADD__' for new
    this._eventTypeFormDraft = null;
    if (key === '__ADD__') {
      this._editingEventType = '__ADD__';
    } else {
      // Snapshot current state for this type
      const { registry, metrics } = this._registry();
      const meta = getMeta(key, registry) || {};
      this._editingEventType = {
        event_type: key,
        name: meta.label || key,
        icon: meta.icon || '',
        color: meta.color || '#4CAF50',
        metric: metrics[key] || 'daily_count',
      };
    }
    this._eventTypeFormError = null;
    this._render();
  }

  _closeEventTypeForm() {
    this._editingEventType = null;
    this._eventTypeFormError = null;
    this._eventTypeFormDraft = null;
    this._lastKey = '';
    this._update();
  }

  /* ── Save Event Type Form ─────────────────────────────────────────── */
  _saveEventTypeForm(unlinkConfirmed = false) {
    const isAdd = this._editingEventType === '__ADD__';
    const formEl = this.shadowRoot!.getElementById('et-form');
    if (!formEl) return;

    // Collect values
    const name = formEl.querySelector<HTMLInputElement>('#et-name-input')?.value || '';
    const iconEl = formEl.querySelector('#et-icon-input') as any;
    const icon = iconEl?.value || '';
    const color = formEl.querySelector<HTMLInputElement>('#et-color-input')?.value || '';
    const metric = formEl.querySelector<HTMLSelectElement>('#et-metric-select')?.value || 'daily_count';
    const val = (id: string) => (formEl.querySelector<HTMLInputElement>(`#${id}`)?.value || '').trim();
    const supply: SupplyFormState = {
      name: val('et-supply-name'),
      amount: val('et-supply-amount'),
      stock: val('et-supply-stock'),
      reorder_at: val('et-supply-reorder'),
      unit: val('et-supply-unit'),
      pack: val('et-supply-pack'),
    };

    let eventType: string;
    if (isAdd) {
      eventType = slugifyEventKey(name);
    } else {
      eventType = (this._editingEventType as EventTypeFormState).event_type;
    }

    // Auto-prepend mdi: if user typed just "walk"
    const normalizedIcon = icon.trim().startsWith('mdi:') || icon.trim().startsWith('hass:')
      ? icon.trim()
      : 'mdi:' + icon.trim();

    // Save draft before any re-render so form values are preserved on error
    this._eventTypeFormDraft = {
      event_type: eventType,
      name: name.trim(),
      icon: normalizedIcon,
      color: color.trim(),
      metric,
      supply,
    };

    // Basic client-side validation before calling service
    if (isAdd && !eventType) {
      this._eventTypeFormError = T('panel.form.error.name_chars');
      this._render();
      return;
    }
    if (!name.trim()) {
      this._eventTypeFormError = T('panel.form.error.name_required');
      this._render();
      return;
    }
    if (!icon.trim()) {
      this._eventTypeFormError = T('panel.form.error.icon_required');
      this._render();
      return;
    }

    // Build service call
    const payload: Record<string, unknown> = {
      event_type: eventType,
      name: name.trim(),
      icon: normalizedIcon,
      color: color.trim(),
      metric: metric,
    };
    // A supply name sets or changes the supply. An empty name clears one the type had.
    const oldMeta = isAdd ? null : getMeta(eventType, this._registry().registry);
    const hadSupply = Boolean(oldMeta?.supply);
    if (hadSupply && !supply.name && !unlinkConfirmed) {
      // Stopping a supply loses its link to the type: ask first.
      confirmDestructive(
        supplyUnlinkText(name.trim(), (oldMeta!.supply as { name?: string }).name || ''),
        () => this._saveEventTypeForm(true),
      );
      return;
    }
    if (supply.name) {
      const amount = supply.amount === '' ? 1 : Number(supply.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        this._eventTypeFormError = T('panel.form.supply_amount');
        this._render();
        return;
      }
      payload.supply = { name: supply.name, amount };
    } else if (hadSupply) {
      payload.supply = null;
    }
    const counts: Record<string, unknown> = {};
    if (supply.name) {
      if (supply.stock !== '') counts.stock = Number(supply.stock);
      if (supply.reorder_at !== '') counts.reorder_at = Number(supply.reorder_at);
      if (supply.unit !== '') counts.unit = supply.unit;
      if (supply.pack !== '') counts.pack_size = Number(supply.pack);
    }

    const callFn = isAdd ? addEventType : updateEventType;
    callFn(this._hass!, payload)
      .then(() => (Object.keys(counts).length
        ? updateSupply(this._hass!, { event_type: eventType, ...counts })
        : undefined))
      .then(() => {
        this._closeEventTypeForm();
      })
      .catch(err => {
        // Surface service validation error
        const msg = (err && err.message) ? String(err.message).replace(/^Error: /i, '') : T('panel.unknown_error');
        this._eventTypeFormError = msg;
        this._render();
      });
  }

  /* ── Save shown_types (order + visibility) ────────────────────────── */
  _saveShownTypes(orderedShownKeys: string[]) {
    // Show the change at once. The list of Home Assistant takes over after the save.
    this._wantedShown = orderedShownKeys;
    this._eventTypeFormError = null;
    this._update();
    const done = () => {
      if (this._wantedShown !== orderedShownKeys) return;  // a newer change is on its way
      this._wantedShown = null;
      this._update();
    };
    setShownTypes(this._hass!, this._config.dog, orderedShownKeys)
      // The sensors get the new list just after the answer.
      .then(() => { setTimeout(done, 500); })
      .catch(err => {
        console.error('[pawsistant-card] set_shown_types failed:', err);
        done();
      });
  }

  /* ── Delete Event Type ─────────────────────────────────────────────── */
  _askDeleteEventType(key: string) {
    const meta = getMeta(key, this._registry().registry);
    const supplyName = (meta.supply as { name?: string } | undefined)?.name;
    confirmDestructive(eventTypeDeleteText(displayLabel(key, meta), supplyName), () => this._deleteEventType(key));
  }

  _deleteEventType(key: string) {
    deleteEventType(this._hass!, key)
      .then(() => {
        // Optimistically remove the type from the cached registry immediately,
        // without waiting for HA to push updated sensor state.
        if (this._registryCache && this._registryCache.registry) {
          delete this._registryCache.registry[key];
        }
        this._eventTypeFormError = null;
        this._render();
      })
      .catch(err => {
        console.error('[pawsistant-card] delete_event_type failed:', err);
        this._eventTypeFormError = T('panel.delete_failed', { msg: (err && err.message) || T('panel.unknown_error') });
        this._render();
      });
  }



  /* ── Listeners ─────────────────────────────────────────────────────── */
  _bind() {
    const root = this.shadowRoot!;

    /* ── Event Types Manager Panel listeners ── */

    // Back button in form header (return to list)
    const formBackBtn = root.querySelector('#et-form-back-btn');
    if (formBackBtn) {
      formBackBtn.addEventListener('click', () => {
        this._closeEventTypeForm();
      });
    }

    // Add button
    const addBtn = root.querySelector('#et-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', () => this._openEventTypeForm('__ADD__'));
    }

    // Edit buttons on event type rows
    root.querySelectorAll<HTMLButtonElement>('.et-btn.edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.etKey;
        if (key) this._openEventTypeForm(key);
      });
    });

    // Delete buttons on event type rows
    root.querySelectorAll<HTMLButtonElement>('.et-btn.delete').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.etKey;
        if (key) this._askDeleteEventType(key);
      });
    });

    // Visibility checkboxes — toggle shown_types
    root.querySelectorAll<HTMLInputElement>('.et-visible-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const shownTypes = [...this._shownTypes()];
        const key = cb.dataset.etKey;
        if (cb.checked) {
          if (!shownTypes.includes(key!)) shownTypes.push(key!);
        } else {
          const idx = shownTypes.indexOf(key!);
          if (idx !== -1) shownTypes.splice(idx, 1);
        }
        this._saveShownTypes(shownTypes);
      });
    });

    // Drag-to-reorder on event type rows
    let _dragKey: string | null = null;
    root.querySelectorAll<HTMLElement>('.event-type-row[draggable]').forEach(row => {
      row.addEventListener('dragstart', (e: DragEvent) => {
        _dragKey = row.dataset.etKey || null;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', _dragKey || '');
        }
        row.classList.add('et-dragging');
      });
      row.addEventListener('dragend', () => {
        row.classList.remove('et-dragging');
        root.querySelectorAll<HTMLElement>('.event-type-row').forEach(r => r.classList.remove('et-drag-over'));
        _dragKey = null;
      });
      row.addEventListener('dragover', (e: DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        root.querySelectorAll<HTMLElement>('.event-type-row').forEach(r => r.classList.remove('et-drag-over'));
        row.classList.add('et-drag-over');
      });
      row.addEventListener('drop', (e: DragEvent) => {
        e.preventDefault();
        const fromKey = _dragKey;
        const toKey = row.dataset.etKey;
        if (!fromKey || fromKey === toKey) return;

        // Get current full ordered list from DOM
        const allRows = [...root.querySelectorAll<HTMLElement>('.event-type-row')];
        const orderedAll = allRows.map(r => r.dataset.etKey as string);

        // Reorder: move fromKey to toKey's position
        const fromIdx = orderedAll.indexOf(fromKey);
        const toIdx = orderedAll.indexOf(toKey!);
        orderedAll.splice(fromIdx, 1);
        orderedAll.splice(toIdx, 0, fromKey);

        // Only keep keys that were in shown_types (preserve visibility state)
        const shownTypes = this._shownTypes();
        const newShown = orderedAll.filter(k => shownTypes.includes(k));
        this._saveShownTypes(newShown);
      });
    });

    // Live-update key preview when name input changes (add mode)
    const nameInput = root.querySelector<HTMLInputElement>('#et-name-input');
    const keyPreview = root.querySelector<HTMLElement>('#et-key-preview');
    if (nameInput && keyPreview) {
      nameInput.addEventListener('input', () => {
        const slug = nameInput.value.toLowerCase().trim()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/_+/g, '_')
          .replace(/^_|_$/g, '')
          .substring(0, 30);
        keyPreview.textContent = slug || '—';
      });
    }

    // Color input — update hex display
    const colorInput = root.querySelector<HTMLInputElement>('#et-color-input');
    const colorHex = root.querySelector<HTMLElement>('#et-color-hex');
    if (colorInput && colorHex) {
      colorInput.addEventListener('input', () => {
        colorHex.textContent = colorInput.value;
      });
    }

    // Submit form
    const submitBtn = root.querySelector('#et-form-submit');
    if (submitBtn) {
      submitBtn.addEventListener('click', () => this._saveEventTypeForm());
    }

    // Cancel form
    const cancelBtn = root.querySelector('#et-form-cancel');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        this._closeEventTypeForm();
      });
    }
  }
}

customElements.define('pawsistant-event-types', PawsistantEventTypes);
