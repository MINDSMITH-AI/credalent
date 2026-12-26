import { expect, type Page } from '@playwright/test';
import { test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-492: no public link is a 404. What the notices say and sign-up does not promise are documents.test.ts and
// signup.test.ts. Signed out only.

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
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'When a recruiter uses ChatGPT or Claude' })).toBeVisible();
  await expectAccessible(page);
});

/** Same-site paths (no anchors, mailto or other sites) a page links to. */
async function links(page: Page) {
  const all = await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const origin = new URL(page.url()).origin;
  return all.filter((h) => h.startsWith(origin)).map((h) => new URL(h).pathname);
}
