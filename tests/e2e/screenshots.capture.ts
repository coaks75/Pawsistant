/**
 * One-off screenshot capture for PR documentation — not part of the e2e suite
 * (filename does not match *.spec.ts). Run with:
 *   npx playwright test screenshots.capture.ts --config=playwright.config.ts
 */
import { test, expect } from '@playwright/test';
import { openDashboard, openEventTypes } from './tests/helpers';
import { docShot } from './shots';

test('capture button card event log popup screenshots', async ({ page }) => {
  await openDashboard(page);

  // Seed a varied timeline via the hass websocket connection
  await page.evaluate(async () => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const now = Date.now();
    const evs = [
      { event_type: 'walk', mins: 35, note: 'around the block' },
      { event_type: 'pee', mins: 90 },
      { event_type: 'poop', mins: 95, note: 'good boy!' },
      { event_type: 'food', mins: 60 * 9 },
      { event_type: 'weight', mins: 60 * 10, value: 42.5 },
      { event_type: 'pee', mins: 60 * 26 },
      { event_type: 'medicine', mins: 60 * 27, note: 'heartworm pill' },
      { event_type: 'walk', mins: 60 * 30 },
    ];
    for (const e of evs) {
      await hass.callService('pawsistant', 'log_event', {
        dog: 'Testdog',
        event_type: e.event_type,
        timestamp: new Date(now - e.mins * 60000).toISOString(),
        ...(e.note ? { note: e.note } : {}),
        ...(e.value ? { value: e.value } : {}),
      });
    }
  });
  // Reload so card metrics reflect the seeded events
  await openDashboard(page);

  const bcard = page.locator('pawsistant-button-card').first();
  await bcard.scrollIntoViewIfNeeded();
  await expect(bcard.locator('#pbc-log-btn')).toBeVisible();
  await docShot(page, '1-button-card-with-log-button', { element: bcard });

  // Open the popup and wait for rows
  await bcard.locator('#pbc-log-btn').click();
  const dialog = bcard.locator('.pbc-dialog');
  await expect(dialog.locator('.event-row').first()).toBeVisible();
  await docShot(page, '2-event-log-popup');

  // Edit form open in the popup
  const firstRow = dialog.locator('.event-row').first();
  await firstRow.hover();
  await firstRow.locator('.edit-btn').click();
  await expect(dialog.locator('#pbc-edit-form-submit')).toBeVisible();
  await docShot(page, '3-popup-edit-form');

  // The delete confirmation dialog
  await dialog.locator('#pbc-edit-form-cancel').click();
  await firstRow.hover();
  await firstRow.locator('.delete-btn').click();
  await expect(page.locator('.pw-confirm-scrim [role="alertdialog"]')).toBeVisible();
  await docShot(page, '4-popup-delete-confirm');
});

/* ── Event types panel, in the edit dialog of the card ─────────────────── */

// Viewports for the event types screenshots. The height is large so that the
// full card fits on the screen. If the card scrolls, the HA toolbar covers the
// panel header in the screenshot.
const DESKTOP = { width: 1280, height: 1200 };
const PHONE = { width: 390, height: 1200 };

/** Open the event types panel of the main card and capture it at desktop and phone width. */
test('capture event types panel', async ({ page }) => {
  for (const [name, size] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
    const desktop = name === 'desktop';
    await page.setViewportSize(size);
    const panel = await openEventTypes(page);
    await expect(panel.locator('.et-btn.delete')).toHaveCount(await panel.locator('.event-type-row').count());
    await docShot(page, desktop ? 'event-types-admin' : 'event-types-admin-mobile', { element: panel });
  }
});

/* ── Pending log entries: the three states, desktop and phone ──────────── */

for (const [name, size] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
  test(`capture pending log entry screenshots (${name})`, async ({ page }) => {
    test.setTimeout(90_000);
    const desktop = name === 'desktop';
    await page.setViewportSize(size);
    // The log_event call gets no answer until `answer` is set. Other messages pass.
    let answer = false;
    await page.routeWebSocket(/\/api\/websocket$/, (ws) => {
      const server = ws.connectToServer();
      server.onMessage((m) => ws.send(m));
      ws.onMessage((m) => {
        let msg: any = null;
        try { msg = JSON.parse(String(m)); } catch { /* pass on */ }
        const isLog = msg?.type === 'call_service' && msg.service === 'log_event';
        if (!isLog || answer) server.send(m);
      });
    });
    await openDashboard(page);
    const card = page.locator('pawsistant-card').first();
    await expect(card.locator('#timeline-body .event-row').first()).toBeVisible();
    const hold = async () => {
      const box = (await card.locator('.log-btn[data-type="pee"]').boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
    };

    await hold();
    await expect(card.locator('.event-row.pending')).toContainText('Saving…');
    await docShot(page, desktop ? 'pending-1-saving-desktop' : 'pending-1-saving-phone', { element: card });

    await expect(card.locator('.event-row.failed')).toContainText('Not saved yet', { timeout: 20_000 });
    await docShot(page, desktop ? 'pending-2-not-saved-desktop' : 'pending-2-not-saved-phone', { element: card });

    // A late answer is not possible here (the call is lost), so Retry sends it again.
    answer = true;
    await card.locator('.retry-btn').click();
    await expect(card.locator('.event-row[data-pending-id]')).toHaveCount(0);
    await expect(card.locator('#timeline-body .event-row').first().locator('.delete-btn')).toHaveCount(1);
    await docShot(page, desktop ? 'pending-3-saved-desktop' : 'pending-3-saved-phone', { element: card });
  });
}

/* ── Confirmation dialogs: desktop and phone, at 2x ────────────────────── */

test.describe('capture confirmation dialogs', () => {
  test.use({ deviceScaleFactor: 2 });

  for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
    test(`capture ${name}`, async ({ page }) => {
      const desktop = name === 'desktop';
      await page.setViewportSize(size);
      await openDashboard(page);
      const alert = page.locator('.pw-confirm-scrim [role="alertdialog"]');
      const card = page.locator('pawsistant-card').first();

      // 1. Delete a log entry.
      const row = card.locator('.event-row', { hasText: 'Heartworm pill' }).first();
      await row.locator('.delete-btn').click();
      await expect(alert).toBeVisible();
      await docShot(page, desktop ? 'confirm-entry-desktop' : 'confirm-entry-phone');
      await page.keyboard.press('Escape');

      // 2. Delete an event type.
      const panel = await openEventTypes(page);
      await panel.locator('.et-btn.delete[data-et-key="medicine"]').click();
      await expect(alert).toBeVisible();
      await docShot(page, desktop ? 'confirm-type-desktop' : 'confirm-type-phone');
      await page.keyboard.press('Escape');

      // 3. Stop using a supply. Home Keeper is not in the test setup, so the panel
      // is given a supply for the type in its own registry, then the name is cleared.
      await panel.evaluate((node) => {
        const el = node as any;
        el._registryCache.registry.poop.supply = { name: 'Poop bag rolls', amount: 1 };
        el._openEventTypeForm('poop');
      });
      await panel.locator('#et-supply-name').fill('');
      await panel.locator('#et-form-submit').click();
      await expect(alert).toBeVisible();
      await expect(alert.locator('.pw-confirm-title')).toContainText('Poop bag rolls');
      await docShot(page, desktop ? 'confirm-supply-desktop' : 'confirm-supply-phone');
      await page.keyboard.press('Escape');
    });
  }
});
