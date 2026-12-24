import { expect, test, type Page } from '@playwright/test';
import { signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { PIA } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P5-039: the operator console's feature master at /ops/billing/features (artboard 5.1). Each run adds its own
// stamped synthetic feature, so a reused local database works and the seeded list's
// exact counts are proven in tests/integration/src/feature-master.test.ts, refused fields in FeatureMaster.test.tsx, who is
// refused in features/page.test.tsx and server/operator.test.ts. The pilot's 404 is in pilot-mode.pilot.spec.ts. Synthetic names only.

const row = (page: Page, key: string) => page.getByRole('row').filter({ hasText: key });

test('J0: the operator adds a feature after a preview, renames it, and the key stays', async ({ page }) => {
  const key = `interviews.transcripts${Date.now()}`;
  await signInOperator(page, PIA);

  // Scenario: The list shows the seeded master
  await page.goto('/ops/billing/features');
  await expect(page.getByRole('heading', { level: 1, name: 'Feature master' })).toBeVisible();
  await expect(row(page, 'evidence.checks')).toContainText('Monthly quota');
  await expect(row(page, 'evidence.checks')).toContainText('POST /api/evidence/check');
  await expect(row(page, 'core.members')).toContainText('Members');
  await expect(row(page, 'core.jobs')).toContainText('Live jobs');

  // Scenario: Add a feature after a preview
  await page.getByRole('button', { name: 'Add a feature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add this feature?' });
  await dialog.getByLabel('Label').fill('Interview transcripts');
  await dialog.getByLabel('Key').fill(key);
  await choose(dialog.getByLabel('Group'), 'interviews');
  await choose(dialog.getByLabel('Type'), 'on_off');
  await dialog.getByLabel('Routes it guards').fill('/interviews/:id');
  await expect(dialog.getByRole('region', { name: 'Preview' })).toContainText(key);
  await expect(row(page, key)).toHaveCount(0); // nothing saved yet
  await dialog.getByLabel('Reason').fill('New paid feature');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, key)).toContainText('Interview transcripts');
  await expect(row(page, key)).toContainText('On or off');

  // Scenario: Renaming changes the label only
  await row(page, key).getByRole('button', { name: 'Edit Interview transcripts' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit Interview transcripts?' });
  await expect(editor.getByLabel('Key')).toBeDisabled();
  await editor.getByLabel('Label').fill('Meeting transcripts');
  await editor.getByLabel('Reason').fill('One name per thing');
  await editor.getByRole('button', { name: 'Confirm' }).click();
  await expect(editor).toBeHidden();
  await expect(row(page, key)).toContainText('Meeting transcripts');
  await expect(row(page, key)).toContainText(key);
  await expectAccessible(page);
});
