import { expect, type Page } from '@playwright/test';
import { test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-492: Privacy, Terms and Contact exist, sign-up promises no CV check among its features, and no public link is a 404.
// Signed out only.

const notices = [
  { link: 'Privacy', path: '/privacy' },
  { link: 'Terms', path: '/terms' },
  { link: 'Contact', path: '/contact' },
] as const;

for (const { link, path } of notices) {
  test(`Scenario: the website footer's "${link}" opens ${path} with a "Last updated" date`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: link, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1, name: link })).toBeVisible();
    await expect(page.getByText(/^Last updated \d{1,2} \w+ \d{4}$|^Last updated \w+ \d{1,2}, \d{4}$/)).toBeVisible();
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme });
      await expectAccessible(page);
    }
    await page.setViewportSize({ width: 390, height: 800 });
    await expectAccessible(page);
  });
}

test('Scenario: the privacy notice says where data stays, the AI disclosure and how to ask for deletion', async ({
  page,
}) => {
  await page.goto('/privacy');
  await expect(
    page.getByText('database and files are in Microsoft Azure UAE North, in the UAE', { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText('Credalent uses AI to summarise evidence for the recruiter. A person makes every decision.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your rights' })).toBeVisible();
  await expect(page.getByText('copy of your data or for it to be deleted', { exact: false })).toBeVisible();
});

test('Scenario: candidate signup does not promise a CV check', async ({ page }) => {
  await page.goto('/candidates/signup');
  await expect(page.getByText('What you get, free')).toBeVisible();
  await expect(page.getByRole('main').getByText(/CV (check|matches)/i)).toHaveCount(0);
});

test('Scenario: every link on the public pages resolves', async ({ page, request }) => {
  const hrefs = new Set<string>();
  for (const path of ['/', '/candidates', '/candidates/signup', '/jobs']) {
    expect((await page.goto(path))?.ok(), path).toBe(true);
    for (const href of await links(page)) hrefs.add(href);
  }
  expect(hrefs.size).toBeGreaterThan(0);
  const broken: string[] = [];
  for (const href of hrefs) if ((await request.get(href)).status() === 404) broken.push(href);
  expect(broken).toEqual([]);
});

/** Same-site paths (no anchors, mailto or other sites) a page links to. */
async function links(page: Page) {
  const all = await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const origin = new URL(page.url()).origin;
  return all.filter((h) => h.startsWith(origin)).map((h) => new URL(h).pathname);
}
