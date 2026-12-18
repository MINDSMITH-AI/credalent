import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';

// AIV-P5-005, journey J7 step 5: what search engines and social previews are told, signed out, and that the private
// pages say "noindex". Synthetic jobs published by seed.ts.
const SEEDED = ['Senior AI Engineer'] as const;
const SEEDED_DESCRIPTOR = 'A BNPL fintech';

const jobHrefs = async (page: import('@playwright/test').Page) => {
  const hrefs: Record<string, string> = {};
  for (const title of SEEDED) {
    await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
    // Other specs' approved jobs share the title and are listed too (AIV-P1-668): take seed.ts's, by its descriptor.
    const card = page.getByRole('listitem').filter({ hasText: SEEDED_DESCRIPTOR });
    hrefs[title] = (await card.getByRole('link', { name: title, exact: true }).getAttribute('href')) ?? '';
  }
  return hrefs;
};

test('Scenario: The sitemap lists published jobs and the website pages, and no /candidates/jobs address', async ({
  page,
  request,
}) => {
  const hrefs = await jobHrefs(page);
  const xml = await (await request.get('/sitemap.xml')).text();
  for (const href of Object.values(hrefs)) expect(xml).toContain(`localhost:3200${href}</loc>`);
  expect(xml).toContain('localhost:3200</loc>');
  expect(xml).not.toContain('/candidates/jobs');
});

test('Scenario: Private areas are not indexed: robots.txt and noindex', async ({ page, request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  for (const path of ['/app', '/r/', '/share/', '/candidates/me']) expect(robots).toContain(`Disallow: ${path}`);
  expect(robots).toContain('Sitemap: http://localhost:3200/sitemap.xml');
  await signIn(page);
  await page.goto('/app');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('Scenario: JobPosting data uses public fields only', async ({ page, request }) => {
  const href = (await jobHrefs(page))['Senior AI Engineer'] ?? '';
  await page.goto(href);
  const posting = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
  expect(posting).toMatchObject({
    '@type': 'JobPosting',
    title: 'Senior AI Engineer',
    hiringOrganization: { name: 'confidential' },
    jobLocation: { address: { addressLocality: 'DIFC, Dubai' } },
    baseSalary: { currency: 'AED', value: { minValue: 35_000, maxValue: 48_000, unitText: 'MONTH' } },
  });
  expect(JSON.stringify(posting)).not.toMatch(/BNPL|weight|client/i);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `http://localhost:3200${href}`);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Senior AI Engineer/);
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  const image = await request.get(new URL(og ?? '').pathname);
  expect(image.headers()['content-type']).toBe('image/png');
});
