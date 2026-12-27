import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-382, a J1 step: the recruiter opens Your account from the avatar in the top bar and saves her display name,
// which shows across the workspace and is audited with her id and no name. The fields are ProfileSection.test.tsx; the
// save's gate and transaction are saveDisplayName.test.ts and tests/integration/src/display-name.test.ts.
let email: string;
let workspaceId: string;
let userId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  email = `ayesha+account-${stamp}@example.com`;
  ({ workspaceId, creatorUserId: userId } = await approvedWorkspace(email, `Meridian Talent account ${stamp}`));
});

async function audited() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => [
      ...(await tx.execute<{ actor_id: string; after: unknown }>(
        sql`select actor_id, after from audit.entry where action = 'member.display_name_changed'`,
      )),
    ]);
  } finally {
    await db.$client.end();
  }
}

async function open(page: Page) {
  await signIn(page, { email });
  await page
    .getByRole('banner')
    .getByRole('link', { name: /^Your account/ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  await hydrated(page.getByRole('button', { name: 'Save', exact: true }));
}

test('Scenario: Saving changes the display name across the workspace and is audited', async ({ page }) => {
  await open(page);
  await expectAccessible(page);
  // Privacy: the address carries neither the email nor a name.
  expect(page.url()).not.toContain('example.com');
  await page.getByLabel('Display name').fill('Ayesha Perera');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  // The shell names her by the new name on the next screen.
  await page.goto('/app');
  await expect(
    page.getByRole('banner').getByRole('link', { name: /^Your account, signed in as Ayesha Perera/ }),
  ).toBeVisible();
  expect(await audited()).toEqual([{ actor_id: userId, after: { field: 'displayName' } }]);
});
