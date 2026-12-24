import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-023, J2 step: act on Inbox selections, after a preview. Rania's workspace "Inbox Co" (seed.ts) has the Inbox
// artboard's applicants. Views, rows, order, paging and flags are tested in apps/web features/inbox; who may open the
// Inbox in features/shell; isolation on PostgreSQL (tests/integration intake, assessment-worker).
const RANIA = 'rania.inbox@example.com';

const personRow = (page: Page, name: string) =>
  page
    .getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' })
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });

// It moves synthetic applicants 22 to 24 out of Inbox Co. Fatima and Tarek's own move, the audit, the 403 and
// the partial failure are proven on PostgreSQL (tests/integration/src/choose-for-interview.test.ts).
// No retry: the first attempt moves its applicants, so a retry could only fail on their absence and hide the real error.
test.describe('Inbox bulk actions', () => {
  test.describe.configure({ retries: 0 });

  test('Scenario: select, preview, then Assess fully and Save for later', async ({ page }) => {
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    const preview = (title: RegExp) => page.getByRole('dialog', { name: title });

    // Assess fully: both leave the Inbox once confirmed.
    for (const name of ['Synthetic applicant 24', 'Synthetic applicant 23'])
      await page.getByRole('checkbox', { name: `Select ${name}` }).check();
    await bar.getByRole('button', { name: 'Assess fully' }).click();
    const assess = preview(
      /^Assess 2 people fully for their best-fit job\. Their repositories and links are read and their evidence is scored\. Nothing is sent to them\.$/,
    );
    await expect(assess).toContainText('Synthetic applicant 24');
    await expectAccessible(page);
    await assess.getByRole('button', { name: 'Assess fully' }).click();
    await expect(page.getByText('2 people moved to full assessment.')).toBeVisible();
    await expect(personRow(page, 'Synthetic applicant 24')).toHaveCount(0);
    await expect(personRow(page, 'Synthetic applicant 23')).toHaveCount(0);
    await expect(bar).toHaveCount(0);

    // Save for later: he leaves the Inbox, and nothing is sent.
    await page.getByRole('checkbox', { name: 'Select Synthetic applicant 22' }).check();
    await bar.getByRole('button', { name: 'Save for later' }).click();
    const pool = preview(/^1 person leaves the Inbox and is saved for later/);
    await expect(pool).toContainText('They are not contacted.');
    await pool.getByRole('button', { name: 'Save for later' }).click();
    await expect(page.getByText('1 person saved for later.')).toBeVisible();
    await expect(personRow(page, 'Synthetic applicant 22')).toHaveCount(0);
  });
});
