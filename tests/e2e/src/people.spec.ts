import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { seededScore } from './demo.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-048: Candidates (all jobs). AP's workspace "Demo" has the seeded Senior AI Engineer ranking (seed.ts). Other
// specs add packs and interview choices in it, so the next step and stage are not asserted here; the fold, filters,
// search and "All people" are features/people's tests and tests/integration/src/all-people.test.ts.
const AP = 'ap@example.com';

const personRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

test('Scenario: All jobs: opened from the sidebar, Sara appears once with her evidence score', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Candidates' }).click();
  await expect(page).toHaveURL(/\/app\/candidates$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Candidates' })).toBeVisible();
  await expectAccessible(page);

  const sara = personRow(page, 'Sara Al Qahtani');
  await expect(sara).toHaveCount(1);
  await expect(sara).toContainText('Senior AI Engineer');
  const score = await seededScore('Sara Al Qahtani');
  await expect(sara).toContainText(String(score.backed));
  await expect(sara).toContainText(`up to ${score.upTo} if claims hold`);
  await expect(sara.getByRole('link', { name: 'Sara Al Qahtani', exact: true })).toHaveAttribute(
    'href',
    /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/,
  );
});
