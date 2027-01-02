/**
 * Pawsistant Card — the filter of the event log: a row of chips, All and 1 for each type.
 *
 * Both cards use it. Home Assistant does the filtering (`event_type` of
 * `pawsistant/get_events`), so a filter covers the whole history and not only the rows that
 * are loaded.
 */

import type { HomeAssistant, Registry } from './types';
import { getMeta } from './registry';
import { _escapeHTML, findEntitiesByDog, stateAttr } from './utils';
import { displayLabel } from './timeline-render';
import { T } from './i18n';

/**
 * The types to offer: the buttons of the pet in their order, then each other type that has
 * an event. A type that was deleted but still has events is not in the registry, and its
 * rows are under All.
 */
export function filterTypes(
  hass: HomeAssistant | null,
  dog: string,
  shown: string[],
  registry: Registry,
  timelineEntity?: string,
): string[] {
  const entity = timelineEntity || findEntitiesByDog(hass, dog).timeline;
  const logged = hass ? (stateAttr(hass, entity, 'last_event_ts') as Record<string, string> | null) || {} : {};
  const rest = Object.keys(registry).filter((t) => t in logged && !shown.includes(t));
  return [...shown.filter((t) => t in registry), ...rest];
}

function chipHTML(type: string, text: string, active: boolean): string {
  return `<button type="button" class="filter-chip" data-filter="${_escapeHTML(type)}" aria-pressed="${active}">${text}</button>`;
}

/** The chips. With fewer than 2 types there is nothing to filter, and the row is empty. */
export function filterHTML(types: string[], active: string | null, registry: Registry): string {
  if (types.length < 2) return '';
  return chipHTML('', _escapeHTML(T('filter.all')), active === null) + types.map((type) => {
    const meta = getMeta(type, registry);
    const label = _escapeHTML(displayLabel(type, meta));
    return chipHTML(type, `<span aria-hidden="true">${_escapeHTML(meta.emoji)}</span> ${label}`, active === type);
  }).join('');
}

/** Show which chip is active, with no redraw: the focus and the scroll position stay. */
export function markFilter(bar: Element | null | undefined, active: string | null): void {
  bar?.querySelectorAll<HTMLElement>('.filter-chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', String((chip.dataset.filter || null) === active));
  });
}

/** Call *pick* on a tap. A tap on the active type goes back to All. */
export function bindFilter(bar: Element | null | undefined, pick: (type: string | null) => void): void {
  bar?.addEventListener('click', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('.filter-chip');
    if (!chip) return;
    pick(chip.getAttribute('aria-pressed') === 'true' ? null : chip.dataset.filter || null);
  });
}

export const FILTER_CSS = `
  .timeline-filter {
    display: flex;
    gap: 6px;
    padding: 2px 16px 8px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .timeline-filter::-webkit-scrollbar { display: none; }
  .timeline-filter:empty { display: none; }
  .filter-chip {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--divider-color, #e0e0e0);
    border-radius: 18px;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 13px;
    white-space: nowrap;
    cursor: pointer;
  }
  .filter-chip[aria-pressed="true"] {
    background: var(--primary-color, #03a9f4);
    border-color: var(--primary-color, #03a9f4);
    color: var(--text-primary-color, #fff);
  }
  .filter-chip:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 2px; }
`;
