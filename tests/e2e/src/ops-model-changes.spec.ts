import { createDb } from '@credalent/db/client';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signInOperator } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { PIA } from './workspaces.ts';

// AIV-P5-073: an operator adds a model change on Scoring quality after a preview, and it is stored and audited. The
// list, the refusals, the empty state and the correction are component tests (ModelChanges.test.tsx) and
// modules/ops; the role, the audit and the grants are tests/integration/src/ops-model-changes.test.ts and
// operator.test.ts. Synthetic.

test('Feature: Model change log: add a change after a preview', async ({ page }) => {
  const db = createDb(databaseUrl, { max: 1 });
  const stored = (version: string) =>
    db.execute(sql`select sentence from ops.model_change_log where version = ${version}`);
  // The month after the newest one stored (the log is platform-wide, one entry a version), released today, so it is
  // listed first even after an earlier run.
  const [newest] = await db.execute<{ version: string | null }>(
    sql`select max(version) as version from ops.model_change_log`,
  );
  const [year = 2030, month = 0] = newest?.version?.split('.').map(Number) ?? [];
  const version = month === 12 ? `${year + 1}.01` : `${year}.${String(month + 1).padStart(2, '0')}`;
  const sentence = `Interview scorecards now cite the question they answer (${version}).`;
  const corrected = `Interview scorecards cite their question (${version}).`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

  await signInOperator(page, PIA);
  await page.goto('/ops/quality');
  const log = page.getByRole('region', { name: 'Model change log' });
  const add = log.getByRole('button', { name: 'Add a change' });
  await hydrated(add);
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Add a change' });
  await dialog.getByLabel('Version').fill(version);
  await dialog.getByLabel('Release date').fill(today);
  await dialog.getByLabel('What changed').fill(sentence);
  await dialog.getByRole('button', { name: 'Preview' }).press('Enter');
  await dialog.getByRole('button', { name: 'Add to the log' }).click();
  await expect(dialog).toBeHidden();
  await expect(log.getByText(`${version} added to the log.`)).toBeVisible();
  const first = log.getByRole('listitem').first();
  await expect(first).toContainText(sentence);
  await expect(first).toContainText(version);
  await expectAccessible(page);

  await first.getByRole('button', { name: `Correct ${version}` }).click();
  const card = page.getByRole('dialog', { name: `Correct ${version}` });
  await card.getByLabel('What changed').fill(corrected);
  await card.getByLabel('Reason').fill('Fewer words');
  await card.getByRole('button', { name: 'Save correction' }).click();
  await expect(card).toBeHidden();
  await expect(first).toContainText(corrected);

  try {
    expect([...(await stored(version))]).toEqual([{ sentence: corrected }]);
  } finally {
    await db.$client.end();
  }
  await page.goto('/ops/audit');
  await expect(page.getByRole('table').getByText('Model change added').first()).toBeVisible();
});
