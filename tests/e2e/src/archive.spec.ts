import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

// AIV-P2-140: Archive and restore on Candidates, "All people", and on the profile. Lukas Brandt (talent pool, no spec
// reads him) is archived and restored within each test, so other specs never see him archived for long. Sara Al
// Qahtani has seeded Round 1 interviews, so she is only ever previewed here, never confirmed. The live-process rule,
// the Inbox, the restore on arrival, the merge rule, RLS and the 403 are proven on PostgreSQL in
// tests/integration/src/archive-restore.test.ts.
const AP = 'ap@example.com';
const LUKAS = 'Lukas Brandt';

const personRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

async function allPeople(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates?view=all');
  await expect(personRow(page, LUKAS)).toHaveCount(1);
  await hydrated(page.getByLabel('Search by name or email'));
}

async function restoreLukas(page: Page) {
  await page.getByRole('radio', { name: 'Archived' }).check();
  await expect(personRow(page, LUKAS)).toHaveCount(1);
  await page.getByRole('button', { name: `Restore ${LUKAS}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore 1 person' });
  await dialog.getByLabel('Reason').fill('Back in the shortlist pool');
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('1 person restored.')).toBeVisible();
  await expect(personRow(page, LUKAS)).toHaveCount(0);
}

test('Scenario: Archive one person after a preview, by keyboard, then Restore', async ({ page }) => {
  await allPeople(page);
  await page.getByRole('button', { name: `Archive ${LUKAS}` }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Archive 1 person' });
  await expect(dialog).toContainText(LUKAS);
  await expect(dialog).toContainText('Nothing is sent or deleted, and no score or stage changes.');
  await expect(dialog).toContainText('Nothing changes until you confirm.');
  // Confirming with no reason changes nothing.
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(dialog.getByText('Give a reason')).toBeVisible();
  await dialog.getByLabel('Reason').focus();
  await page.keyboard.type('Moved abroad');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 person archived.')).toBeVisible();
  await expect(personRow(page, LUKAS)).toHaveCount(0);

  await page.getByRole('radio', { name: 'Archived' }).check();
  const row = personRow(page, LUKAS);
  await expect(row).toContainText(/Archived by .+ on \d{1,2} \w{3} \d{4}: Moved abroad/);
  // The profile still opens, with the icon and the word.
  await row.getByRole('link', { name: LUKAS }).click();
  await expect(page.getByRole('heading', { level: 1, name: LUKAS })).toBeVisible();
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  await page.goto('/app/candidates?view=all');
  await hydrated(page.getByLabel('Search by name or email'));
  await restoreLukas(page);
  await page.getByRole('radio', { name: 'Active' }).check();
  await expect(personRow(page, LUKAS)).toHaveCount(1);
});

test('Scenario: Several people at once: the preview names who is in a live process, and only the others are archived', async ({
  page,
}) => {
  await allPeople(page);
  await page.getByRole('checkbox', { name: `Select ${LUKAS}` }).check();
  await page.getByRole('checkbox', { name: 'Select Sara Al Qahtani' }).check();
  await page.getByRole('region', { name: 'Bulk actions' }).getByRole('button', { name: 'Archive' }).click();
  const dialog = page.getByRole('dialog', { name: 'Archive 1 person' });
  await expect(dialog).toContainText('1 person will be archived:');
  // Checked before anything is confirmed, so Sara is never archived by this spec.
  await expect(dialog).toContainText(/Sara Al Qahtani is in a live process on .+\. Record the decision first\./);
  await dialog.getByLabel('Reason').fill('Not hiring for this now');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('1 person archived.')).toBeVisible();
  await expect(personRow(page, LUKAS)).toHaveCount(0);
  await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
  await restoreLukas(page);
});

test('Scenario: Archive and Restore from the profile', async ({ page }) => {
  await allPeople(page);
  await personRow(page, LUKAS).getByRole('link', { name: LUKAS }).click();
  await expect(page.getByRole('heading', { level: 1, name: LUKAS })).toBeVisible();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Archive 1 person' });
  await dialog.getByLabel('Reason').fill('Moved abroad');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  const back = page.getByRole('dialog', { name: 'Restore 1 person' });
  await back.getByLabel('Reason').fill('Back in the UAE');
  await back.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('Archived', { exact: true })).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on the archive preview and the Archived filter (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await allPeople(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('button', { name: `Archive ${LUKAS}` }).click();
    await expect(page.getByRole('dialog', { name: 'Archive 1 person' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('radio', { name: 'Archived' }).check();
    await expect(page.getByText('Nobody is archived.').or(page.getByRole('row').nth(1))).toBeVisible();
    await expectAccessible(page);
  });
}
