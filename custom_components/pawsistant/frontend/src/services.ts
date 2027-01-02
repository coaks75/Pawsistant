/**
 * Pawsistant Card — Service call wrappers
 */

import type { HomeAssistant } from './types';

export function logEvent(hass: HomeAssistant, dog: string, eventType: string, extra: Record<string, unknown> = {}): Promise<unknown> {
  return hass.callService('pawsistant', 'log_event', {
    dog,
    event_type: eventType,
    ...extra,
  });
}

/**
 * Log an event and return its id, so a toast can offer Undo. Returns null when the
 * backend is older and answers with no id.
 */
export async function logEventWithId(
  hass: HomeAssistant,
  dog: string,
  eventType: string,
  extra: Record<string, unknown> = {},
): Promise<string | null> {
  const result = (await hass.callService(
    'pawsistant',
    'log_event',
    { dog, event_type: eventType, ...extra },
    undefined,
    true,
    true,
  )) as { response?: { event_id?: string } } | undefined;
  return result?.response?.event_id ?? null;
}

/** Set an event type's supply count, reorder point, unit or pack size. */
export function updateSupply(hass: HomeAssistant, payload: Record<string, unknown>): Promise<unknown> {
  return hass.callService('pawsistant', 'update_supply', payload);
}

export function deleteEvent(hass: HomeAssistant, eventId: string): Promise<unknown> {
  return hass.callService('pawsistant', 'delete_event', {
    event_id: eventId,
  });
}

export function updateEvent(
  hass: HomeAssistant,
  eventId: string,
  opts: {
    timestamp?: string; note?: string; value?: number | string | null; quality?: string;
    sleep_kind?: string;
  } = {},
): Promise<unknown> {
  const data: Record<string, unknown> = { event_id: eventId };
  if (opts.timestamp !== undefined) data.timestamp = opts.timestamp;
  if (opts.note !== undefined) data.note = opts.note;
  if (opts.value !== undefined) data.value = opts.value;
  if (opts.quality !== undefined) data.quality = opts.quality;
  if (opts.sleep_kind !== undefined) data.sleep_kind = opts.sleep_kind;
  return hass.callService('pawsistant', 'update_event', data);
}

/** Mark a pet asleep at *timestamp*. A sleep in progress gets the new start. */
export function startSleep(hass: HomeAssistant, dog: string, timestamp: string): Promise<unknown> {
  return hass.callService('pawsistant', 'start_sleep', { dog, timestamp });
}

/** Wake a pet up at *timestamp*: Home Assistant logs 1 sleep event. */
export function endSleep(hass: HomeAssistant, dog: string, timestamp: string): Promise<unknown> {
  return hass.callService('pawsistant', 'end_sleep', { dog, timestamp });
}

/** Clear a sleep in progress with no log. */
export function cancelSleep(hass: HomeAssistant, dog: string): Promise<unknown> {
  return hass.callService('pawsistant', 'cancel_sleep', { dog });
}

export function setShownTypes(hass: HomeAssistant, dog: string, shownTypes: string[]): Promise<unknown> {
  return hass.callService('pawsistant', 'set_shown_types', {
    dog,
    shown_types: shownTypes,
  });
}

export function addEventType(hass: HomeAssistant, payload: Record<string, unknown>): Promise<unknown> {
  return hass.callService('pawsistant', 'add_event_type', payload);
}

export function updateEventType(hass: HomeAssistant, payload: Record<string, unknown>): Promise<unknown> {
  return hass.callService('pawsistant', 'update_event_type', payload);
}

export function deleteEventType(hass: HomeAssistant, eventType: string): Promise<unknown> {
  return hass.callService('pawsistant', 'delete_event_type', { event_type: eventType });
}