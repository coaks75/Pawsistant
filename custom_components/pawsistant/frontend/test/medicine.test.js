/**
 * Pawsistant Card — the Medicine menu (medicine-logic.ts, and Medicine in menu-sheet.ts
 * and menu-open.ts).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  medicinesOf, checkName, cleanName, dueText, initialMedicineChoice, editMedicineChoice,
  isMedicineReady, pickMedicine, medicinePart, repeatText,
} from '../src/medicine-logic.js';
import { openMenu, closeMenu, SAVED_MS } from '../src/menu-sheet.js';
import { openLogMenu, openEditMenu } from '../src/menu-open.js';
import { checkEntry, entryOf, lastText, hasMenu, holdLogsAtOnce } from '../src/menu-logic.js';
import { eventDetail } from '../src/event-detail.js';
import { setLang } from '../src/i18n/index.js';

const NOW = new Date(2027, 0, 13, 9, 0);
const now = () => NOW;
// The card tests use the real clock: an edit needs a time in the past.
const PAST = new Date(2026, 5, 1, 9, 0).toISOString();
const o = { lang: 'en-US' };
const HEARTWORM = {
  id: 'm1', name: '3-in-1', repeat: 'monthly', nextDue: '2027-01-11', daysLeft: -2,
  lastDose: '2026-12-11T18:00:00-05:00',
};
const DROPS = { id: 'm2', name: 'Ear drops', repeat: 'weekly', nextDue: null, daysLeft: null, lastDose: null };

beforeEach(() => setLang('en'));
afterEach(() => {
  closeMenu();
  vi.useRealTimers();
});

/* ── Rules ─────────────────────────────────────────────────────────────── */

describe('medicine rules', () => {
  it('Medicine has a menu, and a hold opens it', () => {
    expect(hasMenu('medicine')).toBe(true);
    expect(holdLogsAtOnce('medicine')).toBe(false);
  });

  it('reads the medicines from the Medicine Next Due sensor of the pet', () => {
    const hass = { states: {
      'sensor.other': { state: '2027-01-01', attributes: { pawsistant_sensor: 'medicines', dog: 'Sam', medicines: [] } },
      'sensor.biscuit_medicine_next_due': { state: '2027-01-11', attributes: {
        pawsistant_sensor: 'medicines', dog: 'biscuit',
        medicines: [{ id: 'm1', name: '3-in-1', repeat: 'monthly', next_due: '2027-01-11', days_left: -2, last_dose: 'x' }, { name: 'no id' }],
      } },
    } };
    expect(medicinesOf(hass, 'Biscuit')).toEqual([
      { id: 'm1', name: '3-in-1', repeat: 'monthly', nextDue: '2027-01-11', daysLeft: -2, lastDose: 'x' },
    ]);
    // An older Home Assistant has no sensor.
    expect(medicinesOf({ states: {} }, 'Biscuit')).toBe(null);
  });

  it('a pet with 1 medicine has it picked; a pet with none opens the form', () => {
    expect(initialMedicineChoice([HEARTWORM], NOW)).toMatchObject({ medicineId: 'm1', adding: false });
    expect(initialMedicineChoice([HEARTWORM, DROPS], NOW)).toMatchObject({ medicineId: null, adding: false });
    expect(initialMedicineChoice([], NOW)).toMatchObject({ medicineId: null, adding: true });
  });

  it('a new medicine needs a name and a repeat', () => {
    const c = initialMedicineChoice([], NOW);
    expect(isMedicineReady(c)).toBe(false);
    c.newName = '  Flea   drops ';
    expect(isMedicineReady(c)).toBe(false);
    c.repeat = 'monthly';
    expect(isMedicineReady(c)).toBe(true);
    expect(medicinePart(c)).toEqual({ newMedicine: { name: 'Flea drops', repeat: 'monthly' } });
    pickMedicine(c, 'm1');
    expect(medicinePart(c)).toEqual({ medicineId: 'm1' });
  });

  it('checks a new name at once', () => {
    expect(cleanName('  a  b ')).toBe('a b');
    expect(checkName('3-IN-1', [HEARTWORM])).toBe('taken');
    expect(checkName('x'.repeat(41), [])).toBe('long');
    expect(checkName('Flea', [HEARTWORM])).toBe(null);
  });

  it('an edit can keep a dose with no medicine', () => {
    const c = editMedicineChoice({ iso: NOW.toISOString() });
    expect(isMedicineReady(c)).toBe(true);
    expect(entryOf('medicine', c)).toEqual({ iso: NOW.toISOString() });
  });

  it('doses of 2 medicines can be at the same minute', () => {
    const c = { time: NOW, medicineId: 'm1' };
    expect(checkEntry('medicine', c, entryOf('medicine', c), [NOW.toISOString()], NOW)).toBe(null);
    const late = { time: new Date(NOW.getTime() + 3_600_000), medicineId: 'm1' };
    expect(checkEntry('medicine', late, entryOf('medicine', late), [], NOW)).toBe('future');
  });

  it('due texts', () => {
    expect(dueText(HEARTWORM, o)).toBe('Overdue since Mon, Jan 11');
    expect(dueText({ ...HEARTWORM, daysLeft: 0 }, o)).toBe('Due today');
    expect(dueText({ ...HEARTWORM, daysLeft: 3, nextDue: '2027-01-16' }, o)).toBe('Due Sat, Jan 16');
    expect(dueText(DROPS, o)).toBe('No dose logged yet');
    expect(dueText({ ...DROPS, repeat: 'once', lastDose: 'x' }, o)).toBe('One time');
    expect(repeatText('monthly')).toBe('Every month (same day)');
  });

  it('the Last line and the row show the medicine', () => {
    expect(lastText('medicine', { iso: NOW.toISOString(), medicine: '3-in-1', created_by_name: 'Alex' }, o))
      .toBe('Wed 9:00 AM, 3-in-1, Alex');
    expect(eventDetail({ type: 'medicine', medicine: '3-in-1', created_by_name: 'Alex' })).toBe('3-in-1 · Alex');
  });
});

/* ── The sheet ─────────────────────────────────────────────────────────── */

const q = (sel) => document.querySelector('.pawsistant-menu-host').shadowRoot.querySelector(sel);
const qa = (sel) => document.querySelector('.pawsistant-menu-host').shadowRoot.querySelectorAll(sel);
const saveText = () => q('.save-text').textContent;
const pickMed = (val) => q(`[data-pick="med"][data-val="${val}"]`).click();
const flush = () => new Promise((r) => setTimeout(r, 0));

function open(medicines, extra = {}) {
  const save = vi.fn().mockResolvedValue(undefined);
  const done = openMenu({
    type: 'medicine', label: 'Medicine', emoji: '💊', lang: 'en-US', last: null, others: [],
    medicines, dogName: 'Biscuit', save, now, ...extra,
  });
  return { save, done };
}

function typeName(text) {
  const input = q('.med-name-input');
  input.value = text;
  input.dispatchEvent(new Event('input'));
}

describe('the Medicine menu', () => {
  it('lists the medicines with their due day, and saves the picked one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { save, done } = open([HEARTWORM, DROPS]);
    const names = [...qa('.med-name')].map((e) => e.textContent);
    expect(names).toEqual(['3-in-1', 'Ear drops']);
    expect(q('.med-due').textContent).toBe('Overdue since Mon, Jan 11');
    expect(q('.new-med').hidden).toBe(true);
    expect(q('.save').disabled).toBe(true);
    pickMed('m1');
    expect(saveText()).toBe('Save: 3-in-1 at Wed 9:00 AM');
    q('.save').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledWith({ iso: NOW.toISOString(), medicineId: 'm1' });
    await vi.advanceTimersByTimeAsync(SAVED_MS);
    expect(await done).toMatchObject({ medicineId: 'm1' });
  });

  it('a pet with no medicine opens the form of a new one', () => {
    const { save } = open([]);
    expect(q('.new-med').hidden).toBe(false);
    typeName('Flea drops');
    expect(q('.save').disabled).toBe(true);
    q('[data-pick="repeat"][data-val="monthly"]').click();
    expect(saveText()).toBe('Save: Flea drops at Wed 9:00 AM');
    q('.save').click();
    expect(save).toHaveBeenCalledWith({
      iso: NOW.toISOString(), newMedicine: { name: 'Flea drops', repeat: 'monthly' },
    });
  });

  it('a name that the pet has shows the reason and keeps Save grey', () => {
    open([HEARTWORM]);
    pickMed('+new');
    typeName('3-in-1');
    q('[data-pick="repeat"][data-val="weekly"]').click();
    expect(q('.error').textContent).toBe('Biscuit has a medicine with this name already.');
    expect(q('.save').disabled).toBe(true);
    typeName('3-in-1 chew');
    expect(q('.error').hidden).toBe(true);
    expect(q('.save').disabled).toBe(false);
  });

  it('escapes the names', () => {
    open([{ ...DROPS, name: '<img src=x onerror=alert(1)>' }]);
    expect(q('.med-name').textContent).toBe('<img src=x onerror=alert(1)>');
    expect(q('img')).toBe(null);
  });

  it('a medicine that was not added shows the reason and can be tried again', async () => {
    const { save } = open([]);
    save.mockRejectedValueOnce(new Error('Home Assistant said no.'));
    typeName('Flea drops');
    q('[data-pick="repeat"][data-val="monthly"]').click();
    q('.save').click();
    await flush();
    expect(q('.error').textContent).toBe('The medicine was not added. Home Assistant said no.');
    typeName('Flea drops 2');
    expect(q('.save').disabled).toBe(false);
  });
});

/* ── Saving from a card ────────────────────────────────────────────────── */

function fakeCard(medicines = [{ id: 'm1', name: '3-in-1', repeat: 'monthly' }]) {
  const callService = vi.fn().mockImplementation((domain, service) => Promise.resolve(
    service === 'add_medicine' ? { response: { medicine_id: 'new-id' } } : {},
  ));
  const add = vi.fn();
  return {
    card: {
      hass: {
        language: 'en-US',
        callService,
        states: {
          'sensor.biscuit_medicine_next_due': { state: 'unknown', attributes: {
            pawsistant_sensor: 'medicines', dog: 'Biscuit', medicines,
          } },
        },
      },
      dog: 'Biscuit',
      pending: { entries: [], add },
    },
    callService,
    add,
  };
}

describe('the Medicine menu of a card', () => {
  it('a dose goes through the pending log with the medicine', async () => {
    const { card, add, callService } = fakeCard();
    void openLogMenu(card, 'medicine', { label: 'Medicine', emoji: '💊' });
    q('.save').click();
    await flush();
    expect(callService).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ dog: 'Biscuit', type: 'medicine', medicineId: 'm1', medicineName: '3-in-1' }),
      expect.any(Object),
    );
  });

  it('a new medicine is added first, then the dose is saved with it', async () => {
    const { card, add, callService } = fakeCard([]);
    void openLogMenu(card, 'medicine', { label: 'Medicine', emoji: '💊' });
    typeName('Flea drops');
    q('[data-pick="repeat"][data-val="quarterly"]').click();
    q('.save').click();
    await flush();
    expect(callService).toHaveBeenCalledWith(
      'pawsistant', 'add_medicine', { dog: 'Biscuit', name: 'Flea drops', repeat: 'quarterly' }, undefined, true, true,
    );
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'medicine', medicineId: 'new-id', medicineName: 'Flea drops' }),
      expect.any(Object),
    );
  });

  it('an edit links an old dose to a medicine', async () => {
    const { card, callService } = fakeCard();
    void openEditMenu(card, 'medicine', { eventId: 'e1', iso: PAST }, { label: 'Medicine', emoji: '💊' });
    expect(q('.save').disabled).toBe(false);
    pickMed('m1');
    q('.save').click();
    await flush();
    expect(callService).toHaveBeenCalledWith('pawsistant', 'update_event', {
      event_id: 'e1', timestamp: PAST, medicine: 'm1',
    });
  });

  it('an edit of a dose of a removed medicine shows that medicine', () => {
    const { card } = fakeCard();
    void openEditMenu(card, 'medicine',
      { eventId: 'e1', iso: PAST, medicineId: 'old', medicine: 'Old pill' },
      { label: 'Medicine', emoji: '💊' });
    const names = [...qa('.med-name')].map((e) => e.textContent);
    expect(names).toEqual(['3-in-1', 'Old pill']);
    expect(q('[data-val="old"]').classList.contains('on')).toBe(true);
  });
});
