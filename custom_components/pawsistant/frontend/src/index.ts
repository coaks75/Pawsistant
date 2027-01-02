/**
 * Pawsistant Card — Entry point
 *
 * Bundled by Rollup into pawsistant-card.js.
 * Pure functions are imported from sibling modules for testability.
 */

import { CARD_VERSION } from 'card-version';
import {
  EVENT_META, DEFAULT_SHOWN_TYPES,
  buildRegistry, getMeta, iconToEmoji
} from './registry';
import { METRIC_LABELS, resolveMetricValue } from './metrics';
import { setupLongPress, withCooldown } from './interactions';
import { logEvent, updateSupply, deleteEvent, updateEvent, setShownTypes, addEventType, updateEventType, deleteEventType } from './services';
import { slugify, findEntitiesByDog, stateNum, stateStr, stateAttr, buildHash, _escapeHTML, getDogId, dogNamesFromHass } from './utils';
import { buildEventRowsHTML, displayLabel, PENDING_STYLES } from './timeline-render';
import { PendingLog, mergePending } from './pending';

import type { HomeAssistant, PawsistantCardConfig, DogEntities, Registry, RegistryResult, EventTypeFormState, TimelineEvent, LongPressHandlers } from './types';
import { PawsistantCardEditor } from './editor';
import './event-types-panel';
import { openLogMenu, openEditMenu, rowDataOf } from './menu-open';
import type { MenuCard } from './menu-open';
import type { MenuType } from './menu-logic';
import { openBackdateForm, openWeightForm, openEditForm, closeForm, showFormError } from './forms';
import { bindEvents, bindTimelineButtons } from './bindings';
import { badgeHTML, stockOf, supplyRows, openSuppliesDialog, showToast, toastText, SUPPLY_CSS } from './supply';
import type { Stock } from './supply';
import { shownTypesOf } from './shown-types';
import { SUMMARY_CSS, SUMMARY_TICK_MS, summaryHTML, summaryRows } from './summary';
import { DogPicture, PICTURE_CSS, playsOf } from './pictures';
import { PressGuard } from './press-guard';
import { FILTER_CSS, bindFilter, filterHTML, filterTypes, markFilter } from './timeline-filter';
import type { EventMeta, SupplyFormState } from './types';
import { setLang, T, TP } from './i18n';
import { closeConfirm, confirmDestructive } from './confirm-dialog';
import { eventDeleteText, eventTypeDeleteText, supplyUnlinkText } from './confirm-texts';

/* ── Card picker registration ───────────────────────────────────────────── */
window.customCards = window.customCards || [];
window.customCards.push({
  type: 'pawsistant-card',
  name: 'Pawsistant',
  description: 'All-in-one pet activity tracker — log events, view timeline, track stats',
  preview: true,
});

customElements.define('pawsistant-card-editor', PawsistantCardEditor);

/* ── Main card element ──────────────────────────────────────────────────── */
export class PawsistantCard extends HTMLElement {
  // Typed class fields
  _config: PawsistantCardConfig = { type: 'custom:pawsistant-card', dog: '' };
  _hass: HomeAssistant | null = null;
  _lastHash: string | null = null;
  _activeForm: string | null = null;          // null | 'backdate' | 'weight'
  _activeType: string | null = null;         // event type for backdate form
  _activeTriggerBtn: HTMLButtonElement | null = null;
  _timers: (ReturnType<typeof setTimeout> | number)[] = [];
  _registryCache: RegistryResult | null = null;
  _editEventId: string | null = null;
  _loadMoreObserver: IntersectionObserver | null = null;
  _timelineLimit: number = 50;
  _timelineEvents: TimelineEvent[] = [];
  _timelineTotal: number = 0;
  _timelineLoading: boolean = false;
  _timelineFetched: boolean = false;
  /** The type that the log shows, or null for all. It is not stored: a new visit shows all. */
  _filter: string | null = null;
  /** Counts the loads of page 1, so the answer of an older load is dropped. */
  _timelineLoad: number = 0;
  /** The rows that are known for the same-minute check of a menu, whatever the filter. */
  _knownRows: TimelineEvent[] = [];
  _summaryTimer: ReturnType<typeof setInterval> | null = null;
  /** The picture of the pet. It stays the same element through the redraws. */
  _picture: DogPicture = new DogPicture();
  /** Entries that wait for Home Assistant. They show in the log as faded rows. */
  _pending: PendingLog = new PendingLog({
    getHass: () => this._hass ?? undefined,
    getDogId: () => this._getDogId(),
    onChange: () => this._redrawTimeline(),
    onSaved: () => {
      // Load the list again. The solid row stays until the list has the event.
      void this._fetchTimeline().then(() => {
        if (this._timelineFetched) this._pending.dropSaved(this._timelineEvents.map(e => e.event_id));
      });
    },
  });

  _press: PressGuard;

  constructor() {
    super();
    this._press = new PressGuard(this.attachShadow({ mode: 'open' }));

  }

  static getConfigElement(): HTMLElement {
    return document.createElement('pawsistant-card-editor');
  }

  // The picker renders this stub as the card's preview and hands it straight to
  // setConfig when the card is added, so a placeholder name nobody owns shows the
  // user a red "Unknown dog" error instead of their pet — in the preview and again
  // on the dashboard until they hand-edit the config. Bind to a real pet when
  // there is one; 'MyDog' only survives as a last resort before any pet exists.
  static getStubConfig(hass: HomeAssistant): PawsistantCardConfig {
    const [dog] = dogNamesFromHass(hass);
    return { type: 'custom:pawsistant-card', dog: dog || 'MyDog' };
  }

  setConfig(config: PawsistantCardConfig) {
    if (!config.dog) throw new Error('Pawsistant card requires a "dog" config field');
    const otherDog = !!this._config.dog && this._config.dog !== config.dog;
    this._config = { ...config };
    if (otherDog) {
      // The log belongs to the old pet. Drop it, and the answer of a load on its way.
      this._timelineLoad++;
      this._timelineLoading = false;
      this._timelineFetched = false;
      this._timelineEvents = [];
      this._timelineTotal = 0;
      this._knownRows = [];
      this._filter = null;
    }
    // The preview of the editor sets a new config on a card that is drawn already.
    if (this._hass) {
      this._lastHash = null;
      this.hass = this._hass;
    }
  }

  set hass(hass: HomeAssistant) {
    this._hass = hass;
    // Keep the ambient i18n language in sync so T()/TP() in render and in
    // interaction handlers (forms opened later) localize to the user's HA language.
    setLang(hass.language);
    const hash = buildHash(hass, this._config);
    if (hash !== this._lastHash) {
      this._lastHash = hash;
      // Clear registry cache so buildRegistry runs fresh with new event_types
      this._registryCache = null;
      // Don't re-render if an edit form is open — would destroy in-progress edits
      if (!this._activeForm) {
        this._render();
      }
    }
    this._drawSummary();
    this._picture.update(hass, this._config.dog);
    // Trigger initial timeline fetch once dog_id is available from sensor attributes
    if (!this._timelineFetched && !this._timelineLoading) {
      const dogId = this._getDogId();
      if (dogId) {
        this._fetchTimeline();
      }
    }
  }

  connectedCallback() {
    this._summaryTimer ??= setInterval(() => this._drawSummary(), SUMMARY_TICK_MS);
    this._drawSummary();
  }

  /* U5 — disconnectedCallback clears all timers */
  disconnectedCallback() {
    if (this._summaryTimer) clearInterval(this._summaryTimer);
    this._summaryTimer = null;
    // Home Assistant can keep the card and show it again later: start with all types then.
    if (this._filter) void this._setFilter(null);
    for (const id of this._timers) {
      clearTimeout(id);
    }
    this._timers = [];
    this._picture.stop();
    this._press.reset();
    closeConfirm();
  }

  /** Schedule a timeout and track its ID for cleanup */
  _setTimeout(fn: () => void, delay: number) {
    const id = setTimeout(() => {
      this._timers = this._timers.filter(t => t !== id);
      fn();
    }, delay);
    this._timers.push(id);
    return id;
  }

  /* ── Entity resolution ─────────────────────────────────────────────── */
  _entities() {
    // findEntitiesByDog scans hass.states by attributes.dog — rename-safe.
    // Manual overrides in config (set via YAML) still win.
    const auto = findEntitiesByDog(this._hass, this._config.dog);
    return {
      timeline:      this._config.timeline_entity      || auto.timeline,
      pee_count:     this._config.pee_count_entity     || auto.pee_count,
      poop_count:    this._config.poop_count_entity    || auto.poop_count,
      medicine_days: this._config.medicine_days_entity || auto.medicine_days,
      weight:        this._config.weight_entity        || auto.weight,
    };
  }

  _weightUnit() {
    return this._config.weight_unit === 'kg' ? 'kg' : 'lbs';
  }

  _shownTypes(): string[] {
    return shownTypesOf(this._hass, this._config, this._registry().registry);
  }

  /** Build event-type registry + button metrics from sensor attributes.
   *  Cached on this._registryCache, invalidated when hass changes. */
  _registry() {
    if (this._registryCache && typeof this._registryCache === 'object') {
      return this._registryCache;
    }
    const { registry, metrics } = buildRegistry(this._hass);
    this._registryCache = { registry, metrics };
    return this._registryCache;
  }

  /* ── Dog ID lookup ─────────────────────────────────────────────────── */
  _getDogId() {
    return getDogId(this._hass, this._config.dog);
  }

  /* ── Fetch timeline via WebSocket ──────────────────────────────────── */
  /* Generate HTML for a batch of events, including day headers */
  _buildEventRowsHTML(events: TimelineEvent[], registry: Registry, lastDate: string | null) {
    return buildEventRowsHTML(events, registry, lastDate);
  }

  /** Show 1 type in the log, or all (null). */
  async _setFilter(type: string | null) {
    if (type === this._filter) return;
    this._filter = type;
    this._timelineEvents = [];
    this._timelineTotal = 0;
    markFilter(this.shadowRoot?.getElementById('timeline-filter'), type);
    await this._fetchTimeline(false, true);
    if (this._timelineFetched) this._pending.dropSaved(this._timelineEvents.map(e => e.event_id));
  }

  /** Read a page of the log, with the filter. */
  async _readEvents(dogId: string, offset: number, limit: number): Promise<{ events: TimelineEvent[]; total: number }> {
    const msg: Record<string, unknown> = { type: 'pawsistant/get_events', dog_id: dogId, offset, limit };
    if (this._filter) msg.event_type = this._filter;
    const result = await this._hass!.connection!.sendMessagePromise(msg) as { events?: TimelineEvent[]; total?: number };
    return { events: result.events || [], total: result.total || 0 };
  }

  /** Keep the loaded rows for the same-minute check. A filter replaces only its type. */
  _keepKnownRows() {
    this._knownRows = this._filter
      ? [...this._knownRows.filter(r => r.type !== this._filter), ...this._timelineEvents]
      : this._timelineEvents;
  }

  /** Load page 1 of the log, or the next page. *logOnly* draws only the log again. */
  async _fetchTimeline(append = false, logOnly = false) {
    const dogId = this._getDogId();
    if (!dogId || !this._hass || !this._hass.connection) return;

    const offset = append ? this._timelineEvents.length : 0;
    const limit = append ? 50 : this._timelineLimit;

    if (append) {
      // Append mode: inject rows directly, no full re-render
      const load = this._timelineLoad;
      const loadMoreBtn = this.shadowRoot?.querySelector('#load-more-btn');
      if (loadMoreBtn) loadMoreBtn.textContent = T('timeline.loading_short');
      this._timelineLoading = true;

      try {
        const result = await this._readEvents(dogId, offset, limit);
        if (load !== this._timelineLoad) return;
        const newEvents = result.events;
        this._timelineEvents = [...this._timelineEvents, ...newEvents];
        this._timelineTotal = result.total;
        this._timelineFetched = true;
        this._keepKnownRows();

        // Inject new rows directly into the DOM
        const timelineBody = this.shadowRoot?.querySelector('.timeline-body');
        if (timelineBody && newEvents.length > 0) {
          const registry = this._registry().registry;
          // Find last date from existing DOM
          const existingHeaders = timelineBody.querySelectorAll('.day-header');
          const lastDate = existingHeaders.length > 0
            ? existingHeaders[existingHeaders.length - 1].textContent : null;
          const { html } = this._buildEventRowsHTML(newEvents, registry, lastDate);
          // Insert before the load-more button
          const btn = timelineBody.querySelector('#load-more-btn');
          if (btn) {
            btn.insertAdjacentHTML('beforebegin', html);
          } else {
            timelineBody.insertAdjacentHTML('beforeend', html);
          }
          // Update or remove load-more button
          if (this._timelineTotal <= this._timelineEvents.length) {
            btn?.remove();
          } else {
            if (btn) btn.textContent = T('timeline.load_more', { shown: this._timelineEvents.length, total: this._timelineTotal });
          }
        }
      } catch (err) {
        console.warn('[pawsistant-card] Failed to fetch timeline page:', err);
      } finally {
        // A newer load of page 1 owns the log now.
        if (load === this._timelineLoad) {
          this._timelineLoading = false;
          this._setupLoadMoreObserver();
        }
      }
      return; // No full re-render in append mode
    }

    const load = ++this._timelineLoad;
    const draw = () => (logOnly ? this._redrawTimeline() : this._render());
    this._timelineLoading = true;
    draw();

    try {
      const result = await this._readEvents(dogId, 0, limit);
      if (load !== this._timelineLoad) return;
      this._timelineEvents = result.events;
      this._timelineTotal = result.total;
      this._timelineFetched = true;
      this._keepKnownRows();
    } catch (err) {
      if (load !== this._timelineLoad) return;
      console.warn('[pawsistant-card] Failed to fetch timeline via WebSocket, using sensor fallback:', err);
      this._timelineEvents = [];
      this._timelineFetched = false;
    } finally {
      if (load === this._timelineLoad) {
        this._timelineLoading = false;
        draw();
        this._setupLoadMoreObserver();
      }
    }
  }

  _setupLoadMoreObserver() {
    // Disconnect existing observer
    if (this._loadMoreObserver) {
      this._loadMoreObserver.disconnect();
      this._loadMoreObserver = null;
    }
    const btn = this.shadowRoot?.querySelector('#load-more-btn');
    const scrollRoot = this.shadowRoot?.querySelector('.timeline-body');
    if (!btn) return;
    this._loadMoreObserver = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !this._timelineLoading) {
        this._fetchTimeline(true);
      }
    }, { root: scrollRoot, rootMargin: '100px' });
    this._loadMoreObserver.observe(btn);
  }

  /* ── Render ────────────────────────────────────────────────────────── */
  /** Localized label for DISPLAY only. Built-in event types are translated;
   *  custom types keep their user-defined name. Never use this for the
   *  days_since sensor friendly_name match — that must stay the English label. */
  _displayLabel(type: string, meta: { label: string }): string {
    return displayLabel(type, meta as Parameters<typeof displayLabel>[1]);
  }

  _renderError(message: string) {
    this.shadowRoot!.innerHTML = `
      <style>
        :host { display: block; }
        .pc-error {
          background: var(--ha-card-background, var(--card-background-color, #fff));
          border-radius: var(--ha-card-border-radius, 12px);
          border: 1px solid var(--error-color, #EF5350);
          padding: 16px;
          text-align: center;
          color: var(--error-color, #EF5350);
          font-size: 13px;
        }
      </style>
      <ha-card class="pc-error">${message}</ha-card>
    `;
  }

  /** The rows and the load-more button of the log. Pending entries are in the rows. */
  _timelineParts(): { timelineHTML: string; loadMoreHTML: string } {
    const hass = this._hass!;
    const loaded: TimelineEvent[] = this._timelineFetched
      ? this._timelineEvents
      : ((stateAttr(hass, this._entities().timeline, 'events') as TimelineEvent[]) || []);
    const fits = (e: { type: string }) => !this._filter || e.type === this._filter;
    const events = mergePending(loaded.filter(fits), this._pending.entries.filter(fits), hass.config?.time_zone);

    let timelineHTML = '';
    if (this._timelineLoading && events.length === 0) {
      timelineHTML = `<div class="empty">${T('timeline.loading')}</div>`;
    } else if (events.length === 0) {
      timelineHTML = this._filter && this._timelineFetched
        ? `<div class="empty">${T('timeline.empty_filter')}</div>`
        : this._timelineFetched
        ? `<div class="empty">${T('timeline.empty_no_events')}</div>`
        : `<div class="empty">${T('timeline.empty_24h')}</div>`;
    } else {
      timelineHTML = this._buildEventRowsHTML(events, this._registry().registry, null).html;
    }

    let loadMoreHTML = '';
    if (this._timelineFetched && this._timelineTotal > loaded.length) {
      const showingLabel = this._timelineLoading
        ? T('timeline.loading_short')
        : T('timeline.load_more', { shown: loaded.length, total: this._timelineTotal });
      loadMoreHTML = `<button class="load-more-btn" id="load-more-btn">${showingLabel}</button>`;
    }
    return { timelineHTML, loadMoreHTML };
  }

  /** Draw only the log again, so an open form and the scroll position stay. */
  _redrawTimeline() {
    if (this._press.defer(() => this._render())) return;
    const body = this.shadowRoot?.getElementById('timeline-body');
    if (!body || !this._hass) return;
    const { timelineHTML, loadMoreHTML } = this._timelineParts();
    body.innerHTML = timelineHTML + loadMoreHTML;
    bindTimelineButtons(this, body);
    this._setupLoadMoreObserver();
  }

  /** Draw the summary again if its text changed. An open form stays. */
  _drawSummary() {
    const el = this.shadowRoot?.getElementById('summary');
    if (!el || !this._hass) return;
    const html = summaryHTML(summaryRows(this._hass, this._config.dog, new Date()));
    if (html === this._summaryShown) return;
    this._summaryShown = html;
    el.innerHTML = html;
  }
  _summaryShown: string = '';

  _render() {
    const hass = this._hass;
    if (!hass) return;
    // The tap can open a form. Then draw at the next update, as for any open form.
    if (this._press.defer(() => {
      if (this._activeForm) this._lastHash = null;
      else this._render();
    })) return;

    const root = this.shadowRoot!;
    const cfg = this._config;

    // Validate the configured dog exists, so a misconfigured `dog:` surfaces a
    // clear error instead of an empty card (matches the button card).
    const dogNameLower = (cfg.dog || '').toLowerCase();
    let dogFound = false;
    for (const state of Object.values(hass.states)) {
      if (state.attributes?.dog?.toLowerCase() === dogNameLower) {
        dogFound = true;
        break;
      }
    }
    if (!dogFound) {
      this._renderError(`Unknown dog: "${_escapeHTML(cfg.dog)}"`);
      return;
    }

    const ent = this._entities();
    const dogName = cfg.dog;
    const { registry, metrics } = this._registry();

    const medDays = stateNum(hass, ent.medicine_days);
    // Use WS-fetched events if available; fall back to sensor attributes for backward compat
    const weightUnit = this._weightUnit();

    const medDaysText = medDays === null ? '—' : Math.floor(medDays) + 'd';

    const { timelineHTML, loadMoreHTML } = this._timelineParts();

    /* Build quick-log buttons */
    const shownTypes = this._shownTypes();
    const buttonsPerRow = cfg.buttons_per_row && Number.isInteger(cfg.buttons_per_row)
      ? Math.min(6, Math.max(2, cfg.buttons_per_row))
      : null;
    let buttonsHTML = '';
    for (const type of shownTypes) {
      const meta = getMeta(type, registry);
      const isWeight = type === 'weight';

      /* Inline count/stat for supported types. Per-type value resolution is
       * shared with the button card (see metrics.ts); this card formats the
       * value in its own compact style. */
      let countSuffix = '';
      const metric = metrics[type] || 'daily_count';
      const metricVal = resolveMetricValue(hass, ent, cfg.dog, type, metric, weightUnit, registry);
      if (metricVal !== null) {
        if (metric === 'daily_count') countSuffix = ` (${metricVal})`;
        else if (metric === 'days_since') countSuffix = ` (${metricVal}d)`;
        else if (metric === 'last_value') countSuffix = ` (${metricVal} ${weightUnit})`;
        else if (metric === 'hours_since') countSuffix = ` (${metricVal}h)`;
      }

      const ariaLabel = isWeight
        ? T('button.aria.log_weight')
        : T('button.aria.log_event', { label: this._displayLabel(type, meta) });
      const dataAttrs = isWeight
        ? `data-type="weight" data-weight="true"`
        : `data-type="${_escapeHTML(type)}" data-longpress="true"`;

      buttonsHTML += `
        <button class="log-btn" ${dataAttrs} aria-label="${_escapeHTML(ariaLabel)}">
          <span class="btn-emoji" aria-hidden="true">${meta.emoji}</span>
          <span class="btn-label">${_escapeHTML(this._displayLabel(type, meta))}${countSuffix}</span>
          ${badgeHTML(stockOf(hass, meta.supply))}
        </button>
      `;
    }

    // A redraw keeps the scroll position of the filter chips.
    const filterScroll = root.getElementById('timeline-filter')?.scrollLeft || 0;
    this._summaryShown = '';

    root.innerHTML = `
      <style>
        :host {
          display: block;
          font-family: var(--paper-font-body1_-_font-family, sans-serif);
        }
        .card {
          background: var(--ha-card-background, var(--card-background-color, #fff));
          border-radius: var(--ha-card-border-radius, 12px);
          border: 1px solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
          box-shadow: var(--ha-card-box-shadow, none);
          overflow: hidden;
        }
        ${SUPPLY_CSS}
        ${SUMMARY_CSS}
        ${PICTURE_CSS}
        ${FILTER_CSS}
        .supplies-btn {
          background: none; border: none; cursor: pointer; font-size: 16px;
          min-width: 36px; min-height: 36px; border-radius: 6px;
        }
        .supplies-btn:hover { background: var(--secondary-background-color, #f5f5f5); }
        .card-header {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 14px 16px 10px;
          border-bottom: 1px solid var(--divider-color, #e0e0e0);
        }
        .card-title {
          font-size: 17px;
          font-weight: 600;
          color: var(--primary-text-color);
          flex: 1;
        }
        /* ── Quick-log buttons ── */
        .quick-log {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          padding: 12px 16px 0;
          justify-content: center;
        }
        .quick-log.grid-layout {
          display: grid;
          justify-content: unset;
        }
        .log-btn {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          padding: 12px 4px;
          border: none;
          border-radius: 10px;
          background: var(--secondary-background-color, #f5f5f5);
          cursor: pointer;
          font-size: 13px;
          color: var(--primary-text-color);
          transition: transform 0.1s, opacity 0.15s, box-shadow 0.1s, background 0.15s;
          -webkit-tap-highlight-color: transparent;
          user-select: none;
          touch-action: none;
          min-height: 64px;
          min-width: 60px;
          flex: 1 1 60px;
          max-width: 120px;
          position: relative;
        }
        .quick-log.grid-layout .log-btn {
          max-width: unset;
          flex: unset;
          width: 100%;
        }
        .log-btn:hover { background: var(--divider-color, #e0e0e0); }
        .log-btn:active { transform: scale(0.94); }
        .log-btn .btn-emoji { font-size: 26px; line-height: 1; }
        .log-btn .btn-label { font-size: 12px; font-weight: 500; }
        /* Dimmed state when a form is open */
        .log-btn.dimmed {
          opacity: 0.35;
          pointer-events: none;
        }
        /* Active/highlighted state */
        .log-btn.active-btn {
          background: var(--primary-color, #2196f3);
          color: var(--text-primary-color, #fff);
          box-shadow: 0 2px 8px rgba(33,150,243,0.35);
        }
        /* Flash animation on instant log — U19 use color-mix instead of --rgb-primary-color */
        .log-btn.flash {
          animation: flash-anim 0.5s ease;
        }
        @keyframes flash-anim {
          0%   { box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary-color, #2196f3) 70%, transparent); transform: scale(1); }
          30%  { box-shadow: 0 0 0 8px color-mix(in srgb, var(--primary-color, #2196f3) 20%, transparent); transform: scale(0.93); }
          100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary-color, #2196f3) 0%, transparent); transform: scale(1); }
        }
        /* Success check flash */
        .log-btn.success-flash {
          animation: success-anim 0.6s ease forwards;
        }
        @keyframes success-anim {
          0%   { background: var(--success-color, #4caf50); transform: scale(1); }
          40%  { transform: scale(0.93); }
          100% { background: var(--success-color, #4caf50); transform: scale(1); }
        }
        /* Pending state (debounce) */
        .log-btn[data-pending] {
          opacity: 0.6;
          pointer-events: none;
        }
        /* U1 — long-press hint */
        .longpress-hint {
          text-align: center;
          font-size: 11px;
          color: var(--secondary-text-color);
          padding: 6px 16px 2px;
          opacity: 0.7;
        }

        /* ── Inline form panel ── */
        .inline-form-wrap {
          overflow: hidden;
          max-height: 0;
          transition: max-height 0.28s cubic-bezier(0.4, 0, 0.2, 1);
        }
        /* U8 — fix landscape overflow */
        .inline-form-wrap.open {
          max-height: min(400px, 60vh);
          overflow-y: auto;
        }
        .inline-form {
          margin: 8px 16px 0;
          padding: 14px;
          background: var(--secondary-background-color, #f5f5f5);
          border-radius: 10px;
          border: 1px solid var(--divider-color, #e0e0e0);
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .form-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--primary-text-color);
        }
        .form-field {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .form-label {
          font-size: 12px;
          color: var(--secondary-text-color);
          font-weight: 500;
        }
        .form-label-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .slider-value {
          font-size: 13px;
          font-weight: 700;
          color: var(--primary-color, #2196f3);
        }
        input[type="range"] {
          width: 100%;
          height: 36px;
          accent-color: var(--primary-color, #2196f3);
          cursor: pointer;
        }
        input[type="text"], input[type="number"], input[type="datetime-local"] {
          width: 100%;
          box-sizing: border-box;
          padding: 10px 12px;
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 8px;
          background: var(--card-background-color, #fff);
          color: var(--primary-text-color);
          font-size: 15px;
          font-family: inherit;
          min-height: 44px;
        }
        input[type="text"]:focus, input[type="number"]:focus, input[type="datetime-local"]:focus {
          outline: 2px solid var(--primary-color, #2196f3);
          border-color: transparent;
        }
        .time-mode-toggle {
          align-self: flex-start;
          margin-top: 6px;
          padding: 2px 0;
          border: none;
          background: none;
          color: var(--primary-color, #2196f3);
          font-size: 12px;
          font-family: inherit;
          font-weight: 600;
          cursor: pointer;
          text-decoration: underline;
        }
        .form-actions {
          display: flex;
          gap: 8px;
        }
        .btn-submit {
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
          transition: opacity 0.15s;
        }
        .btn-submit:active { opacity: 0.8; }
        .btn-cancel {
          padding: 12px 18px;
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 8px;
          background: transparent;
          color: var(--secondary-text-color);
          font-size: 14px;
          cursor: pointer;
          min-height: 44px;
          transition: background 0.15s;
        }
        .btn-cancel:active { background: var(--divider-color, #e0e0e0); }
        .weight-unit {
          font-size: 13px;
          color: var(--secondary-text-color);
          align-self: center;
          margin-left: 6px;
          flex-shrink: 0;
        }
        .weight-input-row {
          display: flex;
          align-items: center;
          gap: 0;
        }
        .weight-input-row input {
          flex: 1;
        }
        /* U11 — error feedback */
        .form-error {
          color: var(--error-color, #EF5350);
          font-size: 12px;
          padding: 6px 10px;
          border-radius: 6px;
          background: color-mix(in srgb, var(--error-color, #EF5350) 10%, transparent);
          display: none;
        }
        .form-error.visible { display: block; }
        /* Spacer below button grid + form */
        .quick-log-section {
          border-bottom: 1px solid var(--divider-color, #e0e0e0);
          padding-bottom: 12px;
        }

        .timeline-header {
          display: flex;
          align-items: center;
          padding: 10px 16px 6px;
          font-size: 13px;
          font-weight: 600;
          color: var(--secondary-text-color);
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }
        /* U12 — overscroll-behavior: contain */
        .timeline-body {
          padding: 0 4px 8px;
          max-height: 380px;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        .day-header {
          font-size: 10px;
          font-weight: 700;
          color: var(--secondary-text-color);
          text-transform: uppercase;
          letter-spacing: 0.08em;
          padding: 4px 8px 2px;
          margin-top: 2px;
        }
        .event-row {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 4px 6px;
          border-radius: 6px;
          transition: background 0.15s;
        }
        .event-row:hover { background: var(--secondary-background-color, #f5f5f5); }
        .event-emoji { font-size: 15px; flex-shrink: 0; width: 20px; text-align: center; }
        .event-time { font-size: 11px; color: var(--secondary-text-color); white-space: nowrap; flex-shrink: 0; min-width: 58px; }
        .event-type { font-size: 12px; font-weight: 500; color: var(--primary-text-color); flex-shrink: 0; }
        /* U14 — truncated notes with title attr for tooltip */
        .event-note { font-size: 12px; color: var(--secondary-text-color); flex: 1; font-style: italic; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .event-detail { font-style: normal; }
        ${PENDING_STYLES}
        /* U6 — 44px touch target for delete button */
        .edit-btn {
          background: none;
          border: none;
          cursor: pointer;
          opacity: 0;
          font-size: 12px;
          padding: 8px;
          border-radius: 4px;
          min-width: 36px;
          min-height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: opacity 0.15s, background 0.15s;
          flex-shrink: 0;
        }
        .event-row:hover .edit-btn, .event-row:focus-within .edit-btn { opacity: 0.5; }
        .edit-btn:hover { opacity: 1 !important; background: color-mix(in srgb, var(--primary-color, #03a9f4) 12%, transparent); }
        .delete-btn {
          background: none;
          border: none;
          cursor: pointer;
          opacity: 0.4;
          font-size: 14px;
          padding: 10px;
          border-radius: 4px;
          min-width: 44px;
          min-height: 44px;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: opacity 0.15s, background 0.15s;
          flex-shrink: 0;
          margin-left: auto;
        }
        .delete-btn:hover { opacity: 1; background: color-mix(in srgb, var(--error-color, #ef5350) 12%, transparent); }
        .empty {
          text-align: center;
          padding: 24px;
          color: var(--secondary-text-color);
          font-size: 14px;
        }
        @media (max-width: 420px) {
          .quick-log { gap: 5px; padding: 10px 10px 0; }
          .log-btn { padding: 8px 2px; min-height: 54px; min-width: 50px; }
          .log-btn .btn-emoji { font-size: 20px; }
          .log-btn .btn-label { font-size: 10px; }
        }

        /* ── Load more button ── */
        .load-more-btn {
          display: block;
          width: calc(100% - 32px);
          margin: 8px 16px 12px;
          padding: 10px;
          border: 1px solid var(--divider-color, #e0e0e0);
          border-radius: 8px;
          background: transparent;
          color: var(--secondary-text-color);
          font-size: 13px;
          cursor: pointer;
          transition: background 0.15s;
        }
        .load-more-btn:hover { background: var(--secondary-background-color, #f5f5f5); }

      </style>
      <ha-card class="card">
        ${this._renderMainContent(dogName, buttonsHTML, buttonsPerRow, timelineHTML, loadMoreHTML)}
      </ha-card>
    `;

    bindEvents(this, root);
    const filterBar = root.getElementById('timeline-filter');
    if (filterBar) filterBar.scrollLeft = filterScroll;
    bindFilter(filterBar, (type) => { void this._setFilter(type); });
    this._drawSummary();
    root.getElementById('picture-slot')?.replaceWith(this._picture.el);
    root.querySelector('#supplies-btn')?.addEventListener('click', () => this._openSupplies());
    this._drawToast();
  }

  _filterHTML(): string {
    const { registry } = this._registry();
    const types = filterTypes(this._hass, this._config.dog, this._shownTypes(), registry, this._entities().timeline);
    return filterHTML(types, this._filter, registry);
  }

  /* ── Render main card content ──────────────────────────────────────── */
  _renderMainContent(dogName: string, buttonsHTML: string, buttonsPerRow: number | null, timelineHTML: string, loadMoreHTML = '') {
    return `
        <div class="card-header">
          <span class="card-title">🐾 ${_escapeHTML(dogName)}</span>
          ${this._supplyRows().length ? `<button class="supplies-btn" id="supplies-btn" title="${_escapeHTML(T('supply.open'))}" aria-label="${_escapeHTML(T('supply.open'))}" aria-haspopup="dialog">📦</button>` : ''}
        </div>
        <div id="picture-slot"></div>
        ${this._config.show_summary === false ? '' : `<dl class="summary" id="summary" aria-label="${_escapeHTML(T('summary.title'))}"></dl>`}

        <div class="quick-log-section">
          <div class="quick-log${buttonsPerRow ? ' grid-layout' : ''}" id="quick-log-grid"${buttonsPerRow ? ` style="grid-template-columns: repeat(${buttonsPerRow}, 1fr);"` : ''}>
            ${buttonsHTML}
          </div>
          <!-- U1 — long-press hint -->
          <div class="longpress-hint" aria-live="polite">${T('button.hold_hint')}</div>

          <!-- Inline form panel (hidden by default) -->
          <div class="inline-form-wrap" id="inline-form-wrap">
            <div class="inline-form" id="inline-form">
              <!-- content injected by openBackdateForm / openWeightForm -->
            </div>
          </div>
        </div>

        <div class="timeline-header">📋 ${T('timeline.title')}</div>
        <div class="timeline-filter" id="timeline-filter" role="group" aria-label="${_escapeHTML(T('filter.label'))}">${this._filterHTML()}</div>
        <div class="timeline-body" id="timeline-body">${timelineHTML}${loadMoreHTML}</div>
      `;
  }

  _instantLog = withCooldown(function(this: PawsistantCard, btn: HTMLButtonElement, type: string) {
    /* U7 — debounce: set pending, re-enable after service call */
    if (btn && btn.dataset && btn.dataset.pending) return;
    if (btn) btn.dataset.pending = '1';
    const meta = getMeta(type, this._registry().registry);
    const before = stockOf(this._hass, meta.supply);
    // The row shows in the log at once. The tap sends the phone time, so a retry keeps it.
    this._pending.add({ dog: this._config.dog, type, iso: new Date().toISOString() }, {
      onSaved: (eventId) => {
        this._playAction(type);
        this._supplyToast(meta, type, before, eventId);
        if (btn) {
          delete btn.dataset.pending;
          btn.classList.remove('flash');
          void btn.offsetWidth;
          btn.classList.add('flash');
          btn.addEventListener('animationend', () => btn.classList.remove('flash'), { once: true });
        }
      },
      onFailed: () => {
        if (btn) delete btn.dataset.pending;
      },
    });
  }, 500);

  /** Close an open care item form (backdate, weight or edit) so that another view can open.
   *  It does not move focus back to the care item button, because the next view takes focus. */
  _dismissForm() {
    if (!this._activeForm || this._activeForm === 'supplies') return;
    this._activeTriggerBtn = null;
    closeForm(this);
  }

  /* ── Supplies ──────────────────────────────────────────────────────── */
  /** The toast after a log, kept here so a re-render can draw it again. */
  _toast: { text: string; sub: string; eventId: string | null; until: number } | null = null;

  _supplyRows() {
    const { registry } = this._registry();
    return supplyRows(
      this._hass,
      this._shownTypes().map(type => {
        const meta = getMeta(type, registry);
        return { meta, label: this._displayLabel(type, meta) };
      }),
    );
  }

  _openSupplies() {
    if (this._activeForm === 'supplies' || !this._hass) return;
    const rows = this._supplyRows();
    if (!rows.length) return;
    // A care item form is open: close it, then show the supplies dialog.
    this._dismissForm();
    this._activeForm = 'supplies';
    openSuppliesDialog(this.shadowRoot!, this._hass, rows, () => {
      this._activeForm = null;
      this._lastHash = null;
      if (this._hass) this.hass = this._hass;
    });
  }

  /** Note what a log took, for the toast. *before* is the count at the tap. */
  _supplyToast(meta: EventMeta, type: string, before: Stock | null, eventId: string | null) {
    const amount = meta.supply?.amount;
    if (!before || !amount) return;
    const { text, sub } = toastText(this._displayLabel(type, meta), before, amount);
    this._toast = { text, sub, eventId, until: Date.now() + 6000 };
    this._drawToast();
  }

  _drawToast() {
    const t = this._toast;
    const section = this.shadowRoot?.querySelector<HTMLElement>('.quick-log-section');
    if (!t || !section) return;
    const left = t.until - Date.now();
    if (left <= 0) {
      this._toast = null;
      return;
    }
    const hass = this._hass;
    showToast(section, {
      text: t.text,
      sub: t.sub,
      timeoutMs: left,
      onUndo: t.eventId && hass
        ? () => {
          this._toast = null;
          return deleteEvent(hass, t.eventId!)
            .then(() => this._fetchTimeline())
            .catch((err) => console.error('[pawsistant-card] undo failed:', err));
        }
        : undefined,
    });
  }

  /** Play the animation of a type, if the pet has one. */
  _playAction(type: string) {
    void this._picture.play(type, this._displayLabel(type, getMeta(type, this._registry().registry)),
      playsOf(this._config.animation_plays));
  }

  /* ── Success flash ─────────────────────────────────────────────────── */
  _showSuccessFlash(btn: HTMLButtonElement) {
    const originalHTML = btn.innerHTML;
    btn.innerHTML = `<span class="btn-emoji" aria-hidden="true">✓</span>`;
    btn.classList.add('success-flash');
    this._setTimeout(() => {
      btn.innerHTML = originalHTML;
      btn.classList.remove('success-flash');
    }, 600);
  }

  /* ── Menus (Food, Pee, Poop, Walk) ─────────────────────────────────── */
  _menuCard(): MenuCard {
    return {
      hass: this._hass!,
      dog: this._config.dog,
      pending: this._pending,
      timelineEntity: this._entities().timeline,
      rows: this._knownRows,
    };
  }

  /** Open the menu of a type. Save adds a pending entry, which the log shows at once. */
  _openMenu(btn: HTMLButtonElement, type: MenuType) {
    if (!this._hass) return;
    this._dismissForm();
    const meta = getMeta(type, this._registry().registry);
    const before = stockOf(this._hass, meta.supply);
    // The menu covers the picture: play the animation when it is saved and the menu is gone.
    let saved = false;
    let closed = false;
    const play = () => { if (saved && closed) this._playAction(type); };
    void openLogMenu(
      this._menuCard(),
      type,
      { label: this._displayLabel(type, meta), emoji: meta.emoji, returnFocus: btn },
      {
        onSaved: (eventId, entry) => {
          this._showSuccessFlash(btn);
          this._supplyToast(meta, type, before, eventId);
          // The animation of Sleep shows a pet that falls asleep: not for Woke up or Undo.
          saved = entry?.action !== 'woke' && entry?.action !== 'undo';
          play();
        },
      },
    ).then(() => {
      closed = true;
      play();
    });
  }

  /** Open the menu to change a saved entry of a log row. */
  async _openEditMenu(row: HTMLElement, btn: HTMLButtonElement, type: MenuType) {
    if (!this._hass) return;
    this._dismissForm();
    const meta = getMeta(type, this._registry().registry);
    const changed = await openEditMenu(this._menuCard(), type, rowDataOf(row), {
      label: this._displayLabel(type, meta),
      emoji: meta.emoji,
      returnFocus: btn,
    });
    if (changed) this._fetchTimeline();
  }

  /* ── Service calls ─────────────────────────────────────────────────── */
  _logEvent(eventType: string, extra: Record<string, unknown> = {}) {
    return logEvent(this._hass!, this._config.dog, eventType, extra);
  }

  /** Ask first, then delete 1 log entry. */
  _askDeleteEvent(eventId: string, btn: HTMLButtonElement) {
    const row = btn.closest<HTMLElement>('.event-row');
    const type = row?.dataset.type || '';
    const label = displayLabel(type, getMeta(type, this._registry().registry));
    confirmDestructive(
      eventDeleteText(label, row?.dataset.timestamp || '', row?.dataset.note || '', this._hass?.language),
      () => this._deleteEvent(eventId, btn),
    );
  }

  _deleteEvent(eventId: string, btn: HTMLButtonElement) {
    /* U7 — debounce via pending attr */
    if (btn) btn.dataset.pending = '1';
    deleteEvent(this._hass!, eventId).then(() => {
      if (btn) delete btn.dataset.pending;
      this._fetchTimeline();
    }).catch(err => {
      console.error('[pawsistant-card] delete_event failed:', err);
      if (btn) {
        delete btn.dataset.pending;
        /* U11 — flash error on delete failure */
        const row = btn.closest<HTMLElement>('.event-row');
        if (row) {
          row.style.background = 'color-mix(in srgb, var(--error-color, #ef5350) 15%, transparent)';
          this._setTimeout(() => { row.style.background = ''; }, 2000);
        }
      }
    });
  }

  getCardSize() { return 6; }
}

customElements.define('pawsistant-card', PawsistantCard);

/* ── Button card (single-button variant) ─────────────────────────────── */
import './button-card';
