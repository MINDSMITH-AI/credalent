import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { hydrated, themes } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-353, "A workspace in another zone shows its own": the admin of a Gulf workspace sets the time zone in Settings
// with a reason; every time then reads in that zone, named ("London time", never "Asia/Dubai" or "UTC"). A recruiter
// reads the zone only. The module's rules (admin only, audited, row-level security) are
// tests/integration/src/workspaces.test.ts; the action's gate is features/settings/services/setTimeZone.test.ts.
test.describe.configure({ mode: 'serial' });

let admin: string;
let recruiter: string;
let workspaceId: string;
let name: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  admin = `ayesha+zone-${stamp}@example.com`;
  recruiter = `zaid+zone-${stamp}@example.com`;
  name = `Meridian Talent zone ${stamp}`;
  ({ workspaceId } = await approvedWorkspace(admin, name));
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const recruiterId = await syntheticUser(db, recruiter);
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${recruiterId}, 'recruiter', 'active')`),
    );
  } finally {
    await db.$client.end();
  }
});

const zone = (page: Page) => page.getByTestId('time-zone');
const changeButton = (page: Page) => zone(page).locator('..').getByRole('button', { name: 'Change', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: `Preview: change the time zone for ${name}` });

async function openSettings(page: Page, email: string) {
  await signIn(page, { email });
  await page.goto('/app/settings#defaults');
  await expect(zone(page)).toBeVisible();
}

async function audited() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => [
      ...(await tx.execute<{ note: string; after: { timeZone?: string } }>(
        sql`select note, after from audit.entry where action = 'workspace.settings_changed' and after ? 'timeZone'`,
      )),
    ]);
  } finally {
    await db.$client.end();
  }
}

for (const theme of themes)
  for (const width of [390, 1280])
    test(`Scenario: The time zone row works by keyboard and is accessible at ${width} px (${theme})`, async ({
      page,
      context,
      baseURL,
    }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await page.setViewportSize({ width, height: 900 });
      await openSettings(page, admin);
      await hydrated(changeButton(page));
      await expect(zone(page)).toHaveText('Gulf time');
      await expect(async () => {
        await changeButton(page).focus();
        await page.keyboard.press('Enter');
        await expect(dialog(page)).toBeVisible({ timeout: 1000 });
      }).toPass();
      await expectAccessibleInBothThemes(page);
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
      await expect(changeButton(page)).toBeFocused();
      expect(await audited()).toEqual([]);
    });

test('Scenario: The admin changes it with a reason, audited, and times read in the new zone', async ({ page }) => {
  await openSettings(page, admin);
  await hydrated(changeButton(page));
  await changeButton(page).click();
  await dialog(page).getByLabel('Time zone').selectOption({ label: 'London time' });
  await dialog(page).getByRole('button', { name: 'Change time zone' }).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Enter a reason.');
  expect(await audited()).toEqual([]);
  await dialog(page).getByLabel('Reason').fill('Head office is in London');
  await dialog(page).getByRole('button', { name: 'Change time zone' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(zone(page)).toHaveText('London time');
  expect(await audited()).toEqual([{ note: 'Head office is in London', after: { timeZone: 'Europe/London' } }]);
  // Every screen now names the new zone, never an IANA name or "UTC".
  await page.goto('/app/interviews');
  await expect(page.getByText('Europe/London')).toHaveCount(0);
  await expect(page.getByText(/\(UTC\)|Gulf time/)).toHaveCount(0);
  await expect(page.getByText('London time').first()).toBeVisible();
});

test('Scenario: A recruiter reads the zone, with no button', async ({ page }) => {
  await openSettings(page, recruiter);
  await expect(zone(page)).toHaveText('London time');
  await expect(page.getByText('Only an admin can change the time zone.')).toBeVisible();
  await expect(changeButton(page)).toHaveCount(0);
});
