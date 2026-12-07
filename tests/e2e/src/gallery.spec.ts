import { expect, test } from '@playwright/test';
import { css, expectAccessible, focusInView, openGallery, themes } from './gallery.ts';

const sections = [
  'colours',
  'typography',
  'buttons',
  'controls',
  'overlays',
  'status',
  'basis',
  'stat',
  'provenance',
  'strength',
  'level',
  'score',
  'need',
  'evidence',
  'competency',
  'table',
  'preview',
  'assistant',
  'upload',
  'brand',
];

test('Scenario: The colour table matches the tokens', async ({ page }) => {
  await openGallery(page, 'light');
  const expected = {
    'Light theme': { bg: '#F6F4F1', surface: '#FFFFFF', text: '#1B1720', hl: '#FFE873', focus: '#1B1720' },
    'Dark theme': { bg: '#141118', surface: '#1D1922', text: '#F4F1F6', hl: '#4D4208', focus: '#FFE873' },
  };
  for (const [name, rows] of Object.entries(expected)) {
    const table = page.getByRole('table', { name });
    for (const [token, hex] of Object.entries(rows)) {
      await expect(table.locator(`tr[data-token="${token}"] td`).first()).toHaveText(hex);
    }
  }
});

for (const theme of themes) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(({ page }) => openGallery(page, theme));

    test('Scenario: Every component appears', async ({ page }) => {
      for (const id of sections) await expect(page.locator(`section#${id}`)).toBeVisible();
      if (theme === 'dark') {
        await expect.poll(() => css(page.locator('body'), 'background-color')).toBe('rgb(20, 17, 24)'); // #141118
        await expect
          .poll(() => css(page.locator('#competency > div').first(), 'background-color'))
          .toBe(
            'rgb(29, 25, 34)', // #1D1922
          );
        await expect
          .poll(() => css(page.locator('#evidence mark').first(), 'background-color'))
          .toBe(
            'rgb(77, 66, 8)', // #4D4208
          );
      }
    });

    // AIV-P1-257: the shared needed-level bar shows "Not inspected yet" with and without a claim, in the neutral tone.
    test('the needed-level bar shows "Not inspected yet" and "Not inspected yet · claimed"', async ({ page }) => {
      const need = page.locator('section#need');
      const claimed = need.getByText('Not inspected yet · claimed', { exact: true });
      const none = need.getByText('Not inspected yet', { exact: true });
      await expect(claimed).toBeVisible();
      await expect(none).toBeVisible();
      for (const chip of [claimed, none]) await expect(chip.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      expect(await css(none, 'background-color')).not.toBe(
        await css(need.getByText('2 short', { exact: true }), 'background-color'),
      );
    });

    test('Scenario: axe finds no violations', async ({ page }) => {
      await expectAccessible(page);
    });

    // Scenario: A visual change fails until approved. Each section is its own baseline, so a diff names the component.
    for (const id of sections) {
      test(`snapshot: ${id}`, async ({ page }) => {
        await expect(page.locator(`section#${id}`)).toHaveScreenshot(`${id}-${theme}.png`);
      });
    }

    test('open overlays: dialog, side panel, toast, drawer, previews', async ({ page }) => {
      await page.getByRole('button', { name: 'Open dialog' }).click();
      const dialog = page.getByRole('dialog', { name: 'Rename job' });
      await expect(dialog).toBeVisible();
      await expectAccessible(page);
      await expect(dialog).toHaveScreenshot(`dialog-${theme}.png`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Open side panel' }).click();
      const side = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
      await side.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      await expectAccessible(page);
      await expect(side).toHaveScreenshot(`dialog-side-${theme}.png`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Show toast' }).click();
      const toast = page.getByRole('status').filter({ hasText: 'Scoring guide saved' });
      await expect(toast).toBeVisible();
      await expectAccessible(page);
      await page.getByRole('button', { name: 'Close' }).click();

      await page.getByRole('button', { name: 'Ask Credalent' }).click();
      const drawer = page.getByRole('dialog', { name: 'Credalent assistant' });
      await expect(drawer.getByRole('button', { name: 'Which claims are still open?' })).toBeVisible();
      // Its 120 ms fade-in reads as low contrast to axe until it ends.
      await drawer.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      await expectAccessible(page);
      await expect(drawer).toHaveScreenshot(`assistant-open-${theme}.png`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Request evidence' }).click();
      const bulk = page.getByRole('dialog', { name: 'Preview: request evidence from 2 candidates' });
      await bulk.getByRole('button', { name: 'Send 2 requests' }).click();
      await expect(bulk.getByRole('button', { name: 'Sending…' })).toHaveAttribute('aria-busy', 'true');
      await expectAccessible(page);
      await expect(bulk).toHaveScreenshot(`preview-pending-${theme}.png`);
    });

    test('preview card fails, banner confirms into the success message', async ({ page }) => {
      await page.getByRole('button', { name: 'Preview a move (confirm fails)' }).click();
      const card = page.getByRole('dialog', { name: 'Preview: move Sara Al Qahtani to Round 2' });
      await expect(card).toHaveScreenshot(`preview-open-${theme}.png`);
      await card.getByRole('button', { name: 'Confirm move' }).click();
      await expect(card.getByRole('alert')).toHaveText('That did not go through. Nothing was changed.');
      await expectAccessible(page);
      await expect(card).toHaveScreenshot(`preview-failed-${theme}.png`);
      await card.getByRole('button', { name: 'Cancel' }).click();

      await page.getByRole('button', { name: 'Preview a bulk request' }).click();
      const banner = page.getByRole('region', { name: 'Preview: request evidence from 2 candidates' });
      await expect(banner.getByRole('checkbox', { name: 'Send a reminder after three days' })).toBeChecked();
      await banner.getByRole('button', { name: 'Send 2 requests' }).click();
      // The gallery's send settles after 3 s (useGalleryController), so the pending state can be checked.
      await expect(page.locator('#preview output')).toHaveText(/2 evidence requests sent/, { timeout: 10_000 });
      await expectAccessible(page);
      await expect(page.locator('section#preview')).toHaveScreenshot(`preview-sent-${theme}.png`);
    });

    // AIV-P1-308: a long preview scrolls inside the dialog; its title, close button and actions stay in view, and the
    // page behind never moves. The card's content is stretched, as a pack's results email is.
    // mutation check: removed sticky from the title, then from DialogFooter -> failed each time
    test('a long dialog scrolls its content only, with its title and buttons in view', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.addStyleTag({ content: '[role="dialog"] div:has(+ [data-dialog-footer]) { min-height: 2000px }' });
      await page.getByRole('button', { name: 'Preview a move (confirm fails)' }).click();
      const card = page.getByRole('dialog', { name: 'Preview: move Sara Al Qahtani to Round 2' });
      const pinned = [
        card.getByRole('heading', { name: 'Preview: move Sara Al Qahtani to Round 2' }),
        card.getByRole('button', { name: 'Close' }),
        card.getByRole('button', { name: 'Confirm move' }),
        card.getByText('Nothing changes until you confirm.'),
      ];
      const expectPinned = async () => {
        for (const part of pinned) await expect(part).toBeInViewport({ ratio: 1 });
      };
      const scrolled = () => card.evaluate((el) => el.scrollTop);
      await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
      expect(await card.boundingBox()).toMatchObject({ y: 16, width: 768, height: 768 });
      expect(await scrolled()).toBe(0);
      await expectPinned();
      await expectAccessible(page);

      const pageAt = await page.evaluate(() => window.scrollY);
      await page.mouse.move(640, 400);
      await page.mouse.wheel(0, 600);
      await expect.poll(scrolled).toBe(600);
      await expectPinned();
      await page.keyboard.press('ArrowDown');
      await expect.poll(scrolled).toBeGreaterThan(600);
      // Past the dialog's end, and over the page beside it.
      await page.mouse.wheel(0, 5000);
      await page.mouse.move(20, 400);
      await page.mouse.wheel(0, 600);
      await expectPinned();
      expect(await page.evaluate(() => window.scrollY)).toBe(pageAt);

      // Tab to a field under the pinned rows brings it clear of them; a pinned button taking focus moves nothing.
      await card.evaluate((el) => {
        const body = el.querySelector('[data-dialog-footer]')?.previousElementSibling;
        for (const top of [700, 1400]) {
          const field = document.createElement('input');
          field.setAttribute('aria-label', `Field at ${top}`);
          field.style.cssText = `position: absolute; top: ${top}px`;
          body?.append(field);
        }
        el.scrollTo(0, 0);
      });
      await card.getByRole('textbox', { name: 'Field at 700' }).focus();
      expect(await focusInView(page)).toBe('visible');
      await card.getByRole('textbox', { name: 'Field at 1400' }).focus();
      expect(await focusInView(page)).toBe('visible');
      await card.evaluate((el) => el.scrollTo(0, 690));
      await card.getByRole('textbox', { name: 'Field at 700' }).focus();
      expect(await focusInView(page)).toBe('visible');
      const at = await scrolled();
      await card.getByRole('button', { name: 'Confirm move' }).focus();
      await card.getByRole('button', { name: 'Close' }).focus();
      expect(await scrolled()).toBe(at);

      // A failed confirm is seen wherever the content is scrolled to.
      await card.getByRole('button', { name: 'Confirm move' }).click();
      await expect(card.getByRole('alert')).toBeInViewport({ ratio: 1 });
      expect(await scrolled()).toBe(at);

      // 1280 by 800 at 200% zoom: the actions scroll with the content instead of covering it.
      await page.setViewportSize({ width: 640, height: 400 });
      await card.evaluate((el) => el.scrollTo(0, 0));
      await expect(card.getByRole('heading', { name: 'Preview: move' })).toBeInViewport({ ratio: 1 });
      await expect(card.getByRole('button', { name: 'Confirm move' })).not.toBeInViewport();
    });

    // AIV-P1-168: Cancel and Escape return focus to the opener, with its focus ring; Escape while sending does nothing.
    test('Scenario: The gallery shows the PreviewBanner with focus return, axe clean', async ({ page }) => {
      const opener = page.getByRole('button', { name: 'Preview a bulk request' });
      const banner = page.getByRole('region', { name: 'Preview: request evidence from 2 candidates' });
      for (const key of ['Escape', 'Cancel']) {
        await opener.focus();
        await page.keyboard.press('Enter');
        await expect(banner).toBeVisible();
        await expectAccessible(page);
        if (key === 'Cancel') await banner.getByRole('button', { name: 'Cancel' }).focus();
        else await banner.getByRole('checkbox', { name: 'Send a reminder after three days' }).focus();
        await page.keyboard.press(key === 'Cancel' ? 'Enter' : 'Escape');
        await expect(banner).toBeHidden();
        await expect(opener).toBeFocused();
        expect(await css(opener, 'outline-style')).not.toBe('none');
      }
      await expectAccessible(page);

      await page.keyboard.press('Enter');
      const send = banner.getByRole('button', { name: 'Send 2 requests' });
      await send.focus();
      await page.keyboard.press('Enter');
      await expect(banner.getByRole('button', { name: 'Sending…' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(banner.getByRole('button', { name: 'Sending…' })).toBeFocused();
    });
  });
}
