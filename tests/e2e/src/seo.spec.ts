import { expect, test } from '@playwright/test';

// AIV-P5-005, journey J7 step 5: what search engines and social previews are told about a published job. The sitemap,
// robots.txt and noindex are unit and integration tests (app/publicPages.test.tsx, public-jobs.test.ts, robots.test.ts).
// Synthetic jobs published by seed.ts.

test('Scenario: JobPosting data uses public fields only', async ({ page, request }) => {
  await page.goto(`/jobs?q=${encodeURIComponent('Senior AI Engineer')}`);
  // Other specs' approved jobs share the title and are listed too (AIV-P1-668): take seed.ts's, by its descriptor.
  const card = page.getByRole('listitem').filter({ hasText: 'A BNPL fintech' });
  const href = (await card.getByRole('link', { name: 'Senior AI Engineer', exact: true }).getAttribute('href')) ?? '';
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
