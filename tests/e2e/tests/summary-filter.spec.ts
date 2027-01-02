import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openDashboard, openEventTypes, trackCardErrors } from './helpers';

/**
 * The summary at the top of the card, the filter of the timeline, and the place of the
 * event types panel (the edit dialog, and not the card).
 */

async function log(page: Page, data: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (payload) => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    await hass.callService('pawsistant', 'log_event', { dog: 'Testdog', ...payload });
  }, data);
}

const cardOf = (page: Page) => page.locator('pawsistant-card').first();
const row = (page: Page, key: string) => cardOf(page).locator(`.sum-row[data-key="${key}"] dd`);

test.describe('Pawsistant card — summary, filter and settings', () => {
  test('the summary follows a new entry with no reload', async ({ page }) => {
    const errors = trackCardErrors(page);
    await openDashboard(page);
    await log(page, { event_type: 'poop', quality: 'soft' });
    await expect(row(page, 'poop')).toHaveText('0m ago (soft)');
    const meals = async () => Number((await row(page, 'food').textContent())?.match(/(\d+) meal/)?.[1] ?? 0);
    await log(page, { event_type: 'food', value: 0.75 });
    await expect(row(page, 'food')).toContainText('meal');
    const before = await meals();
    await log(page, { event_type: 'food', value: 0.5 });
    await expect.poll(meals).toBe(before + 1);
    expect(errors, `card errors:\n${errors.join('\n')}`).toHaveLength(0);
  });

  test('a filter chip shows only its type, and All shows all', async ({ page }) => {
    await openDashboard(page);
    await log(page, { event_type: 'walk', value: 12 });
    await log(page, { event_type: 'pee' });
    await openDashboard(page);
    const card = cardOf(page);
    await expect(card.locator('.event-row[data-type="pee"]').first()).toBeVisible();

    await card.locator('.filter-chip[data-filter="walk"]').click();
    await expect(card.locator('.event-row:not([data-type="walk"])')).toHaveCount(0);
    await expect(card.locator('.event-row[data-type="walk"]').first()).toBeVisible();

    await card.locator('.filter-chip[data-filter=""]').click();
    await expect(card.locator('.event-row[data-type="pee"]').first()).toBeVisible();
  });

  test('the popup log of the button card has the filter', async ({ page }) => {
    await openDashboard(page);
    await log(page, { event_type: 'walk', value: 12 });
    await log(page, { event_type: 'pee' });
    await page.locator('#pbc-log-btn').first().click();
    const dialog = page.locator('.pbc-dialog');
    await expect(dialog.locator('.event-row[data-type="pee"]').first()).toBeVisible();
    await dialog.locator('.filter-chip[data-filter="walk"]').click();
    await expect(dialog.locator('.event-row:not([data-type="walk"])')).toHaveCount(0);
    await expect(dialog.locator('.event-row[data-type="walk"]').first()).toBeVisible();
  });

  test('the buttons change only in the edit dialog', async ({ page }) => {
    await openDashboard(page);
    await expect(cardOf(page).locator('.log-btn').first()).toBeVisible();
    await expect(cardOf(page).locator('#et-gear-btn')).toHaveCount(0);

    const panel = await openEventTypes(page);
    const toggle = (key: string) => panel.locator(`.event-type-row[data-et-key="${key}"] .et-visibility-toggle`);
    const box = (key: string) => panel.locator(`.et-visible-cb[data-et-key="${key}"]`);
    await expect(box('grooming')).not.toBeChecked();
    await toggle('grooming').click();
    await expect(box('grooming')).toBeChecked();
    // The preview in the dialog shows the new button.
    await expect(page.locator('hui-dialog-edit-card pawsistant-card .log-btn[data-type="grooming"]')).toBeVisible();

    await toggle('grooming').click();
    await expect(box('grooming')).not.toBeChecked();
    await expect(page.locator('hui-dialog-edit-card pawsistant-card .log-btn[data-type="grooming"]')).toHaveCount(0);
  });
});
