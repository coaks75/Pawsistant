/**
 * Pawsistant — shared form fields (form-fields.ts)
 */
import { describe, it, expect } from 'vitest';
import { noteFieldHTML, readTrimmed } from '../src/form-fields.js';

function mount(html) {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
}

describe('noteFieldHTML', () => {
  it('uses the given id and escapes the saved note', () => {
    const el = mount(noteFieldHTML('my-note', 'a "quoted" <b>note</b>'));
    const input = el.querySelector('#my-note');
    expect(input.value).toBe('a "quoted" <b>note</b>');
    expect(el.querySelector('label').getAttribute('for')).toBe('my-note');
    expect(el.querySelector('b')).toBeNull();
  });

  it('is empty by default', () => {
    expect(mount(noteFieldHTML('n')).querySelector('#n').value).toBe('');
  });
});

describe('readTrimmed', () => {
  it('trims the input value', () => {
    const el = mount(noteFieldHTML('n'));
    el.querySelector('#n').value = '  hi  ';
    expect(readTrimmed(el, '#n')).toBe('hi');
  });
});
