/**
 * Pawsistant Card — shared form fields
 *
 * The main card (forms.ts) and the button card (standalone-forms.ts) show the same
 * fields. Build each field here, once, so a change reaches every form. The caller gives
 * the element id, because the two cards use different id prefixes.
 */

import { T } from './i18n';
import { _escapeHTML } from './utils';

/** The note input. Every form has one. */
export function noteFieldHTML(id: string, note = ''): string {
  return `
      <div class="form-field">
        <label class="form-label" for="${id}">${T('form.note_optional')}</label>
        <input type="text" id="${id}" placeholder="${_escapeHTML(T('form.note_placeholder'))}" value="${_escapeHTML(note)}" />
      </div>`;
}

/** Read a text input and trim it. */
export function readTrimmed(root: ParentNode, selector: string): string {
  return root.querySelector<HTMLInputElement>(selector)!.value.trim();
}
