import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-382, a J1 step: the recruiter opens Your account from the avatar in the top bar and sees her profile:
// display name (editable), email (read only), the workspace's time zone and language (read only, and says so). Saving
// the name shows it across the workspace and is audited with her id and no name. With no connected apps the section
// shows the Packs empty state. Her email is never in the address or the page title. The save's gate and transaction:
// apps/web/src/features/account/services/saveDisplayName.test.ts and tests/integration/src/display-name.test.ts.
test.describe.configure({ mode: 'serial' });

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
  await hydrated(page.getByRole('button', { name: 'Save profile' }));
}

test('Scenario: Your account profile is complete and accessible at 1280 px (light)', async ({ page }) => {
  await open(page);
  // Privacy: the address and the title carry neither the email nor a name.
  expect(page.url()).not.toContain(encodeURIComponent(email));
  expect(page.url()).not.toContain('example.com');
  await expect(page).toHaveTitle(/^Your account/);
  expect(await page.title()).not.toContain(email);
  await expect(page.getByLabel('Display name')).toBeEditable();
  // The read-only values are text, not fields.
  await expect(page.getByRole('region', { name: 'Profile' }).getByText(email)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveCount(0);
  await expectAccessible(page);
});

test('Scenario: Saving changes the display name across the workspace and is audited', async ({ page }) => {
  await open(page);
  const name = page.getByLabel('Display name');
  // An empty name is refused in words and nothing is saved.
  await name.fill('   ');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter a display name' })).toBeVisible();
  expect(await audited()).toEqual([]);
  // Keyboard: type, Enter saves.
  await name.fill('Ayesha Perera');
  await name.press('Enter');
  await expect(page.getByText('Profile saved.')).toBeVisible();
  // The shell names her by the new name on the next screen.
  await page.goto('/app');
  await expect(
    page.getByRole('banner').getByRole('link', { name: /^Your account, signed in as Ayesha Perera/ }),
  ).toBeVisible();
  expect(await audited()).toEqual([{ actor_id: userId, after: { field: 'displayName' } }]);
});
