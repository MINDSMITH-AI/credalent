import { createDb } from '@credalent/db/client';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P2-136 J0: a master data save is live at once: Pia Platform adds, edits and deletes, Mira's Add a job follows,
// and each save is a version in the history. Every save is permanent and recruiter specs read these lists, so this is
// its own project (playwright.config.ts): after the gallery locally; in CI in the publish-unconfigured shard, whose
// database has no gallery run. Locally it saves only with E2E_PUBLISH_CATALOGUE=1. The save rules (stale, fairness,
// soft delete) are tests/integration catalogue-live.test.ts. Synthetic people and catalogue text only.

test.skip(!process.env['CI'] && !process.env['E2E_PUBLISH_CATALOGUE'], 'saves permanent master data versions');

const LEDGER = 'Ledger and double-entry accounting';
const IDEMPOTENT = 'Idempotent payment APIs and retries';

const row = (page: Page, name: string) =>
  page.locator('main tbody tr').filter({ has: page.locator('td:first-child').getByText(name, { exact: true }) });

/** Ends the running eval run as the worker would (no worker runs in e2e; it is tested in tests/integration). */
const finish = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await db.execute(sql`update jobs.catalogue_eval_run set status = 'passed', finished_at = now(), tokens = 1200,
      result = '{"uncovered":[],"tasks":[]}'::jsonb where status = 'running'`);
  } finally {
    await db.$client.end();
  }
};

test('Scenarios: add, edit and delete are live at once, and recruiters follow', async ({ page }) => {
  // One journey through an operator and a recruiter, in one test so a retry never splits it: longer than the default.
  test.setTimeout(120_000);
  await signInOperator(page, 'pia.platform@example.com');

  // A key of its own per attempt, so a retry does not meet the first attempt's pack.
  const id = Date.now().toString(36);
  const added = `Insurance ${id}`;
  await page.goto('/ops/master-data/industry-packs');
  await page.getByRole('button', { name: 'Add a kit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a kit' });
  await dialog.getByLabel('Key').fill(`insurance_${id}`);
  await dialog.getByLabel('English label').fill(added);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, added)).toContainText('Live');

  await page.getByRole('button', { name: `Edit ${added}` }).click();
  const edit = page.getByRole('dialog', { name: 'Edit kit' });
  await edit.getByLabel('English label').fill(`${added} and insurtech`);
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(row(page, `${added} and insurtech`)).toBeVisible();

  // AIV-P1-555: a definition moves through its lifecycle with a reason. Deprecated stays offered, with a warning.
  await page.goto('/ops/master-data/industry-packs/payments_fintech');
  await expect(row(page, IDEMPOTENT)).toBeVisible();
  // Only the first attempt finds it published.
  if (!(await row(page, IDEMPOTENT).textContent())?.includes('Deprecated')) {
    await page.getByRole('button', { name: `Change state of ${IDEMPOTENT}` }).click();
    const state = page.getByRole('dialog', { name: `Change state of ${IDEMPOTENT}` });
    // The open dialog is the new state of the page: axe on it.
    await expectAccessible(page);
    await state.getByRole('radio', { name: /Deprecated/ }).check();
    await state.getByLabel('Reason').fill('Replaced by a clearer definition');
    await state.getByRole('button', { name: 'Change state' }).click();
    await expect(state).toBeHidden();
  }
  await expect(row(page, IDEMPOTENT)).toContainText('Deprecated');
  await expect(page.getByRole('columnheader', { name: /Used by/ })).toContainText('Observed');
  await expectAccessible(page);

  // Archiving is soft: the row stays, marked "Archived", with no actions.
  await expect(row(page, LEDGER)).toBeVisible();
  const remove = page.getByRole('button', { name: `Retire ${LEDGER}` });
  // Only the first attempt finds it live.
  if (await remove.count()) {
    await remove.click();
    await page.getByRole('button', { name: `Confirm retire ${LEDGER}` }).click();
  }
  await expect(row(page, LEDGER)).toContainText('Archived');
  await expect(row(page, LEDGER).getByRole('button')).toHaveCount(0);

  // The eval is a check on the live version, from the keyboard; it blocks nothing.
  await page.goto('/ops/master-data/evaluations');
  await page.getByRole('button', { name: 'Run the eval' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Eval running…' })).toBeVisible();
  await finish();
  await expect(page.getByRole('status').filter({ hasText: 'Eval passed' })).toBeVisible({ timeout: 15_000 });
  const runs = page.getByRole('table', { name: 'Past eval runs' }).locator('tbody tr');
  await expect(runs.first()).toContainText('pia.platform');

  // Each save is a version in the history.
  await page.goto('/ops/master-data/versions');
  const newest = page.getByRole('table', { name: 'Published master data versions' }).getByRole('row').nth(1);
  await expect(newest).toContainText('Saved in master data');
  await expect(newest).toContainText('pia.platform');
  await expectAccessible(page);

  // Mira's Add a job offers the new pack on her next request.
  await page.context().clearCookies();
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await page.getByLabel('Job type').selectOption({ label: 'Software engineering' });
  await page.getByLabel('Job title').fill(`Studio Tools Engineer ${id}`);
  await page.getByLabel('Location').fill('Al Quoz studio');
  await page
    .getByLabel('Job description')
    .fill('You will build the internal tools our studio team uses to plan their week.');
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await page.getByText('Add industry competencies').click();
  const packs = page.getByRole('list', { name: 'Industries' }).getByRole('button');
  await expect(packs.filter({ hasText: `${added} and insurtech` })).toHaveCount(1);

  // AIV-P1-555: the archived competency is no longer offered, the deprecated one still is, with its warning.
  await page.getByRole('list', { name: 'Industries' }).getByRole('button', { name: 'Payments and fintech' }).click();
  await expect(page.getByText(IDEMPOTENT)).toBeVisible();
  await expect(page.getByText('Deprecated: choose its replacement')).toBeVisible();
  await expect(page.getByText(LEDGER)).toHaveCount(0);
});
