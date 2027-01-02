import { test, expect } from '@playwright/test';
import { openEventTypes } from './helpers';

/** A real finger drag of a button, in the real edit dialog, at phone size. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('a finger changes the order of the buttons', async ({ page }) => {
  const panel = await openEventTypes(page);
  const order = () => panel.locator('.event-type-row:has(.et-drag-handle)')
    .evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.etKey));
  const before = await order();
  const handle = panel.locator('.et-drag-handle').first();
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, dy?: number) => cdp.send('Input.dispatchTouchEvent', {
    type: type as 'touchStart', touchPoints: dy === undefined ? [] : [{ x, y: y + dy }],
  });
  await touch('touchStart', 0);
  for (let dy = 10; dy <= 130; dy += 10) await touch('touchMove', dy);
  await touch('touchEnd');

  const wanted = [before[1], before[2], before[0], ...before.slice(3)];
  await expect.poll(order).toEqual(wanted);
  // Home Assistant has the new order too, so it stays after a reload.
  const again = await openEventTypes(page);
  await expect(again.locator('.event-type-row').first()).toHaveAttribute('data-et-key', wanted[0]!);
  await expect.poll(order).toEqual(wanted);

  await page.evaluate(async (types) => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    await hass.callService('pawsistant', 'set_shown_types', { dog: 'Testdog', shown_types: types });
  }, before);
});
