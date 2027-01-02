/**
 * Pawsistant Card — Event binding
 *
 * bindEvents wires up all DOM listeners after each render.
 * Using import type avoids a circular runtime dependency.
 */

import type { PawsistantCard } from './index';
import { askDiscard } from './pending';
import { getMeta } from './registry';
import { displayLabel } from './timeline-render';
import { setupLongPress } from './interactions';
import { hasMenu, holdLogsAtOnce } from './menu-logic';
import { openBackdateForm, openWeightForm, openEditForm, closeForm } from './forms';

interface LongPressBtn extends HTMLButtonElement {
  _longPressCleanup?: () => void;
}

/** Wire the buttons of the log rows (edit, delete, Retry, Discard). Used on each draw of the log. */
export function bindTimelineButtons(card: PawsistantCard, root: ParentNode): void {
  /* A delete asks first, in the shared dialog. */
  root.querySelectorAll<HTMLButtonElement>('.delete-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const eventId = btn.dataset.id;
      if (!eventId) return;
      card._askDeleteEvent(eventId, btn);
    });
  });

  /* Edit button on event rows */
  root.querySelectorAll<HTMLButtonElement>('.edit-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const row = btn.closest<HTMLElement>('.event-row');
      if (!row) return;
      const eventType = row.dataset.type;
      const timestamp = row.dataset.timestamp;
      const note = row.dataset.note;
      const value = row.dataset.value;
      const eventId = row.dataset.id;
      if (hasMenu(eventType) && eventId) {
        void card._openEditMenu(row, btn, eventType);
        return;
      }
      openEditForm(card, eventType, timestamp, note, value, eventId);
    });
  });

  /* Pending rows */
  root.querySelectorAll<HTMLButtonElement>('.retry-btn').forEach(btn => {
    btn.addEventListener('click', () => card._pending.retry(btn.dataset.pendingId || ''));
  });
  root.querySelectorAll<HTMLButtonElement>('.discard-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const reg = card._registry().registry;
      askDiscard(card._pending, btn.dataset.pendingId || '', (t) => displayLabel(t, getMeta(t, reg)), card._hass?.language);
    });
  });
}

export function bindEvents(card: PawsistantCard, root: ShadowRoot): void {

  root.querySelectorAll<LongPressBtn>('.log-btn').forEach(btn => {
    const isWeight = btn.dataset.weight === 'true';
    const hasLongPress = btn.dataset.longpress === 'true';

    if (isWeight) {
      btn.addEventListener('pointerdown', (e) => { e.preventDefault(); });
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        if (card._activeForm === 'weight') {
          closeForm(card);
        } else {
          openWeightForm(card, btn);
        }
      });
      /* U3 — keyboard: Enter opens form, Space = instant log (weight just opens form) */
      btn.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (card._activeForm === 'weight') {
            closeForm(card);
          } else {
            openWeightForm(card, btn);
          }
        }
      });
      return;
    }

    if (hasLongPress) {
      const cleanup = setupLongPress(btn, {
        onLongPress: (b) => {
          const type = b.dataset.type || '';
          // Food, Poop and Walk need a choice, so a hold opens the menu too.
          if (hasMenu(type) && !holdLogsAtOnce(type)) card._openMenu(b, type);
          else card._instantLog(b, type);
        },
        onTap: (b) => {
          const type = b.dataset.type;
          if (hasMenu(type)) {
            card._openMenu(b, type);
          } else if (card._activeForm === 'backdate' && card._activeType === type) {
            closeForm(card);
          } else {
            openBackdateForm(card, b, type);
          }
        },
      }, card._timers);
      // Store cleanup for future use if needed
      btn._longPressCleanup = cleanup;
      return;
    }

    // Fallback: simple click = menu, or the backdate form
    btn.addEventListener('click', () => {
      const type = btn.dataset.type;
      if (hasMenu(type)) card._openMenu(btn, type);
      else openBackdateForm(card, btn, type);
    });
  });

  bindTimelineButtons(card, root);

  /* Load more button — click is fallback, IntersectionObserver auto-triggers */
  const loadMoreBtn = root.querySelector('#load-more-btn');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      card._fetchTimeline(true);
    });
  }
}
