/**
 * Pawsistant Card — the picture of the pet at the top of the card.
 *
 * It shows the Awake or the Asleep picture, as the Sleep State sensor says. After a log, it
 * plays the animation of that event type 1 time or more, then the first picture comes back.
 * Every picture is optional. With no picture, the card has no space for one.
 *
 * The element stays the same through the redraws of the card, so an animation that plays
 * does not stop or start again.
 */

import type { HomeAssistant } from './types';
import { sleepInfoOf } from './sleep-logic';
import { T } from './i18n';

export interface Picture {
  url: string;
  animated: boolean;
  /** The length of 1 loop. 0 for a still image. */
  ms: number;
  size: number;
}

/** An action shows for this time at least, and at most. */
export const PLAY_MIN_MS = 3000;
export const PLAY_MAX_MS = 30_000;
/** How many times an animation can play. The user sets it in the card. */
export const PLAYS_MAX = 5;
export const PLAYS_DEFAULT = 3;

/** The number of plays from the card config. A bad value gives the default. */
export function playsOf(value: unknown): number {
  const plays = Number(value);
  return Number.isInteger(plays) && plays >= 1 && plays <= PLAYS_MAX ? plays : PLAYS_DEFAULT;
}

/** The pictures of a pet by slot, or null when Home Assistant has an older Pawsistant. */
export function picturesOf(hass: HomeAssistant | null | undefined, dog: string): Record<string, Picture> | null {
  const want = (dog || '').toLowerCase();
  for (const state of Object.values(hass?.states ?? {})) {
    const a = state.attributes || {};
    if (a.pawsistant_sensor !== 'sleep_state' || typeof a.dog !== 'string') continue;
    if (a.dog.toLowerCase() === want) return a.pictures ?? null;
  }
  return null;
}

/**
 * The time to show an action: *plays* loops, and more if that is less than 3 seconds. Only
 * whole loops count, so a long animation plays fewer times in the 30 seconds that it has.
 */
export function playTime(pic: Picture, plays = PLAYS_DEFAULT): number {
  if (!pic.animated || pic.ms <= 0) return PLAY_MIN_MS;
  const wanted = Math.max(plays, Math.ceil(PLAY_MIN_MS / pic.ms));
  const loops = Math.min(wanted, Math.floor(PLAY_MAX_MS / pic.ms));
  return loops ? loops * pic.ms : PLAY_MAX_MS;
}

export class DogPicture {
  readonly el: HTMLDivElement = document.createElement('div');
  private hass: HomeAssistant | null = null;
  private dog = '';
  private shownUrl = '';
  /** The event type that plays now, and its blob address. */
  private playing: string | null = null;
  private blobUrl: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Counts the plays, so a file that loads late does not replace a newer one. */
  private turn = 0;

  constructor() {
    this.el.className = 'dog-picture';
    this.el.hidden = true;
  }

  update(hass: HomeAssistant, dog: string): void {
    if (dog !== this.dog) this.stop();
    this.hass = hass;
    this.dog = dog;
    if (!this.playing) this.showBase();
  }

  /** Play the animation of an event type, if the pet has one. */
  async play(type: string, label: string, plays?: number): Promise<void> {
    const pic = picturesOf(this.hass, this.dog)?.[`action_${type}`];
    if (!pic) return;
    const turn = ++this.turn;
    // A new blob address starts the animation at its first frame. The address of the file
    // would continue a loop that the browser has in memory.
    let url: string;
    const img = new Image();
    try {
      const response = await fetch(pic.url);
      if (!response.ok) return;
      url = URL.createObjectURL(await response.blob());
      img.src = url;
      await img.decode?.();
    } catch {
      return; // The log is saved. A picture that does not load is not worth a message.
    }
    if (turn !== this.turn) {
      URL.revokeObjectURL(url);
      return;
    }
    this.clear();
    this.playing = type;
    this.blobUrl = url;
    // Keep the height, so the buttons below do not move under a finger.
    if (this.shownUrl) {
      this.el.style.height = `${this.el.offsetHeight}px`;
      this.el.classList.add('fixed');
    }
    this.draw(img, label);
    this.timer = setTimeout(() => this.stop(), playTime(pic, plays));
  }

  /** Go back to the Awake or Asleep picture now. */
  stop(): void {
    this.turn++;
    this.clear();
    this.el.style.height = '';
    this.el.classList.remove('fixed');
    this.shownUrl = '';
    this.showBase();
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = null;
    this.playing = null;
  }

  private showBase(): void {
    const asleep = !!sleepInfoOf(this.hass, this.dog)?.asleep;
    const pic = picturesOf(this.hass, this.dog)?.[asleep ? 'asleep' : 'awake'];
    if (!pic) {
      this.shownUrl = '';
      this.el.hidden = true;
      this.el.replaceChildren();
      return;
    }
    if (pic.url === this.shownUrl) return;
    this.shownUrl = pic.url;
    const img = new Image();
    img.src = pic.url;
    this.draw(img, T(asleep ? 'pictures.alt_asleep' : 'pictures.alt_awake', { name: this.dog }));
  }

  private draw(img: HTMLImageElement, alt: string): void {
    img.alt = alt;
    this.el.replaceChildren(img);
    this.el.hidden = false;
  }
}

export const PICTURE_CSS = `
  .dog-picture {
    display: flex;
    justify-content: center;
    align-items: center;
    box-sizing: border-box;
    padding: 12px 16px 4px;
  }
  .dog-picture[hidden] { display: none; }
  .dog-picture img { display: block; max-width: 100%; max-height: 200px; object-fit: contain; }
  .dog-picture.fixed img { max-height: 100%; }
`;
