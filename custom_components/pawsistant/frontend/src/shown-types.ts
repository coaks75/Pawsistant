/**
 * Pawsistant Card — the event types that a pet shows as buttons, in order.
 *
 * Home Assistant stores them for each pet. The card config is the fallback.
 */

import type { HomeAssistant, PawsistantCardConfig, Registry } from './types';
import { DEFAULT_SHOWN_TYPES } from './registry';

/** The most buttons that a card shows. */
const MAX_BUTTONS = 12;

/** The shown types that Home Assistant stores for the pet, or null. */
function storedShownTypes(hass: HomeAssistant | null, dog: string | undefined): string[] | null {
  if (!hass || !dog) return null;
  const want = dog.toLowerCase();
  for (const state of Object.values(hass.states)) {
    const attrs = state.attributes || {};
    if (attrs.dog && attrs.dog.toLowerCase() === want && Array.isArray(attrs.shown_types)) {
      return attrs.shown_types;
    }
  }
  return null;
}

/** The shown types of the pet of a card. A type that no longer exists is left out. */
export function shownTypesOf(hass: HomeAssistant | null, config: PawsistantCardConfig, registry: Registry): string[] {
  const stored = storedShownTypes(hass, config.dog);
  const fromConfig = Array.isArray(config.shown_types) && config.shown_types.length > 0
    ? config.shown_types
    : DEFAULT_SHOWN_TYPES;
  const types = (stored?.length ? stored : fromConfig).filter((t) => t in registry);
  return types.slice(0, MAX_BUTTONS);
}
