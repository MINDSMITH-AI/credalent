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
  // A version no other run holds: the platform-wide log keeps earlier runs' entries and has one per version.
  const stamp = Date.now();
  const version = `20${String(10 + (stamp % 15)).padStart(2, '0')}.${String(1 + (stamp % 12)).padStart(2, '0')}`;
  const sentence = `Interview scorecards now cite the question they answer (run ${String(stamp).slice(-4)}).`;

  await signInOperator(page, PIA);
  await page.goto('/ops/quality');
  const log = page.getByRole('region', { name: 'Model change log' });
  const add = log.getByRole('button', { name: 'Add a change' });
  await hydrated(add);
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Add a change' });
  await dialog.getByLabel('Version').fill(version);
  await dialog.getByLabel('Release date').fill('2026-10-07');
  await dialog.getByLabel('What changed').fill(sentence);
  await dialog.getByRole('button', { name: 'Preview' }).press('Enter');
  await dialog.getByRole('button', { name: 'Add to the log' }).click();
  await expect(dialog).toBeHidden();
  await expect(log.getByText(`${version} added to the log.`)).toBeVisible();
  await expect(log.getByRole('listitem').filter({ hasText: sentence })).toContainText(`${version} · 7 Oct`);
  await expectAccessible(page);

  const db = createDb(databaseUrl, { max: 1 });
  try {
    const rows = await db.execute(sql`select sentence from ops.model_change_log where version = ${version}`);
    expect([...rows]).toEqual([{ sentence }]);
  } finally {
    await db.$client.end();
  }
  await page.goto('/ops/audit');
  await expect(page.getByRole('table').getByText('Model change added').first()).toBeVisible();
});
