import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';

// AIV-P5-005, journey J7 step 5: what search engines and social previews are told, signed out, and that the private
// pages say "noindex". Synthetic jobs published by seed.ts.
const SEEDED = [
  'Senior AI Engineer',
  'QA Automation Engineer',
  'Senior Product Manager, Payments',
  'Real Estate Sales Consultant',
  'Senior Software Engineer, Banking',
] as const;

const jobHrefs = async (page: import('@playwright/test').Page) => {
  await page.goto('/jobs');
  const hrefs: Record<string, string> = {};
  for (const title of SEEDED) {
    hrefs[title] = (await page.getByRole('link', { name: title, exact: true }).first().getAttribute('href')) ?? '';
  }
  return hrefs;
};

test('Scenario: Each page has its own title and description', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Credalent · Hire on evidence, not claims.');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'http://localhost:3200');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /reads the work candidates/);
});

test('Scenario: Social preview images: the home score card', async ({ page, request }) => {
  await page.goto('/');
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(og).toMatch(/opengraph-image/);
  const image = await request.get(new URL(og ?? '').pathname);
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toBe('image/png');
});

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

test('The job titled "Payments" is not mistaken for one that asks applicants to pay', async ({ page }) => {
  await page.goto((await jobHrefs(page))['Senior Product Manager, Payments'] ?? '');
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
});
