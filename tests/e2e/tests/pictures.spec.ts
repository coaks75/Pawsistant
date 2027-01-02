import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openDashboard, openEventTypes, trackCardErrors } from './helpers';

/** The pictures of a pet: the upload in the edit dialog, and the card that shows them. */

/** A 1x1 GIF with 2 frames of 0.5 seconds. */
const GIF = Buffer.from(
  '47494638396101000100800000000000ffffff'
  + '21f90400320000002c0000000001000100000202440100'.repeat(2) + '3b',
  'hex',
);

const cardOf = (page: Page) => page.locator('pawsistant-card').first();
const rowOf = (page: Page, slot: string) => page.locator(`pawsistant-pictures li[data-slot="${slot}"]`);

async function choose(page: Page, slot: string, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await rowOf(page, slot).locator('[data-act="choose"]').click();
  await (await chooser).setFiles({ name: 'pet.gif', mimeType: 'image/gif', buffer });
}

async function removeAll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    const sensor: any = Object.values(hass.states).find(
      (s: any) => s.attributes.pawsistant_sensor === 'sleep_state' && s.attributes.dog === 'Testdog');
    for (const slot of Object.keys(sensor.attributes.pictures)) {
      await hass.fetchWithAuth(`/api/pawsistant/pictures/${sensor.attributes.dog_id}/${slot}`, { method: 'DELETE' });
    }
  });
}

test.describe('Pawsistant card — pictures', () => {
  test('a picture is uploaded in the editor, shows on the card, and plays after a log', async ({ page }) => {
    const errors = trackCardErrors(page);
    await openEventTypes(page);
    await removeAll(page);

    await choose(page, 'awake', Buffer.from('<svg/>'));
    await expect(rowOf(page, 'awake').locator('.error')).toContainText('Use a WebP');

    for (const slot of ['awake', 'action_sick']) {
      await choose(page, slot, GIF);
      await expect(rowOf(page, slot)).toContainText('Animated');
      await rowOf(page, slot).locator('[data-act="save"]').click();
      await expect(rowOf(page, slot).locator('[data-act="remove"]')).toBeVisible();
    }

    await openDashboard(page);
    const img = cardOf(page).locator('.dog-picture img');
    await expect(img).toHaveAttribute('src', /^\/api\/pawsistant\/picture\/[0-9a-f]{32}\.gif$/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);

    await page.evaluate(() => { (window as any).__srcs = []; });
    await cardOf(page).evaluate((card) => {
      const slot = card.shadowRoot!.querySelector('.dog-picture')!;
      new MutationObserver(() => (window as any).__srcs.push(slot.querySelector('img')?.getAttribute('src')))
        .observe(slot, { childList: true });
      (card as any)._instantLog(null, 'sick');
    });
    await expect.poll(() => page.evaluate(() => (window as any).__srcs.length), { timeout: 15_000 }).toBe(2);
    const srcs: string[] = await page.evaluate(() => (window as any).__srcs);
    expect(srcs[0]).toMatch(/^blob:/);
    expect(srcs[1]).toMatch(/^\/api\/pawsistant\/picture\//);

    await removeAll(page);
    await expect(cardOf(page).locator('.dog-picture')).toBeHidden();
    expect(errors, `card errors:\n${errors.join('\n')}`).toHaveLength(0);
  });
});
