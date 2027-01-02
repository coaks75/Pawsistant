import { test, expect, Page } from '@playwright/test';
import { openDashboard, trackCardErrors } from './helpers';

/**
 * Every event type has a note, weight included. Check the Weight menu for a
 * new entry and for an edit on the main card, and for a new entry on the button card, at desktop and phone width.
 */
const VIEWPORTS = [
  { name: 'desktop', size: { width: 1280, height: 900 } },
  { name: 'phone', size: { width: 390, height: 844 } },
];

const sheet = (page: Page) => page.locator('.pawsistant-menu-host .sheet');

/** Open the date input, check that it fits in the menu, and set the time. */
async function setTime(page: Page, value: string): Promise<void> {
  const input = sheet(page).locator('.time-input');
  await sheet(page).locator('.main-time').click();
  const [box, frame] = [(await input.boundingBox())!, (await sheet(page).boundingBox())!];
  expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
  await input.fill(value);
  await input.dispatchEvent('change');
}

/** A minute of its own: the menu refuses 2 weights in the same minute. */
function pastMinute(): string {
  const d = new Date(Date.now() - (30 + Math.floor(Math.random() * 600)) * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function save(page: Page): Promise<void> {
  await sheet(page).locator('.save').click();
  await expect(sheet(page)).toHaveCount(0, { timeout: 10_000 });
}

async function weightEvents(page: Page, note: string): Promise<Array<{ note?: string; value?: number }>> {
  return page.evaluate(async (n) => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const res = await hass.callService('pawsistant', 'list_events', { dog: 'Testdog', days: 10 }, undefined, false, true);
    return ((res.response?.events ?? []) as Array<{ type?: string; event_type?: string; note?: string }>)
      .filter((e) => (e.type ?? e.event_type) === 'weight' && e.note === n) as Array<{ note?: string; value?: number }>;
  }, note);
}

for (const vp of VIEWPORTS) {
  test.describe(`weight note — ${vp.name}`, () => {
    test.use({ viewport: vp.size });

    test('the Weight menu of the main card has a note, and an edit keeps it', async ({ page }) => {
      const errors = trackCardErrors(page);
      const note = `wn-main-${vp.name}-${Date.now()}`;
      await openDashboard(page);
      const card = page.locator('pawsistant-card').first();

      await card.locator('.log-btn[data-type="weight"]').click();
      await sheet(page).locator('.weight-input').fill('31.5');
      await sheet(page).locator('.note-input').fill(note);
      await setTime(page, pastMinute());
      await save(page);
      await expect.poll(async () => (await weightEvents(page, note)).length).toBe(1);

      // Edit: the note is filled in, and a change to the value keeps it.
      const row = card.locator(`.event-row[data-type="weight"][data-note="${note}"]`);
      await expect(row).toHaveCount(1, { timeout: 20_000 });
      await row.hover();
      await row.locator('.edit-btn').click();
      await expect(sheet(page).locator('.note-input')).toHaveValue(note);
      await sheet(page).locator('.weight-input').fill('32');
      await save(page);
      await expect.poll(async () => (await weightEvents(page, note))[0]?.value).toBe(32);
      expect(errors).toEqual([]);
    });

    test('a weight can have an older date, and an edit can change it', async ({ page }) => {
      const note = `wn-date-${vp.name}-${Date.now()}`;
      // A random minute, so a second run does not hit the same-minute rule.
      const minute = String(Math.floor(Math.random() * 60)).padStart(2, '0');
      const daysAgo = (days: number) => {
        const d = new Date(Date.now() - days * 86_400_000);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:${minute}`;
      };
      const saved = async () => {
        const [e] = (await weightEvents(page, note)) as Array<{ timestamp?: string }>;
        return e?.timestamp ? new Date(e.timestamp).getTime() : 0;
      };
      await openDashboard(page);
      const card = page.locator('pawsistant-card').first();
      await card.locator('.log-btn[data-type="weight"]').click();
      await sheet(page).locator('.weight-input').fill('29.5');
      await setTime(page, daysAgo(6));
      await sheet(page).locator('.note-input').fill(note);
      await save(page);
      await expect.poll(saved).toBe(new Date(daysAgo(6)).getTime());

      await card.locator('.filter-chip, .timeline-filter button').filter({ hasText: 'Weight' }).first().click();
      const row = card.locator(`.event-row[data-type="weight"][data-note="${note}"]`);
      await expect(row).toHaveCount(1, { timeout: 20_000 });
      await row.hover();
      await row.locator('.edit-btn').click();
      await expect(sheet(page).locator('.save')).toContainText('Save changes: 29.5 lbs');
      await setTime(page, daysAgo(4));
      await save(page);
      await expect.poll(saved).toBe(new Date(daysAgo(4)).getTime());
    });

    test('the Weight menu of the button card has a note', async ({ page }) => {
      const errors = trackCardErrors(page);
      const note = `wn-button-${vp.name}-${Date.now()}`;
      await openDashboard(page);
      const bcard = page.locator('pawsistant-button-card').first();
      await bcard.scrollIntoViewIfNeeded();

      await bcard.locator('.log-btn:has-text("Weight")').first().click();
      await sheet(page).locator('.weight-input').fill('33');
      await sheet(page).locator('.note-input').fill(note);
      await setTime(page, pastMinute());
      await save(page);
      await expect.poll(async () => (await weightEvents(page, note)).length).toBe(1);
      expect(errors).toEqual([]);
    });
  });
}
