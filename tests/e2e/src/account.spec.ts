import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-382, a J1 step: the recruiter opens Your account from the labelled entry in the top bar and sees her profile:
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

for (const width of [390, 1280])
  for (const theme of themes)
    test(`Scenario: Your account profile is complete and accessible at ${width} px (${theme})`, async ({
      page,
      context,
      baseURL,
    }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      // Privacy: the address and the title carry neither the email nor a name.
      expect(page.url()).not.toContain(encodeURIComponent(email));
      expect(page.url()).not.toContain('example.com');
      await expect(page).toHaveTitle(/^Your account/);
      expect(await page.title()).not.toContain(email);
      await expect(page.getByLabel('Display name')).toBeEditable();
      await expect(page.getByLabel('Email')).toHaveValue(email);
      await expect(page.getByLabel('Email')).not.toBeEditable();
      await expect(page.getByLabel('Time zone')).toHaveValue('Gulf time');
      await expect(page.getByLabel('Language')).toHaveValue('English');
      await expect(page.getByText('Your workspace sets the time zone and language', { exact: false })).toBeVisible();
      // The Packs empty state: a bordered card with one line and one way forward.
      await expect(page.getByText('No apps are connected to your account.', { exact: false })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Go to Integrations' })).toBeVisible();
      await expectAccessible(page);
    });

test('Scenario: The labelled entry is in the top bar from 768 px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, { email });
  const entry = page.getByRole('banner').getByRole('link', { name: /^Your account/ });
  await expect(entry).toContainText('Your account');
  await expect(entry).toHaveAttribute('href', '/app/account');
});

test('Scenario: Saving changes the display name across the workspace and is audited', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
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
