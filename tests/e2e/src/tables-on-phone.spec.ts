import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-357: below 640 px the recruiter tables are cards (the shared DataTable `stackBelow`); at 1280 px they are the
// same tables as before. AP's workspace "Demo" has the Senior AI Engineer job with eight candidates in its ranking (seed.ts);
// Rania's "Inbox Co" has the Inbox artboard's applicants (inbox.spec.ts); AP is the admin of "Demo", so Settings
// members lists at least AP. The gallery's stacked state is in gallery.spec.ts.

const RANIA = 'rania.inbox@example.com';
const cards = (page: Page) => page.locator('li[data-card]');
// Not the stage chart's screen-reader table (AIV-P1-035): it holds the chart's figures, not rows of a list.
const tables = (page: Page) =>
  page.getByRole('table').filter({ hasNot: page.getByText('The chart as a table', { exact: true }) });
const noSideScroll = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function jobId(page: Page) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).first().click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  return /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
}

const pages = [
  { name: 'Jobs', email: AP, path: () => '/app/jobs', title: 'Senior AI Engineer', action: true },
  { name: 'Inbox', email: RANIA, path: () => '/app/inbox', title: 'Fatima Al Hammadi', action: true },
  {
    name: 'Ranking',
    email: AP,
    path: (id: string) => `/app/jobs/${id}/candidates`,
    title: 'Sara Al Qahtani',
    action: false,
  },
  { name: 'Settings members', email: AP, path: () => '/app/settings/members', title: '', action: true },
];

for (const theme of themes) {
  test.describe(`${theme} theme`, () => {
    for (const { name, email, path, title, action } of pages) {
      test(`Scenario: ${name} stacks as cards at 390 px and stays a table at 1280 px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width: 1280, height: 800 });
        await signIn(page, { email });
        await page.goto(path(path.length > 0 ? await jobId(page) : ''));
        await expect(tables(page).first()).toBeVisible();
        await expect(cards(page)).toHaveCount(0);

        await page.setViewportSize({ width: 390, height: 800 });
        await expect(cards(page).filter({ hasText: title }).first()).toBeVisible();
        await expect(tables(page)).toHaveCount(0);
        await noSideScroll(page);
        if (action) {
          // The row action is a button of at least 44 px, inside the viewport.
          const box = await page.locator('[data-card-action] :is(a, button)').first().boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(44);
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
        }
        await expectAccessible(page);
      });
    }

    // The scoring guide reads as a list of rows at every width (R-Rubric, AIV-P1-508); its edit mode is the table that
    // stacks as cards on a phone.
    test('Scenario: The scoring guide fits 390 px, read and in edit mode as cards', async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 390, height: 800 });
      await signIn(page, { email: AP });
      await page.goto(`/app/jobs/${await jobId(page)}/rubric`);
      await expect(page.getByRole('list', { name: 'What the job needs' })).toBeVisible();
      await noSideScroll(page);
      await page.getByRole('button', { name: 'Edit scoring guide' }).click();
      await expect(cards(page).first()).toBeVisible();
      await expect(tables(page)).toHaveCount(0);
      await noSideScroll(page);
      await expectAccessible(page);
      await page.getByRole('button', { name: 'Cancel' }).click();
    });

    test('Scenario: A ranking card keeps its score, basis and every candidate; two cards open Compare', async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 390, height: 800 });
      await signIn(page, { email: AP });
      const id = await jobId(page);
      await page.goto(`/app/jobs/${id}/candidates`);
      await expect(cards(page)).toHaveCount(8);
      // The score, its basis and the claim range in words, on the card (AGENTS.md 1.6, 1.7): one notation, "85 of 100
      // backed by evidence · up to 95 if claims hold" (AIV-P1-328).
      const score = cards(page)
        .first()
        .getByRole('img', { name: /^\d+ of 100 backed by evidence · up to \d+(–\d+)? if claims hold$/ });
      await expect(score).toBeVisible();
      for (const name of ['Sara Al Qahtani', 'Arjun Menon']) {
        const box = page.getByRole('checkbox', { name: `Select ${name}` });
        await expect(async () => {
          await box.check({ timeout: 1000 });
        }).toPass();
      }
      // The selection is announced by the bulk bar's status, and Compare opens with the two.
      const bar = page.getByRole('region', { name: 'Bulk actions' });
      await expect(bar.getByRole('status')).toHaveText('2 selected');
      await bar.getByRole('button', { name: 'Compare' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Compare candidates' })).toBeVisible();
      // The URL carries opaque ids only.
      await expect(page).toHaveURL(/\/app\/jobs\/[0-9a-f-]{36}\/compare\?ids=[0-9a-f-]{36},[0-9a-f-]{36}$/);
    });

    test('Scenario: The ranking match chart scrolls sideways in a named region with a fade, by keyboard', async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 390, height: 800 });
      await signIn(page, { email: AP });
      const id = await jobId(page);
      await page.goto(`/app/jobs/${id}/candidates`);
      const region = page.getByRole('region', { name: 'Scroll sideways to see the whole chart' });
      await region.scrollIntoViewIfNeeded();
      expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await region.focus();
      await expect(region).toBeFocused();
      await page.keyboard.press('ArrowRight');
      // The browser animates a key scroll, so wait for it to start.
      await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      await noSideScroll(page);
      await expectAccessible(page);
    });
  });
}
