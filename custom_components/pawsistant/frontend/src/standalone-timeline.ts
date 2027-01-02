/**
 * Pawsistant Card — Standalone event log timeline
 *
 * Self-contained timeline (fetch, pagination, edit, delete) that renders
 * into any container. Follows the standalone-forms pattern — not tied to
 * a card instance. Used by the button card's event log popup.
 */

import type { HomeAssistant, Registry, TimelineEvent } from './types';
import type { PendingLog } from './pending';
import { askDiscard, mergePending } from './pending';
import { getMeta } from './registry';
import { deleteEvent } from './services';
import { buildEventRowsHTML, displayLabel, ensureTimelineStyles } from './timeline-render';
import { closeConfirm, confirmDestructive } from './confirm-dialog';
import { eventDeleteText } from './confirm-texts';
import { openEditForm } from './standalone-forms';
import { hasMenu } from './menu-logic';
import { openEditMenu, rowDataOf } from './menu-open';
import { bindFilter, filterHTML, filterTypes, markFilter } from './timeline-filter';
import { T } from './i18n';

export interface EventLogOptions {
  /** Scrollable list container (gets the .timeline-body content). */
  container: HTMLElement;
  /** Where the edit form renders (typically above the list). */
  formSlot: HTMLElement;
  hass: HomeAssistant;
  dogId: string;
  registry: Registry;
  weightUnit: 'kg' | 'lbs';
  pageSize?: number;
  /** Entries that wait for Home Assistant. They show as faded rows in the list. */
  pending?: PendingLog;
  /** The pet name. With it, an edit of Food, Pee, Poop or Walk opens the menu. */
  dog?: string;
  /** The Recent Timeline sensor of the pet, for the same-minute check of a menu. */
  timelineEntity?: string;
  /** Where the filter chips render. With no slot, the log has no filter. */
  filterSlot?: HTMLElement | null;
  /** The types of the buttons, which come first in the filter. */
  shownTypes?: string[];
}

export interface EventLogHandle {
  /** Re-fetch page 0 and re-render the list. */
  refresh: () => Promise<void>;
  /** Disconnect observers, clear timers, remove listeners and DOM. */
  cleanup: () => void;
}

interface EventsResult {
  events: TimelineEvent[];
  total: number;
}

export function createEventLog(opts: EventLogOptions): EventLogHandle {
  const { container, formSlot, hass, dogId, registry, weightUnit } = opts;
  const pageSize = opts.pageSize || 50;

  let events: TimelineEvent[] = [];
  let total = 0;
  let loading = false;
  let filter: string | null = null;
  /** Counts the loads of page 1, so the answer of an older load is dropped. */
  let load = 0;
  /** The rows that are known for the same-minute check of a menu, whatever the filter. */
  let knownRows: TimelineEvent[] = [];
  let lastDate: string | null = null;
  let disposed = false;
  let editing = false;
  let observer: IntersectionObserver | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];

  const rootNode = container.getRootNode();
  ensureTimelineStyles(rootNode instanceof ShadowRoot ? rootNode : document.head);

  function setTimer(fn: () => void, delay: number): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => {
      timers = timers.filter(t => t !== id);
      fn();
    }, delay);
    timers.push(id);
    return id;
  }

  async function fetchPage(offset: number): Promise<EventsResult | null> {
    if (!hass.connection) return null;
    try {
      return await hass.connection.sendMessagePromise({
        type: 'pawsistant/get_events',
        dog_id: dogId,
        offset,
        limit: pageSize,
        ...(filter ? { event_type: filter } : {}),
      }) as EventsResult;
    } catch (err) {
      console.warn('[pawsistant-button-card] Failed to fetch event log:', err);
      return null;
    }
  }

  function loadMoreLabel(): string {
    return T('timeline.load_more', { shown: events.length, total });
  }

  function renderList(): void {
    const waiting = (opts.pending?.entries ?? []).filter((e) => !filter || e.type === filter);
    const shown = mergePending(events, waiting, hass.config?.time_zone);
    if (shown.length === 0) {
      container.innerHTML = `<div class="empty">${T(filter ? 'timeline.empty_filter' : 'timeline.empty_no_events')}</div>`;
      return;
    }
    const built = buildEventRowsHTML(shown, registry, null);
    lastDate = built.lastDate;
    const loadMoreHTML = total > events.length
      ? `<button class="load-more-btn" id="pbc-load-more-btn">${loadMoreLabel()}</button>`
      : '';
    container.innerHTML = built.html + loadMoreHTML;
    setupObserver();
  }

  /** Keep the loaded rows for the same-minute check. A filter replaces only its type. */
  function keepKnownRows(): void {
    knownRows = filter ? [...knownRows.filter((r) => r.type !== filter), ...events] : events;
  }

  function setFilter(type: string | null): void {
    if (type === filter) return;
    filter = type;
    events = [];
    total = 0;
    loading = false;  // the running load is for the old filter: its answer is dropped
    markFilter(opts.filterSlot, filter);
    void refresh();
  }

  async function refresh(): Promise<void> {
    if (disposed || loading) return;
    loading = true;
    const mine = ++load;
    if (events.length === 0) {
      container.innerHTML = `<div class="empty">${T('timeline.loading')}</div>`;
    }
    const result = await fetchPage(0);
    if (disposed || mine !== load) return;
    loading = false;
    if (!result) {
      container.innerHTML = `<div class="empty">${T('timeline.empty_no_events')}</div>`;
      return;
    }
    events = result.events || [];
    total = result.total || 0;
    keepKnownRows();
    opts.pending?.dropSaved(events.map(e => e.event_id));
    renderList();
  }

  async function loadMore(): Promise<void> {
    if (disposed || loading || events.length >= total) return;
    loading = true;
    const mine = load;
    const btn = container.querySelector('#pbc-load-more-btn');
    if (btn) btn.textContent = T('timeline.loading_short');
    const result = await fetchPage(events.length);
    if (disposed || mine !== load) return;
    loading = false;
    if (!result) {
      if (btn) btn.textContent = loadMoreLabel();
      return;
    }
    const newEvents = result.events || [];
    events = [...events, ...newEvents];
    total = result.total || 0;
    keepKnownRows();
    if (newEvents.length > 0 && btn) {
      const built = buildEventRowsHTML(newEvents, registry, lastDate);
      lastDate = built.lastDate;
      btn.insertAdjacentHTML('beforebegin', built.html);
    }
    if (events.length >= total) {
      btn?.remove();
      if (observer) {
        observer.disconnect();
        observer = null;
      }
    } else if (btn) {
      btn.textContent = loadMoreLabel();
    }
  }

  function setupObserver(): void {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    // jsdom (unit tests) has no IntersectionObserver — click fallback still works
    if (typeof IntersectionObserver === 'undefined') return;
    const btn = container.querySelector('#pbc-load-more-btn');
    if (!btn) return;
    observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !loading) {
        loadMore();
      }
    }, { root: container, rootMargin: '100px' });
    observer.observe(btn);
  }

  function handleDelete(btn: HTMLButtonElement): void {
    const eventId = btn.dataset.id;
    if (!eventId) return;
    const row = btn.closest<HTMLElement>('.event-row');
    const type = row?.dataset.type || '';
    const label = displayLabel(type, getMeta(type, registry));
    confirmDestructive(
      eventDeleteText(label, row?.dataset.timestamp || '', row?.dataset.note || '', hass.language),
      () => deleteNow(btn, eventId),
    );
  }

  function deleteNow(btn: HTMLButtonElement, eventId: string): void {
    if (btn.dataset.pending) return;
    btn.dataset.pending = '1';
    deleteEvent(hass, eventId)
      .then(() => {
        delete btn.dataset.pending;
        refresh();
      })
      .catch(err => {
        console.error('[pawsistant-button-card] delete_event failed:', err);
        delete btn.dataset.pending;
        const row = btn.closest<HTMLElement>('.event-row');
        if (row) {
          row.style.background = 'color-mix(in srgb, var(--error-color, #ef5350) 15%, transparent)';
          setTimer(() => { row.style.background = ''; }, 2000);
        }
      });
  }

  async function handleEdit(btn: HTMLButtonElement): Promise<void> {
    if (editing) return;
    const row = btn.closest<HTMLElement>('.event-row');
    if (!row) return;
    const eventType = row.dataset.type || '';
    const eventId = row.dataset.id || '';
    if (!eventId) return;

    editing = true;
    if (hasMenu(eventType) && opts.dog && opts.pending) {
      const meta = getMeta(eventType, registry);
      const changed = await openEditMenu(
        { hass, dog: opts.dog, pending: opts.pending, timelineEntity: opts.timelineEntity, rows: knownRows },
        eventType,
        rowDataOf(row),
        { label: displayLabel(eventType, meta), emoji: meta.emoji, returnFocus: btn },
      );
      editing = false;
      if (!disposed && changed) refresh();
      return;
    }
    const result = await openEditForm({
      container: formSlot,
      hass,
      meta: getMeta(eventType, registry),
      eventType,
      eventId,
      timestamp: row.dataset.timestamp || undefined,
      note: row.dataset.note || undefined,
      value: row.dataset.value || undefined,
      displayUnit: weightUnit,
    });
    editing = false;
    if (disposed) return;
    if (result) {
      result.cleanup();
      refresh();
    }
  }

  function onContainerClick(e: Event): void {
    const target = e.target as HTMLElement;
    const loadBtn = target.closest('.load-more-btn');
    if (loadBtn) {
      loadMore();
      return;
    }
    const retryBtn = target.closest<HTMLButtonElement>('.retry-btn');
    if (retryBtn) {
      opts.pending?.retry(retryBtn.dataset.pendingId || '');
      return;
    }
    const discardBtn = target.closest<HTMLButtonElement>('.discard-btn');
    if (discardBtn) {
      if (opts.pending) {
        askDiscard(opts.pending, discardBtn.dataset.pendingId || '', (t) => displayLabel(t, getMeta(t, registry)), hass.language);
      }
      return;
    }
    const delBtn = target.closest<HTMLButtonElement>('.delete-btn');
    if (delBtn) {
      e.stopPropagation();
      handleDelete(delBtn);
      return;
    }
    const editBtn = target.closest<HTMLButtonElement>('.edit-btn');
    if (editBtn) {
      e.stopPropagation();
      handleEdit(editBtn);
    }
  }

  // One delegated listener survives row injection and refreshes
  container.addEventListener('click', onContainerClick);
  // Draw again when a pending row changes. Not while the first load runs.
  const stopPending = opts.pending?.subscribe(() => {
    if (!disposed && !loading) renderList();
  });

  function cleanup(): void {
    disposed = true;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    for (const id of timers) clearTimeout(id);
    timers = [];
    closeConfirm();
    container.removeEventListener('click', onContainerClick);
    stopPending?.();
    container.innerHTML = '';
    formSlot.innerHTML = '';
  }

  if (opts.filterSlot) {
    const types = filterTypes(hass, opts.dog || '', opts.shownTypes ?? [], registry, opts.timelineEntity);
    opts.filterSlot.innerHTML = filterHTML(types, null, registry);
    bindFilter(opts.filterSlot, setFilter);
  }

  // Initial fetch
  refresh();

  return { refresh, cleanup };
}
