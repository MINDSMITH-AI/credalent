import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-227, a J1 step: the admin of "Meridian Talent" turns ChatGPT and Claude on in Settings > Integrations, after a
// preview that says what leaves the UAE and what never does, with a reason; the row then says "On" and the audit log
// has the change. Its own workspace, so no other spec's pages change. That a recruiter only reads it is
// IntegrationsSection.test.tsx and setConnector.test.ts.
let admin: string;
let workspaceId: string;
let name: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  admin = `ayesha+connector-${stamp}@example.com`;
  name = `Meridian Talent ${stamp}`;
  ({ workspaceId } = await approvedWorkspace(admin, name));
});

/** The connector's audit entries, read in this spec's workspace. */
async function audited() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => [
      ...(await tx.execute<{ action: string; actor_type: string; note: string; occurred_at: string }>(
        sql`select action, actor_type, note, occurred_at from audit.entry where action like 'workspace.connector_%'`,
      )),
    ]);
  } finally {
    await db.$client.end();
  }
}

async function open(page: Page, email: string) {
  await signIn(page, { email });
  await page.goto('/app/settings#integrations');
  await expect(page.getByRole('heading', { level: 2, name: 'Integrations' })).toBeInViewport();
}

/** The row's state: the word beside its icon ("On" or "Off"). */
const state = (page: Page, word: 'On' | 'Off') => page.getByRole('main').getByText(word, { exact: true });
const turnOn = (page: Page) => page.getByRole('button', { name: 'Turn on' });
const dialog = (page: Page) => page.getByRole('dialog', { name: `Preview: turn on ChatGPT and Claude for ${name}` });

test('Scenario: The admin turns it on after a preview', async ({ page }) => {
  await open(page, admin);
  await expect(async () => {
    await turnOn(page).click();
    await expect(dialog(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  const preview = dialog(page);
  await expect(preview.getByText(/^What leaves the UAE when a recruiter asks for it: job details/)).toBeVisible();
  await expect(preview.getByText(/^What never leaves: contact details, CVs, files/)).toBeVisible();
  await expectAccessible(page);

  // Confirm with no reason writes nothing and says so.
  await preview.getByRole('button', { name: 'Turn on' }).click();
  await expect(preview.getByRole('alert')).toHaveText('Enter a reason.');
  expect(await audited()).toEqual([]);

  await preview.getByLabel('Reason').fill('Pilot recruiters asked for it');
  await preview.getByRole('button', { name: 'Turn on' }).click();
  await expect(preview).toBeHidden();
  await expect(state(page, 'On')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();
  const entries = await audited();
  expect(entries.map(({ action, actor_type, note }) => ({ action, actor_type, note }))).toEqual([
    { action: 'workspace.connector_enabled', actor_type: 'user', note: 'Pilot recruiters asked for it' },
  ]);
  expect(Date.parse(entries[0]?.occurred_at ?? '')).not.toBeNaN();

  await page.reload();
  await expect(state(page, 'On')).toBeVisible();
});
