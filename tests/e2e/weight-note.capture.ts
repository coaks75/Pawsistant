/**
 * One-off screenshot capture for PR documentation — not part of the e2e suite.
 *   npx playwright test --config=weight-note.config.ts
 */
import { test, expect } from '@playwright/test';
import { openDashboard } from './tests/helpers';
import { docShot, type DocShotOptions } from './shots';
import type { Page, Locator } from '@playwright/test';

/* The card can re-render while the timeline refreshes, so clip the page to the form box. */
async function formFrame(page: Page, loc: Locator): Promise<DocShotOptions> {
  await page.waitForTimeout(250);
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  if (!box) throw new Error('form has no box');
  return { fullPage: true, clip: { x: box.x, y: box.y + (await page.evaluate(() => window.scrollY)), width: box.width, height: box.height } };
}

const VIEWS = [
  { name: 'desktop', size: { width: 1280, height: 900 } },
  { name: 'phone', size: { width: 390, height: 844 } },
];

for (const v of VIEWS) {
  test(`capture weight note forms (${v.name})`, async ({ page }) => {
    const note = "After dinner";
    await page.setViewportSize(v.size);
    await openDashboard(page);
    const card = page.locator('pawsistant-card').first();
    const sheet = page.locator('.pawsistant-menu-host .sheet');

    await card.locator('.log-btn[data-type="weight"]').click();
    await sheet.locator('.weight-input').fill('31.5');
    await sheet.locator('.note-input').fill(note);
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(500);
    const desktop = v.name === 'desktop';
    await docShot(page, desktop ? 'weight-note-add-desktop' : 'weight-note-add-phone', await formFrame(page, sheet));
    await sheet.locator('.save').click();
    // The form closes after the save; wait for that so it cannot close on the edit form.
    await expect(sheet).toHaveCount(0, { timeout: 20_000 });

    const row = card.locator(`.event-row[data-type="weight"][data-note="${note}"]`).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.hover();
    await row.locator('.edit-btn').click();
    await expect(sheet.locator('.note-input')).toHaveValue(note);
    await page.waitForTimeout(500);
    await docShot(page, desktop ? 'weight-note-edit-desktop' : 'weight-note-edit-phone', await formFrame(page, sheet));
  });
}
