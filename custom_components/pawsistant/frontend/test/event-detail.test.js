/**
 * Pawsistant Card — the details of an event row (event-detail.ts) and the note span.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { eventDetail, showsNote, cupsAmount, durationText } from '../src/event-detail.js';
import { noteSpanHTML, buildEventRowsHTML } from '../src/timeline-render.js';
import { setLang } from '../src/i18n/index.js';

function ev(overrides = {}) {
  return {
    type: 'pee', event_id: 'e1', time: '7:05 AM', day: 'Thu', date: '12/31',
    iso: '2026-12-31T07:05:00-05:00', note: '', ...overrides,
  };
}

afterEach(() => setLang('en'));

describe('eventDetail', () => {
  it('shows the amount of food and the name when the note repeats them', () => {
    const row = ev({ type: 'food', value: 0.75, note: '3/4 cup, Alex', note_repeats: true, created_by_name: 'Alex' });
    expect(eventDetail(row)).toBe('¾ cup · Alex');
    expect(showsNote(row)).toBe(false);
  });

  it('uses the plural above 1 cup, and "Didn\'t eat" for 0', () => {
    expect(eventDetail(ev({ type: 'food', value: 1.25, note_repeats: true }))).toBe('1¼ cups');
    expect(eventDetail(ev({ type: 'food', value: 1, note_repeats: true }))).toBe('1 cup');
    expect(eventDetail(ev({ type: 'food', value: 0, note_repeats: true }))).toBe("Didn't eat");
  });

  it('shows the quality of a poop', () => {
    const row = ev({ type: 'poop', value: 3, quality: 'soft', created_by_name: 'Alex',
      note: 'Soft, Alex', note_repeats: true });
    expect(eventDetail(row)).toBe('Soft · Alex');
  });

  it('shows the kind and the length of a sleep', () => {
    expect(eventDetail(ev({ type: 'sleep', value: 150, sleep_kind: 'nap' }))).toBe('Nap, 2h 30m');
    expect(eventDetail(ev({ type: 'sleep', value: 45, sleep_kind: 'night' }))).toBe('Night sleep, 45m');
    expect(eventDetail(ev({ type: 'sleep', sleep_kind: 'nap' }))).toBe('Nap');
  });

  it('shows the minutes of a walk, with or without a note', () => {
    expect(eventDetail(ev({ type: 'walk', value: 30, note: '30 min', note_repeats: true }))).toBe('30 min');
    expect(eventDetail(ev({ type: 'walk', value: 30, note: 'Park' }))).toBe('30 min');
    expect(eventDetail(ev({ type: 'walk', value: 21, created_by_name: 'Alex' }))).toBe('21 min · Alex');
  });

  it('shows the cups of a food that has no note, as the menu logs it', () => {
    expect(eventDetail(ev({ type: 'food', value: 0.75 }))).toBe('¾ cup');
    expect(eventDetail(ev({ type: 'food', value: 0 }))).toBe("Didn't eat");
  });

  it('does not show the length of a sleep with no kind, or the value of another type', () => {
    expect(eventDetail(ev({ type: 'treat', value: 2 }))).toBe('');
    expect(eventDetail(ev({ type: 'sleep', value: 150 }))).toBe('');
  });

  it('ignores a field on the wrong type and unknown values', () => {
    expect(eventDetail(ev({ type: 'walk', quality: 'soft' }))).toBe('');
    expect(eventDetail(ev({ type: 'poop', quality: 'runny' }))).toBe('');
  });

  it('keeps a free-text note', () => {
    const row = ev({ type: 'pee', note: 'On the rug', created_by_name: 'Sam' });
    expect(eventDetail(row)).toBe('Sam');
    expect(showsNote(row)).toBe(true);
  });

  it('is translated', () => {
    setLang('de');
    expect(eventDetail(ev({ type: 'sleep', value: 150, sleep_kind: 'nap' }))).toBe('Nickerchen, 2 Std. 30 Min.');
    expect(eventDetail(ev({ type: 'poop', quality: 'diarrhea' }))).toBe('Durchfall');
  });
});

describe('helpers', () => {
  it('writes cups in quarters', () => {
    expect(cupsAmount(0.25)).toBe('¼');
    expect(cupsAmount(2)).toBe('2');
    expect(cupsAmount(3.75)).toBe('3¾');
    expect(cupsAmount(0.3)).toBeNull();
    expect(cupsAmount(0)).toBeNull();
  });

  it('writes durations', () => {
    expect(durationText(0)).toBe('0m');
    expect(durationText(60)).toBe('1h 0m');
    expect(durationText(556)).toBe('9h 16m');
  });
});

describe('noteSpanHTML', () => {
  it('is empty with no details and no note', () => {
    expect(noteSpanHTML(ev())).toBe('');
  });

  it('shows the details and the note', () => {
    const html = noteSpanHTML(ev({ note: 'On the rug', created_by_name: 'Sam' }));
    expect(html).toContain('<span class="event-detail">Sam</span> — On the rug');
    expect(html).toContain('title="Sam — On the rug"');
  });

  it('escapes the name and the note', () => {
    const html = noteSpanHTML(ev({ note: '<b>x</b>', created_by_name: '<img src=x>' }));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;img src=x&gt;');
  });

  it('keeps the note in data-note, so the edit form does not lose it', () => {
    const row = ev({ type: 'poop', value: 3, quality: 'soft', note: 'Soft, Alex',
      note_repeats: true, created_by_name: 'Alex' });
    const { html } = buildEventRowsHTML([row], {}, null);
    expect(html).toContain('data-note="Soft, Alex"');
    expect(html).toContain('<span class="event-detail">Soft · Alex</span></span>');
  });
});
