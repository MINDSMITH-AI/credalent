import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { SettingsPatch } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { openAreas } from './settings-areas.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P1-108, AIV-P1-353, AIV-P1-354: an admin changes a workspace's settings, and every screen follows. A workspace of
// its own, so the timings other specs read never change. Read-only roles are component tests (SettingsClient.test.tsx);
// who may save is tests/integration/src/workspaces.test.ts.

const SAVED = 'Settings saved. New links, invitations and sessions use them. Existing ones keep their expiry.';
const stamp = Date.now();
const admin = `settings.admin.${stamp}@example.com`;
const name = `Settings Partners ${stamp}`;
let workspaceId = '';
let adminId = '';
// "This Monday" in the Gulf, or the next: the browser's clock stands at 09:40 on it for the Interviews grid.
const gulfDate = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(at);
const today = new Date(`${gulfDate(new Date())}T00:00:00Z`);
const plus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const monday = plus(today.toISOString().slice(0, 10), (8 - today.getUTCDay()) % 7 || 7);
const gulf = (days: number, time: string) => new Date(`${plus(monday, days)}T${time}:00+04:00`);

async function inWorkspace<T>(run: (db: ReturnType<typeof createDb>) => Promise<T>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await run(db);
  } finally {
    await db.$client.end();
  }
}

/** Sets the workspace's settings through the module, as an admin would. */
const setSettings = (patch: SettingsPatch) =>
  inWorkspace((db) => {
    const workspaces = createWorkspaces(db, createAudit(db));
    return workspaces.withWorkspace({ userId: adminId }, workspaceId, (ctx) => workspaces.updateSettings(ctx, patch));
  });

test.beforeAll(async () => {
  const created = await approvedWorkspace(admin, name);
  ({ workspaceId, creatorUserId: adminId } = created);
  // A Friday interview, outside the default work week.
  const { interviewId } = await jobWithInterview(created, { title: 'Senior AI Engineer', candidate: 'Priya Nair' });
  await inWorkspace((db) =>
    withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
      await tx.execute(sql`update interviews.interview set status = 'scheduled',
        scheduled_at = ${gulf(4, '10:00').toISOString()} where id = ${interviewId}`);
    }),
  );
});

async function openFromSidebar(page: Page, email: string) {
  await signIn(page, { email });
  const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Settings', exact: true });
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  await openAreas(page);
}
const reminders = (page: Page) => page.getByLabel('Evidence request reminders');
const saveDefaults = (page: Page) => page.getByRole('button', { name: 'Save defaults' });

// AIV-P1-381, AIV-P1-516
test('Scenario: Reminder presets save the stored timings, and the change is audited', async ({ page }) => {
  await setSettings({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 2 });
  await openFromSidebar(page, admin);
  await expectAccessible(page);
  await expect(reminders(page)).toHaveText('After 2 days, at most twice');
  // Retried until React has hydrated: a choice made before it is lost (the server-rendered select keeps its value).
  await expect(async () => {
    await choose(reminders(page), { label: 'After 3 days, once' });
    await saveDefaults(page).click();
    await expect(page.getByText(SAVED)).toBeVisible({ timeout: 1000 });
  }).toPass();
  const stored = await inWorkspace((db) =>
    withWorkspace(db, workspaceId, async (tx) => ({
      value: (await tx.execute<{ value: Record<string, unknown> }>(sql`select value from workspaces.settings`))[0]
        ?.value,
      audited: [
        ...(await tx.execute<{ after: Record<string, unknown> }>(
          sql`select after from audit.entry where action = 'workspace.settings_changed' order by occurred_at desc, seq desc limit 1`,
        )),
      ],
    })),
  );
  expect(stored.value).toMatchObject({ evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 });
  expect(stored.audited).toEqual([{ after: { evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 } }]);
  await page.reload();
  await expect(reminders(page)).toHaveText('After 3 days, once');
});

const settingsAudit = (key: 'timeZone' | 'workWeek') =>
  inWorkspace((db) =>
    withWorkspace(db, workspaceId, async (tx) => [
      ...(await tx.execute<{ note: string; after: Record<string, string> }>(
        sql`select note, after from audit.entry where action = 'workspace.settings_changed' and after ? ${key}`,
      )),
    ]),
  );
/** A workspace choice's "Change" button and its preview, by the row's test id. */
async function change(page: Page, row: 'time-zone' | 'work-week', option: string, reason: string) {
  const changeButton = page.getByTestId(row).locator('..').getByRole('button', { name: 'Change', exact: true });
  await hydrated(changeButton);
  await changeButton.click();
  const what = row === 'time-zone' ? 'time zone' : 'work week';
  const dialog = page.getByRole('dialog', { name: `Preview: change the ${what} for ${name}` });
  await choose(dialog.getByLabel(row === 'time-zone' ? 'Time zone' : 'Work week'), { label: option });
  await dialog.getByLabel('Reason').fill(reason);
  await dialog.getByRole('button', { name: `Change ${what}` }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId(row)).toHaveText(option);
}

test('Scenario: The admin changes the time zone with a reason, audited, and times read in the new zone', async ({
  page,
}) => {
  await signIn(page, { email: admin });
  await page.goto('/app/settings#defaults');
  await change(page, 'time-zone', 'London time', 'Head office is in London');
  expect(await settingsAudit('timeZone')).toEqual([
    { note: 'Head office is in London', after: { timeZone: 'Europe/London' } },
  ]);
  // Every screen now names the new zone, never an IANA name or "UTC".
  await page.goto('/app/interviews');
  await expect(page.getByText('Europe/London')).toHaveCount(0);
  await expect(page.getByText(/\(UTC\)|Gulf time/)).toHaveCount(0);
  await expect(page.getByText('London time').first()).toBeVisible();
});

test('Scenario: The admin changes the work week with a reason, audited, and the grid follows it', async ({ page }) => {
  await page.clock.setFixedTime(gulf(0, '09:40'));
  await signIn(page, { email: admin });
  await page.goto('/app/settings#defaults');
  await change(page, 'work-week', '7 days', 'Our team works every day');
  expect(await settingsAudit('workWeek')).toEqual([{ note: 'Our team works every day', after: { workWeek: 'seven' } }]);
  await page.goto('/app/interviews');
  const grid = page.locator('.interview-calendar');
  await expect(grid.getByRole('columnheader')).toHaveCount(7);
  await expect(grid.getByText('Priya Nair')).toBeVisible();
  await expect(grid.getByText('Outside your work week')).toHaveCount(0);
});
