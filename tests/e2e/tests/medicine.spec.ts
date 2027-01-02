import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openDashboard, trackCardErrors } from './helpers';

/**
 * The Medicine menu, on the main card of the test dashboard (Medicine is a default
 * button). The sheet is on document.body in its own shadow root.
 */

const sheet = (page: Page) => page.locator('.pawsistant-menu-host .sheet');
const medicineButton = (page: Page) =>
  page.locator('pawsistant-card').first().locator('.log-btn[data-type="medicine"]');

async function medicines(page: Page): Promise<{ state: string; items: any[] }> {
  return page.evaluate(() => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const s = Object.values(hass.states as Record<string, any>).find(
      (st) => st.attributes.pawsistant_sensor === 'medicines' && st.attributes.dog === 'Testdog',
    );
    return s ? { state: s.state, items: s.attributes.medicines } : { state: 'missing', items: [] };
  });
}

test.describe('Pawsistant card — the Medicine menu', () => {
  test('adds a medicine with its schedule, then logs a dose of it', async ({ page }) => {
    const errors = trackCardErrors(page);
    await openDashboard(page);
    const name = `Flea drops ${Date.now() % 100000}`;

    await medicineButton(page).click();
    const menu = sheet(page);
    await expect(menu.locator('#pm-title')).toHaveText('Medicine');
    await menu.locator('[data-pick="med"][data-val="+new"]').click();
    await expect(menu.locator('.new-med')).toBeVisible();
    await menu.locator('.med-name-input').fill(name);
    await expect(menu.locator('.save')).toBeDisabled();
    await menu.locator('[data-pick="repeat"][data-val="monthly"]').click();
    await expect(menu.locator('.save')).toContainText(`Save: ${name} at`);
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });

    // The sensor lists the medicine, due in 1 month.
    await expect.poll(async () => (await medicines(page)).items.find((m) => m.name === name)?.next_due ?? null)
      .not.toBeNull();

    // The menu now lists it with its due day.
    await medicineButton(page).click();
    const chip = menu.locator('[data-pick="med"]').filter({ hasText: name });
    await expect(chip).toContainText('Due');
    await menu.locator('.close').click();
    await expect(menu).toHaveCount(0);

    // The log row shows the name.
    await expect(page.locator('pawsistant-card').first().locator('.event-row[data-type="medicine"]').first())
      .toHaveAttribute('data-medicine', name, { timeout: 10_000 });
    expect(errors, `card errors:\n${errors.join('\n')}`).toHaveLength(0);
  });

  test('a name that the pet has shows the reason', async ({ page }) => {
    await openDashboard(page);
    const name = `Ear drops ${Date.now() % 100000}`;
    await page.evaluate(async (name) => {
      const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
      await hass.callService('pawsistant', 'add_medicine', { dog: 'Testdog', name, repeat: 'weekly' }, undefined, false, true);
    }, name);
    await expect.poll(async () => (await medicines(page)).items.some((m) => m.name === name)).toBe(true);

    await medicineButton(page).click();
    const menu = sheet(page);
    await menu.locator('[data-pick="med"][data-val="+new"]').click();
    await menu.locator('.med-name-input').fill(name.toUpperCase());
    await menu.locator('[data-pick="repeat"][data-val="weekly"]').click();
    await expect(menu.locator('.error')).toContainText('Testdog has a medicine with this name already.');
    await expect(menu.locator('.save')).toBeDisabled();
    await menu.locator('.close').click();
  });
});
