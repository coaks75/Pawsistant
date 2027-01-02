import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openDashboard, trackCardErrors } from './helpers';

/**
 * The Sleep menu, on the third card of the test dashboard (a button card with Sleep,
 * Food and Walk). The sheet is on document.body in its own shadow root.
 */

const sheet = (page: Page) => page.locator('.pawsistant-menu-host .sheet');
const sleepButton = (page: Page) =>
  page.locator('pawsistant-button-card').nth(1).locator('.log-btn').filter({ hasText: 'Sleep' }).first();

async function call(page: Page, service: string, data: Record<string, unknown>, response = false): Promise<any> {
  return page.evaluate(async ([service, data, response]) => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const res = await hass.callService('pawsistant', service, data, undefined, false, response);
    return res?.response;
  }, [service, data, response] as const);
}

async function sleepState(page: Page): Promise<string> {
  return page.evaluate(() => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const s = Object.values(hass.states as Record<string, any>).find(
      (st) => st.attributes.pawsistant_sensor === 'sleep_state' && st.attributes.dog === 'Testdog',
    );
    return s ? s.state : 'missing';
  });
}

async function setMinutesAgo(page: Page, pill: string, input: string, minutes: number): Promise<void> {
  const d = new Date(Date.now() - minutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  await sheet(page).locator(pill).click();
  await sheet(page).locator(input).fill(value);
  await sheet(page).locator(input).dispatchEvent('change');
}

test.describe('Pawsistant card — the Sleep menu', () => {
  test.beforeEach(async ({ page }) => {
    await openDashboard(page);
    // Each test starts awake.
    await call(page, 'cancel_sleep', { dog: 'Testdog' });
  });

  test('Fell asleep, then Woke up, logs 1 sleep with its length', async ({ page }) => {
    const errors = trackCardErrors(page);
    await sleepButton(page).click();
    const menu = sheet(page);
    await expect(menu.locator('#pm-title')).toHaveText('Sleep');
    await expect(menu.locator('[data-val="asleep"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(menu.locator('[data-val="woke"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(menu.locator('.save')).toBeDisabled();

    await menu.locator('[data-val="asleep"]').click();
    await setMinutesAgo(page, '.main-time', '.time-input:not(.start-input)', 95);
    await expect(menu.locator('.save')).toContainText('Save: Fell asleep at');
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });
    await expect.poll(() => sleepState(page)).toBe('asleep');

    await sleepButton(page).click();
    await expect(menu.locator('.sleep-status')).toContainText('Asleep since');
    await menu.locator('[data-val="woke"]').click();
    // The start is set to the minute, so a minute can pass before the wake-up.
    await expect(menu.locator('.save')).toContainText(/Woke up at .* \((Nap|Night sleep), 1h 3[56]m\)/);
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });
    await expect.poll(() => sleepState(page)).toBe('awake');

    const events = await call(page, 'list_events', { dog: 'Testdog', event_type: 'sleep', days: 1 }, true);
    expect(events.events.some((e: any) => e.value === 95 || e.value === 96)).toBe(true);
    expect(errors, `card errors:\n${errors.join('\n')}`).toHaveLength(0);
  });

  test('Woke up while awake shows the reason and saves nothing', async ({ page }) => {
    await sleepButton(page).click();
    const menu = sheet(page);
    await menu.locator('[data-val="woke"]').click();
    await expect(menu.locator('.error')).toContainText('Testdog is not marked asleep');
    await expect(menu.locator('.save')).toBeDisabled();
    await menu.locator('.close').click();
    await expect(menu).toHaveCount(0);
  });

  test('Undo clears the sleep in progress', async ({ page }) => {
    await call(page, 'start_sleep', { dog: 'Testdog' });
    await expect.poll(() => sleepState(page)).toBe('asleep');
    await sleepButton(page).click();
    const menu = sheet(page);
    await menu.locator('[data-val="undo"]').click();
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });
    await expect.poll(() => sleepState(page)).toBe('awake');
  });

  test('Log past sleep saves a start and an end, and keeps the sleep in progress', async ({ page }) => {
    const startAgo = 300 + Math.floor(Math.random() * 600);
    await sleepButton(page).click();
    const menu = sheet(page);
    await menu.locator('[data-val="past"]').click();
    await setMinutesAgo(page, '.start-time', '.start-input', startAgo);
    await setMinutesAgo(page, '.main-time', '.time-input:not(.start-input)', startAgo - 45);
    await expect(menu.locator('.save')).toContainText('45m');
    await menu.locator('.save').click();
    await expect(menu).toHaveCount(0, { timeout: 5000 });
    const events = await call(page, 'list_events', { dog: 'Testdog', event_type: 'sleep', days: 2 }, true);
    expect(events.events.some((e: any) => e.value === 45 && ['nap', 'night'].includes(e.sleep_kind))).toBe(true);
    expect(await sleepState(page)).toBe('awake');
  });
});
