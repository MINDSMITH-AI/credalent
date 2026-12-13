import { expect, test, type Locator } from '@playwright/test';
import { css, expectAccessible, focusInView, hydrated, openGallery, themes } from './gallery.ts';

/** Whether the focused control, with its 4 px focus ring, is wholly between a dialog's pinned title and action row. */
const clearOfPinnedRows = (dialog: Locator) =>
  dialog.evaluate((el) => {
    const focused = document.activeElement?.getBoundingClientRect();
    const title = el.querySelector('h2')?.getBoundingClientRect();
    const footer = el.querySelector('[data-dialog-footer]')?.getBoundingClientRect();
    return !!focused && !!title && !!footer && focused.top - 4 >= title.bottom && focused.bottom + 4 <= footer.top;
  });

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
  'numbers',
  'need',
  'evidence',
  'competency',
  'table',
  'preview',
  'assistant',
  'upload',
  'brand',
  'icons',
];

test('Scenario: The colour table matches the tokens', async ({ page }) => {
  await openGallery(page, 'light');
  const expected = {
    'Light theme': { bg: '#F4F7FC', surface: '#FFFFFF', text: '#142343', hl: '#D5F6EB', focus: '#274AC8' },
    'Dark theme': { bg: '#0B1226', surface: '#141D36', text: '#F2F5FB', hl: '#0F4A40', focus: '#A9BEFF' },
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

    test('An icon button shows its words in a tooltip on keyboard focus; Escape hides it (AIV-P1-319)', async ({
      page,
    }) => {
      const button = page.locator('section#buttons').getByRole('button', { name: 'Schedule', exact: true });
      // Focused before React listens, or before the theme switch settles and takes focus away, it never opens: refocus.
      await hydrated(button);
      await expect(async () => {
        await button.blur();
        await button.focus();
        await expect(page.getByRole('tooltip')).toHaveText('Schedule', { timeout: 1000 });
      }).toPass();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      // As pack-from-ranking: axe runs on the page itself, not on the tooltip's portal at the body's end.
      await expectAccessible(page);
    });

    // AIV-P1-381: the shared Accordion is a button with a chevron; Enter and Space toggle it and aria-expanded follows.
    test('The accordion toggles with Enter and Space and reports aria-expanded', async ({ page }) => {
      const closed = page.locator('section#accordion').getByRole('button', { name: 'Links and reminders' });
      await hydrated(closed);
      await expect(async () => {
        await closed.focus();
        await page.keyboard.press('Enter');
        await expect(closed).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
      }).toPass();
      await page.keyboard.press('Space');
      await expect(closed).toHaveAttribute('aria-expanded', 'false');
      await expect(closed.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      await expectAccessible(page);
    });

    test('Scenario: Every component appears', async ({ page }) => {
      for (const id of sections) await expect(page.locator(`section#${id}`)).toBeVisible();
      if (theme === 'dark') {
        await expect.poll(() => css(page.locator('body'), 'background-color')).toBe('rgb(11, 18, 38)'); // #0B1226
        await expect
          .poll(() => css(page.locator('#competency > div').first(), 'background-color'))
          .toBe(
            'rgb(20, 29, 54)', // #141D36
          );
        await expect
          .poll(() => css(page.locator('#evidence mark').first(), 'background-color'))
          .toBe(
            'rgb(15, 74, 64)', // #0F4A40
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
      // Both are neutral now (only a claim is amber): they differ by word and icon shape, never by colour alone.
      expect(await none.locator('svg').innerHTML()).not.toBe(
        await need.getByText('Below target', { exact: true }).locator('svg').innerHTML(),
      );
    });

    test('Scenario: axe finds no violations', async ({ page }) => {
      await expectAccessible(page);
    });

    // AIV-P1-357: the table's stacked state is cards on a phone, with a sort select and a 44 px action, axe clean.
    test('Scenario: The stacked table shows cards at 390 px, with its action in reach', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      const state = page
        .locator('section#table div')
        .filter({ has: page.getByRole('heading', { name: 'Stacked as cards below 640 px (AIV-P1-357)' }) })
        .last();
      const cards = state.locator('li[data-card]');
      await expect(cards).toHaveCount(3);
      await expect(state.getByRole('table')).toHaveCount(0);
      const action = cards.first().getByRole('link', { name: /^Open evidence/ });
      expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await expect(state.getByRole('combobox', { name: 'Sort by' })).toBeVisible();
      expect(await state.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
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
      // Its 150 ms fade-in reads as low contrast to axe until it ends.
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
      await expect(card.getByRole('alert')).toHaveText('That did not go through.');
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
      ];
      const expectPinned = async () => {
        for (const part of pinned) await expect(part).toBeInViewport({ ratio: 1 });
      };
      const scrolled = () => card.evaluate((el) => el.scrollTop);
      await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
      expect(await card.boundingBox()).toMatchObject({ y: 16, width: 550, height: 768 });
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

      // A pinned button taking focus moves nothing, and a failed confirm is seen wherever the content is scrolled to.
      await card.evaluate((el) => el.scrollTo(0, 690));
      await card.getByRole('button', { name: 'Confirm move' }).focus();
      await card.getByRole('button', { name: 'Close' }).focus();
      await card.getByRole('button', { name: 'Confirm move' }).click();
      await expect(card.getByRole('alert')).toBeInViewport({ ratio: 1 });
      expect(await scrolled()).toBe(690);

      // With that taller footer and a wrapped title, on a phone, a focused field is still clear of both.
      await page.setViewportSize({ width: 390, height: 844 });
      await card.evaluate((el) => {
        const field = document.createElement('input');
        field.setAttribute('aria-label', 'Field far down');
        field.style.cssText = 'display: block; margin-top: 1000px; height: 40px';
        el.querySelector('[data-dialog-footer]')?.previousElementSibling?.append(field);
      });
      for (const from of [0, 5000]) {
        await card.getByRole('button', { name: 'Close' }).focus();
        await card.evaluate((el, top) => el.scrollTo(0, top), from);
        await card.getByRole('textbox', { name: 'Field far down' }).focus();
        expect(await clearOfPinnedRows(card)).toBe(true);
      }

      // 1280 by 800 at 200% zoom: the actions scroll with the content instead of covering it.
      await page.setViewportSize({ width: 640, height: 400 });
      await card.evaluate((el) => el.scrollTo(0, 0));
      await expect(card.getByRole('heading', { name: 'Preview: move' })).toBeInViewport({ ratio: 1 });
      await expect(card.getByRole('button', { name: 'Confirm move' })).not.toBeInViewport();
      await card.getByRole('button', { name: 'Cancel' }).focus();
      for (const name of ['Cancel', 'Edit', 'Confirm move']) {
        await expect(card.getByRole('button', { name })).toBeFocused();
        expect(await focusInView(page)).toBe('visible');
        await page.keyboard.press('Tab');
      }
    });

    // mutation check: removed onFocus={clearPinnedRows} from Dialog -> failed
    test('a long form on a phone keeps each field clear of the title and buttons, by Tab both ways', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 660 });
      await page.getByRole('button', { name: 'Open dialog' }).click();
      const form = page.getByRole('dialog', { name: 'Rename job' });
      const fields = ['New title', 'Reason', 'Note for the hiring owner', 'Note for the team'];
      const [cancel, save] = ['Cancel', 'Save title'].map((name) => form.getByRole('button', { name }));
      for (const key of ['Tab', 'Shift+Tab']) {
        for (const name of key === 'Tab' ? fields : fields.toReversed()) {
          await expect(form.getByRole('textbox', { name })).toBeFocused();
          expect(await clearOfPinnedRows(form), `${name} by ${key}`).toBe(true);
          if (key === 'Tab' || name !== fields[0]) await page.keyboard.press(key);
        }
        if (key === 'Tab') {
          await expect(form.getByRole('button', { name: 'Cancel' })).toBeFocused();
          await page.keyboard.press('Shift+Tab');
        }
      }
      // The action row every dialog ends with: at the inline end, Cancel before the main action.
      const [panel, first, last] = await Promise.all([form, cancel, save].map((part) => part?.boundingBox()));
      if (!panel || !first || !last) throw new Error('The dialog or its buttons are not drawn.');
      expect(first.x + first.width).toBeLessThan(last.x);
      expect(Math.round(panel.x + panel.width - last.x - last.width)).toBe(25); // 24 px padding and the border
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

    // AIV-P1-360: the shared site menu, inline on a desktop and behind Menu on a phone.
    test('Scenario: The site menu collapses behind Menu on a phone and works from the keyboard', async ({ page }) => {
      const nav = page.getByRole('navigation', { name: 'Site navigation' });
      const menu = page.locator('#navmenu').getByRole('button', { name: 'Menu' });
      await expect(menu).toBeHidden();
      await expect(nav.getByRole('link')).toHaveCount(3);
      await page.setViewportSize({ width: 390, height: 800 });
      await expect(nav).toBeHidden();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(async () => {
        await menu.focus();
        await page.keyboard.press('Enter');
        await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
      }).toPass();
      await expect(nav.getByRole('link', { name: 'How it works' })).toBeFocused();
      await expectAccessible(page);
      await page.keyboard.press('Escape');
      await expect(nav).toBeHidden();
      await expect(menu).toBeFocused();
    });

    // AIV-P1-358: filter tabs scroll sideways on a phone, current tab in view, keyboard walks them.
    test('Scenario: Tabs scroll sideways instead of wrapping on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      const group = page.locator('#phone').getByRole('radiogroup', { name: 'Filter applications' });
      const row = group.locator('> div');
      const tabs = group.getByRole('radio');
      await expect(tabs).toHaveCount(5);
      const tops = await group
        .locator('label')
        .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
      expect(new Set(tops).size).toBe(1);
      expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await group.scrollIntoViewIfNeeded();
      // The current tab is "Being assessed", scrolled into view, not scrolled with animation.
      await expect(group.getByRole('radio', { name: /^Being assessed/ })).toBeChecked();
      await expect(group.locator('label', { hasText: 'Being assessed' })).toBeInViewport({ ratio: 0.99 });
      expect(await row.evaluate((el) => getComputedStyle(el).scrollBehavior)).toBe('auto');
      await expect(async () => {
        await group.getByRole('radio', { name: /^Being assessed/ }).focus();
        await page.keyboard.press('ArrowRight');
        await expect(group.getByRole('radio', { name: /^Shortlisted/ })).toBeChecked({ timeout: 500 });
      }).toPass();
      await expectAccessible(page);
      // Desktop: one wrapping row, all tabs visible, no scrolling.
      await page.setViewportSize({ width: 1280, height: 800 });
      expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    });

    test('Scenario: The Actions menu keeps one primary visible and opens the rest by keyboard', async ({ page }) => {
      const demo = page.locator('#phone');
      const actions = demo.getByRole('button', { name: 'Actions', exact: true });
      const other = demo.getByRole('button', { name: 'Previous candidate' });
      await expect(actions).toBeHidden();
      await expect(other).toBeVisible();
      await page.setViewportSize({ width: 390, height: 800 });
      await expect(demo.getByRole('button', { name: 'Start interview' })).toBeVisible();
      await expect(other).toBeHidden();
      await expect(async () => {
        await actions.focus();
        await page.keyboard.press('Enter');
        await expect(actions).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
      }).toPass();
      await expect(demo.getByRole('button', { name: 'Compare with #2 and #3' })).toBeFocused();
      await expect(other).toBeVisible();
      await expectAccessible(page);
      await page.keyboard.press('Escape');
      await expect(other).toBeHidden();
      await expect(actions).toBeFocused();
    });
  });
}
