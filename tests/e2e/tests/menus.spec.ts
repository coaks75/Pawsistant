import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openDashboard, trackCardErrors } from './helpers';

/**
 * The menus of Food, Pee, Poop and Walk. The sheet is on document.body in its own
 * shadow root; Playwright's CSS locators go into open shadow roots.
 */

const sheet = (page: Page) => page.locator('.pawsistant-menu-host .sheet');

/**
 * Each saving test uses its own time, so 2 tests do not save a poop in the same minute
 * (the menu refuses that).
 */
async function setMinutesAgo(page: Page, minutes: number): Promise<Date> {
  const d = new Date(Date.now() - minutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  await sheet(page).locator('.time').click();
  await sheet(page).locator('.time-input').fill(value);
  await sheet(page).locator('.time-input').dispatchEvent('change');
  return d;
}

async function holdOn(page: Page, btn: Locator): Promise<void> {
  await btn.hover(); // Waits until the page stops moving after the load.
  const box = (await btn.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

async function poopsOnServer(page: Page): Promise<Array<{ quality?: string; value?: number; timestamp: string }>> {
  return page.evaluate(async () => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const res = await hass.callService(
      'pawsistant', 'list_events', { dog: 'Testdog', event_type: 'poop', days: 1 }, undefined, false, true,
    );
    return res.response?.events ?? [];
  });
}

test.describe('Pawsistant card — menus', () => {
  test('a tap on Poop opens the menu; Save waits for a choice, then saves it', async ({ page }) => {
    const errors = trackCardErrors(page);
    await openDashboard(page);
    const card = page.locator('pawsistant-card').first();
    const before = (await poopsOnServer(page)).length;

    await card.locator('.log-btn[data-type="poop"]').click();
    const menu = sheet(page);
    await expect(menu).toBeVisible();
    await expect(menu.locator('#pm-title')).toHaveText('Poop');
    await expect(menu.locator('.save')).toBeDisabled();
    await expect(menu.locator('.save')).toContainText('Pick one above to save');

    // A random past minute, so a retry does not hit the same-minute rule.
    await setMinutesAgo(page, 20 + Math.floor(Math.random() * 180));
    await menu.locator('[data-pick="quality"][data-val="soft"]').click();
    await expect(menu.locator('.save')).toBeEnabled();
    await expect(menu.locator('.save')).toContainText('Save: Soft at');
    await menu.locator('.save').click();
    await expect(menu.locator('.save')).toContainText('Saved ✓ Soft at');
    await expect(menu).toHaveCount(0, { timeout: 5000 });

    const after = await poopsOnServer(page);
    expect(after).toHaveLength(before + 1);
    expect(after.some((e) => e.quality === 'soft' && e.value === 3)).toBe(true);

    // The log shows the new row with its details.
    await expect(card.locator('#timeline-body .event-row[data-type="poop"]', { hasText: 'Soft' }).first()).toBeVisible();
    expect(errors, `card errors:\n${errors.join('\n')}`).toHaveLength(0);
  });

  test('closing the menu saves nothing', async ({ page }) => {
    await openDashboard(page);
    const card = page.locator('pawsistant-card').first();
    const before = (await poopsOnServer(page)).length;
    await card.locator('.log-btn[data-type="poop"]').click();
    await sheet(page).locator('[data-pick="quality"][data-val="firm"]').click();
    await sheet(page).locator('.close').click();
    await expect(sheet(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await poopsOnServer(page)).toHaveLength(before);
  });

  test('a hold on Poop opens the menu too, and the same minute is refused', async ({ page }) => {
    await openDashboard(page);
    const card = page.locator('pawsistant-card').first();
    await holdOn(page, card.locator('.log-btn[data-type="poop"]'));
    const menu = sheet(page);
    await expect(menu).toBeVisible();
    const ago = 201 + Math.floor(Math.random() * 200);
    await setMinutesAgo(page, ago);
    await menu.locator('[data-pick="quality"][data-val="normal"]').click();
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });

    // A second poop in the same minute shows the reason and saves nothing.
    await card.locator('.log-btn[data-type="poop"]').click();
    await setMinutesAgo(page, ago);
    await menu.locator('[data-pick="quality"][data-val="normal"]').click();
    await menu.locator('.save').click();
    await expect(menu.locator('.error')).toContainText('already logged');
    await menu.locator('.close').click();
  });

  test('the edit button of a Poop row opens the edit menu and changes the quality', async ({ page }) => {
    await openDashboard(page);
    const card = page.locator('pawsistant-card').first();
    await card.locator('.log-btn[data-type="poop"]').click();
    await setMinutesAgo(page, 1);
    await sheet(page).locator('[data-pick="quality"][data-val="soft"]').click();
    await sheet(page).locator('.save').click();
    await expect(sheet(page)).toHaveCount(0, { timeout: 5000 });

    // The newest poop row is the one just saved (1 minute ago).
    const row = card.locator('#timeline-body .event-row[data-type="poop"]').first();
    await row.hover();
    await row.locator('.edit-btn').click();
    const menu = sheet(page);
    await expect(menu.locator('#pm-title')).toHaveText('Edit Poop');
    await expect(menu.locator('[data-val="soft"]')).toHaveAttribute('aria-pressed', 'true');
    await menu.locator('[data-pick="quality"][data-val="diarrhea"]').click();
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });
    await expect.poll(async () => (await poopsOnServer(page)).some((e) => e.quality === 'diarrhea' && e.value === 4)).toBe(true);
  });

  test('the button card opens the same menu', async ({ page }) => {
    await openDashboard(page);
    const bcard = page.locator('pawsistant-button-card').first();
    await bcard.locator('.log-btn').filter({ hasText: 'Poop' }).first().click();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator('#pm-title')).toHaveText('Poop');
    await sheet(page).locator('.close').click();
  });
});

test('a tap stays a tap when new data arrives while the finger is down', async ({ page }) => {
  // A hold on Pee logs at once. A lost release must not turn a tap into a hold.
  await openDashboard(page);
  const card = page.locator('pawsistant-card').first();
  const btn = card.locator('.log-btn[data-type="pee"]');
  await btn.hover();
  await page.mouse.down();
  await card.evaluate((el) => (el as unknown as { _render: () => void })._render());
  await page.mouse.up();
  await page.waitForTimeout(700); // Longer than a hold.
  await expect(sheet(page)).toBeVisible();
  await expect(card.locator('#timeline-body .event-row[data-pending-id]')).toHaveCount(0);
});
