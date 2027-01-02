/**
 * The guide images of the card pages (docs/guide/logs, docs/guide/views).
 *
 * The docs build runs this file (`bash ci/capture-docs.sh OUT_DIR`). It is not part of
 * the e2e suite, because the filename does not match *.spec.ts. Run it by hand with:
 *   SHOT_DIR=/tmp/shots npx playwright test --config=guide.config.ts
 *
 * Relative text must read the same on each run. The spec logs its events at offsets
 * from now, in minutes and in days, so a badge such as "3 days" does not change with
 * the date. The clock time of a row of today follows the time of the run.
 */
import { test, expect, Page } from '@playwright/test';
import { openDashboard, openEventTypes } from './tests/helpers';
import { docShot } from './shots';

const DESKTOP = { width: 1280, height: 1200 };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/**
 * The events of a day with a dog: the same offsets on each run. `import_events` skips an
 * event whose id exists, so a retry of a test adds no second copy.
 */
async function seed(page: Page): Promise<void> {
  await openDashboard(page);
  const events = [
    { id: 'guide-weight', event_type: 'weight', ago: 5 * DAY, value: 31.5, note: 'After dinner' },
    { id: 'guide-walk', event_type: 'walk', ago: 2 * 60 * MINUTE, value: 25, note: 'Around the block' },
    { id: 'guide-poop-1', event_type: 'poop', ago: 25 * MINUTE },
    { id: 'guide-pee-1', event_type: 'pee', ago: 40 * MINUTE },
    { id: 'guide-pee-2', event_type: 'pee', ago: 15 * MINUTE },
    { id: 'guide-poop-2', event_type: 'poop', ago: 8 * MINUTE, value: 2, note: 'Good dog' },
    { id: 'guide-sick', event_type: 'sick', ago: 90 * MINUTE, note: 'Ate grass' },
    { id: 'guide-food', event_type: 'food', ago: 3 * 60 * MINUTE, value: 1.5 },
  ];
  await page.evaluate(async (list) => {
    const hass = (document.querySelector('home-assistant') as unknown as { hass: any }).hass;
    await hass.callService('pawsistant', 'import_events', {
      events: list.map(({ ago, ...e }) => ({
        ...e,
        dog_id: 'dog_001',
        timestamp: new Date(Date.now() - ago).toISOString(),
      })),
    });
    // The name of a medicine is unique, so a second seed stops here and adds no second dose.
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const log = (data: object) => hass.callService('pawsistant', 'log_event', { dog: 'Testdog', ...data });
    try {
      await hass.callService('pawsistant', 'add_medicine',
        { dog: 'Testdog', name: 'Heartworm', repeat: 'monthly' }, undefined, false);
      await log({ event_type: 'medicine', medicine: 'Heartworm', timestamp: ago(3 * 24 * 60) });
      await log({ event_type: 'sleep', value: 90, sleep_kind: 'nap', timestamp: ago(200) });
    } catch { /* The medicine exists. */ }
    await hass.callService('pawsistant', 'set_shown_types', {
      dog: 'Testdog',
      shown_types: ['food', 'pee', 'poop', 'walk', 'sleep', 'medicine', 'weight', 'sick'],
    });
  }, events);
  // Load the page again, so that the metrics read the new events.
  await openDashboard(page);
}

test.describe('guide images', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESKTOP);
  });

  test('the card, the log form and the event types panel', async ({ page }) => {
    await seed(page);
    const card = page.locator('pawsistant-card').first();
    await expect(card.locator('#timeline-body .event-row').first()).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1000); // The loading screen of Home Assistant fades out.
    await docShot(page, 'card-overview', { element: card });

    // Tap a button with no menu: the log form with the time slider and a note.
    await card.locator('.log-btn[data-type="sick"]').click();
    const wrap = card.locator('#inline-form-wrap');
    await expect(wrap).toHaveClass(/open/);
    await expect(card.locator('#bd-minutes-slider')).toBeVisible();
    await card.locator('#bd-minutes-slider').fill('45');
    await card.locator('#backdate-note').fill('After a walk');
    await page.waitForTimeout(500);
    await docShot(page, 'log-form', { element: wrap });

    // The date and time input, for an older time.
    await card.locator('#bd-toggle').click();
    await expect(card.locator('#bd-datetime')).toBeVisible();
    await page.waitForTimeout(300);
    await docShot(page, 'log-form-date', { element: wrap });
    await card.locator('#form-cancel').click();
    await expect(wrap).not.toHaveClass(/open/);

    // The Weight menu with a note.
    await card.locator('.log-btn[data-type="weight"]').click();
    const menu = page.locator('.pawsistant-menu-host .sheet');
    await menu.locator('.weight-input').fill('31.5');
    await menu.locator('.note-input').fill('After dinner');
    await page.waitForTimeout(500);
    await docShot(page, 'menu-weight', { element: menu });
    await menu.locator('.close').click();
    await expect(menu).toHaveCount(0);

    // The edit form of an event.
    const row = card.locator('.event-row', { hasText: 'Ate grass' }).first();
    await row.hover();
    await row.locator('.edit-btn').click();
    await expect(card.locator('#form-submit')).toBeVisible();
    await page.waitForTimeout(500);
    await docShot(page, 'edit-form', { element: wrap });
    await card.locator('#form-cancel').click();

    // The delete dialog names the event and asks first.
    await row.hover();
    await row.locator('.delete-btn').click();
    const alert = page.locator('.pw-confirm-scrim [role="alertdialog"]');
    await expect(alert).toBeVisible();
    await docShot(page, 'delete-confirm', { element: alert });
    await page.keyboard.press('Escape');

    // The event types panel.
    const panel = await openEventTypes(page);
    await docShot(page, 'event-types-panel', { element: panel });
    await panel.locator('button.et-btn.edit').first().click();
    await expect(panel.locator('#et-form-submit')).toBeVisible();
    await docShot(page, 'event-type-form', { element: panel });
  });

  test('the menus on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page);
    const card = page.locator('pawsistant-card').first();
    await expect(card.locator('#timeline-body .event-row').first()).toBeVisible();
    await page.waitForTimeout(800);
    await docShot(page, 'phone-card');

    const sheet = page.locator('.pawsistant-menu-host .sheet');
    const open = async (type: string) => {
      await card.locator(`.log-btn[data-type="${type}"]`).click();
      await expect(sheet).toBeVisible();
      await page.waitForTimeout(500);
    };
    const close = async () => {
      await sheet.locator('.close').click();
      await expect(sheet).toHaveCount(0);
    };
    await open('food');
    await docShot(page, 'menu-food', { element: sheet });
    await close();
    await open('poop');
    await sheet.locator('[data-pick="quality"][data-val="soft"]').click();
    await docShot(page, 'menu-poop', { element: sheet });
    await close();
    await open('sleep');
    await docShot(page, 'menu-sleep', { element: sheet });
    await close();
    await open('medicine');
    await docShot(page, 'menu-medicine', { element: sheet });
    await close();
  });

  test('the button card and its event log popup', async ({ page }) => {
    await seed(page);
    const bcard = page.locator('pawsistant-button-card').first();
    await bcard.scrollIntoViewIfNeeded();
    await expect(bcard.locator('#pbc-log-btn')).toBeVisible();
    await page.waitForTimeout(500);
    await docShot(page, 'button-card', { element: bcard });

    await bcard.locator('#pbc-log-btn').click();
    const dialog = bcard.locator('.pbc-dialog');
    await expect(dialog.locator('.event-row').first()).toBeVisible();
    await docShot(page, 'event-log-popup', { element: dialog });
  });

  test('the visual editors', async ({ page }) => {
    await openDashboard(page);
    // The picker mounts the editor in a dialog. The spec mounts the same element in a
    // plain frame, so that the shot shows the editor alone.
    for (const [tag, config, name] of [
      ['pawsistant-card-editor', { type: 'custom:pawsistant-card', dog: 'Testdog' }, 'card-editor'],
      [
        'pawsistant-button-card-editor',
        {
          type: 'custom:pawsistant-button-card',
          dog: 'Testdog',
          show_event_log: true,
          buttons: [{ event_type: 'poop' }, { event_type: 'pee' }, { event_type: 'weight' }],
        },
        'button-card-editor',
      ],
    ] as const) {
      await page.evaluate(
        ([elTag, cfg, id]) => {
          document.getElementById('guide-editor-frame')?.remove();
          const frame = document.createElement('div');
          frame.id = 'guide-editor-frame';
          frame.dataset.shot = id as string;
          frame.style.cssText =
            'position:absolute;left:24px;top:24px;width:460px;padding:16px;z-index:99999;' +
            'border-radius:12px;background:var(--card-background-color,#fff);' +
            'color:var(--primary-text-color,#212121);box-shadow:0 2px 8px rgba(0,0,0,.2)';
          const editor = document.createElement(elTag as string) as any;
          editor.setConfig(cfg);
          editor.hass = (document.querySelector('home-assistant') as any).hass;
          frame.appendChild(editor);
          document.body.appendChild(frame);
        },
        [tag, config, name] as const,
      );
      const frame = page.locator('#guide-editor-frame');
      await expect(frame).toBeVisible();
      await page.waitForTimeout(500);
      if (name === 'card-editor') await docShot(page, 'card-editor', { element: frame });
      else await docShot(page, 'button-card-editor', { element: frame });
    }
  });
});
