/**
 * Pawsistant Card — no redraw while a finger is on a button.
 *
 * A redraw replaces the buttons. If that happens between the press and the release, the
 * browser sends no click, and the tap does nothing. So a card asks the guard first. During a
 * press, the guard keeps the redraw and runs it just after the release.
 */

/** A release that never arrives must not stop the card: give up after this time. */
export const PRESS_MAX_MS = 3000;

export class PressGuard {
  private pressed = false;
  private late: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(root: ShadowRoot) {
    root.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest?.('button')) this.start();
    });
  }

  /** True during a press. Then *redraw* runs after the release, and only the last one. */
  defer(redraw: () => void): boolean {
    if (this.pressed) this.late = redraw;
    return this.pressed;
  }

  /** Forget the press and the kept redraw: the card leaves the page. */
  reset(): void {
    this.stop();
    this.late = null;
  }

  private start(): void {
    this.stop();
    this.pressed = true;
    // On the window: the finger can leave the card before the release.
    window.addEventListener('pointerup', this.release, true);
    window.addEventListener('pointercancel', this.release, true);
    this.timer = setTimeout(() => this.finish(), PRESS_MAX_MS);
  }

  /** The click comes just after the release, so wait for it. */
  private release = (): void => {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(), 0);
  };

  private finish(): void {
    this.stop();
    const redraw = this.late;
    this.late = null;
    redraw?.();
  }

  private stop(): void {
    this.pressed = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    window.removeEventListener('pointerup', this.release, true);
    window.removeEventListener('pointercancel', this.release, true);
  }
}
