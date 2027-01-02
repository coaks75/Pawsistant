/**
 * Pawsistant Card — change the order of the rows of a list with a handle.
 *
 * It uses pointer events, so a finger, a pen and a mouse all work. The drag and drop of the
 * browser does not start from a finger in most phone apps. The arrow keys move a row too.
 *
 * The rows change places during the drag, so the list shows the result before the release.
 */

export interface ReorderHooks {
  /** A drag starts or ends. Do not draw the list again in between. */
  onActive: (active: boolean) => void;
  /** The keys of all rows in the new order. Called only if the order changed. */
  onOrder: (keys: string[], moved: string) => void;
}

const ROW = '[data-et-key]';

function keysOf(list: HTMLElement): string[] {
  return [...list.children].map((row) => (row as HTMLElement).dataset.etKey || '');
}

/** Bind every handle in *list*. Each row is a direct child with a data-et-key. */
export function bindReorder(list: HTMLElement, handleSelector: string, hooks: ReorderHooks): void {
  list.querySelectorAll<HTMLElement>(handleSelector).forEach((handle) => {
    const row = handle.closest<HTMLElement>(ROW)!;
    const key = row.dataset.etKey!;

    handle.addEventListener('keydown', (e) => {
      const up = e.key === 'ArrowUp';
      const other = up ? row.previousElementSibling : e.key === 'ArrowDown' ? row.nextElementSibling : null;
      if (!other) return;
      e.preventDefault();
      if (up) row.after(other);
      else row.before(other);
      hooks.onOrder(keysOf(list), key);
    });

    // The edit dialog of a phone can be a sheet that closes on a swipe down.
    handle.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.stopPropagation();
      const before = keysOf(list);
      handle.setPointerCapture?.(e.pointerId);
      row.classList.add('et-dragging');
      hooks.onActive(true);

      const move = (m: PointerEvent) => {
        // Move the neighbor and not the row: a row that leaves the page loses the pointer.
        const prev = row.previousElementSibling;
        const next = row.nextElementSibling;
        const middle = (el: Element) => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        };
        if (prev && m.clientY < middle(prev)) row.after(prev);
        else if (next && m.clientY > middle(next)) row.before(next);
        else return;
        row.scrollIntoView?.({ block: 'nearest' });
      };
      const end = (done: PointerEvent) => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        row.classList.remove('et-dragging');
        const after = keysOf(list);
        const changed = after.join() !== before.join();
        if (changed && done.type === 'pointercancel') {
          before.forEach((k) => list.append([...list.children].find((r) => (r as HTMLElement).dataset.etKey === k)!));
        }
        hooks.onActive(false);
        if (changed && done.type === 'pointerup') hooks.onOrder(after, key);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  });
}
