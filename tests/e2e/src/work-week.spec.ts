import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview, syntheticUser } from './workspaces.ts';

// AIV-P1-354, a step of J3: the admin of a Gulf workspace sets the work week in Settings, with a reason, and the
// Interviews grid follows it; an interview outside the week is still drawn, with a note. A recruiter reads the week only.
// A workspace of its own; synthetic cast (personas.md). The browser's clock stands at 09:40 on "this Monday".
// Reproduced first (6 Dec dev run, B-21): with the default week a Sunday interview is NOT hidden; the grid adds the day.
const gulfDate = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(at);
const today = new Date(`${gulfDate(new Date())}T00:00:00Z`);
const plus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const monday = plus(today.toISOString().slice(0, 10), (8 - today.getUTCDay()) % 7 || 7);
const gulf = (days: number, time: string) => new Date(`${plus(monday, days)}T${time}:00+04:00`);

test.describe.configure({ mode: 'serial' });

let admin: string;
let recruiter: string;
let workspaceId: string;
let name: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  admin = `ayesha+week-${stamp}@example.com`;
  recruiter = `zaid+week-${stamp}@example.com`;
  name = `Meridian Talent week ${stamp}`;
  const created = await approvedWorkspace(admin, name);
  workspaceId = created.workspaceId;
  const sunday = await jobWithInterview(created, { title: 'Senior AI Engineer', candidate: 'Huda Al Mansoori' });
  const friday = await jobWithInterview(created, {
    title: 'Senior AI Engineer',
    candidate: 'Priya Nair',
    jobId: sunday.jobId,
  });
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const recruiterId = await syntheticUser(db, recruiter);
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${recruiterId}, 'recruiter', 'active')`);
      const book = (id: string, when: Date) =>
        tx.execute(sql`update interviews.interview set status = 'scheduled', scheduled_at = ${when.toISOString()}
          where id = ${id}`);
      await book(sunday.interviewId, gulf(6, '10:00'));
      await book(friday.interviewId, gulf(4, '10:00'));
    });
  } finally {
    await db.$client.end();
  }
});

const grid = (page: Page) => page.locator('.interview-calendar');
const heads = (page: Page) => grid(page).getByRole('columnheader');
// The row's own button: Settings also has a "Change" for the time zone (AIV-P1-353).
const changeButton = (page: Page) =>
  page.getByTestId('work-week').locator('..').getByRole('button', { name: 'Change', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: `Preview: change the work week for ${name}` });

async function openGrid(page: Page, email: string) {
  await page.clock.setFixedTime(gulf(0, '09:40'));
  await signIn(page, { email });
  await page.goto('/app/interviews');
  await hydrated(page.getByRole('radio', { name: 'List' }));
}

async function openSettings(page: Page, email: string) {
  await signIn(page, { email });
  await page.goto('/app/settings#defaults');
  await expect(page.getByTestId('work-week')).toBeVisible();
  await hydrated(changeButton(page));
}

async function change(page: Page, week: string) {
  await changeButton(page).click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByLabel('Work week').selectOption({ label: week });
  await dialog(page).getByLabel('Reason').fill('Our team works Sunday to Thursday');
  await dialog(page).getByRole('button', { name: 'Change work week' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByTestId('work-week')).toHaveText(week);
}

async function audited() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => [
      ...(await tx.execute<{ note: string; after: { workWeek?: string } }>(
        sql`select note, after from audit.entry where action = 'workspace.settings_changed'`,
      )),
    ]);
  } finally {
    await db.$client.end();
  }
}

test('Scenario: The default week is Mon to Fri, and the Sunday interview is drawn with a note, not hidden', async ({
  page,
}) => {
  await openGrid(page, admin);
  await expect(grid(page)).toBeVisible();
  // Mon to Fri and the Sunday that holds an interview; the empty Saturday stays out.
  await expect(heads(page)).toHaveCount(6);
  await expect(heads(page).last()).toContainText('Outside your work week');
  await expect(grid(page).getByText('Huda Al Mansoori')).toBeVisible();
  await expect(page.getByText('This week: 2 interviews', { exact: false })).toBeVisible();
});

for (const theme of themes)
  test(`Scenario: The work week row works by keyboard and is accessible (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await openSettings(page, admin);
    await expect(page.getByTestId('work-week')).toHaveText('Mon to Fri');
    const open = changeButton(page);
    await expect(async () => {
      await open.focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expectAccessibleInBothThemes(page);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(open).toBeFocused();
    expect(await audited()).toEqual([]);
  });

test('Scenario: Only an admin changes it, with a reason, and it is audited', async ({ page }) => {
  await openSettings(page, admin);
  await changeButton(page).click();
  await dialog(page).getByLabel('Work week').selectOption({ label: 'Sun to Thu' });
  await dialog(page).getByRole('button', { name: 'Change work week' }).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Enter a reason.');
  expect(await audited()).toEqual([]);
  await dialog(page).getByLabel('Reason').fill('Our team works Sunday to Thursday');
  await dialog(page).getByRole('button', { name: 'Change work week' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByTestId('work-week')).toHaveText('Sun to Thu');
  expect(await audited()).toEqual([{ note: 'Our team works Sunday to Thursday', after: { workWeek: 'sun_thu' } }]);
});

test('Scenario: The grid follows the week for everyone: Sun to Thu, then 7 days', async ({ page }) => {
  await openGrid(page, recruiter);
  // The week of the Monday starts on its Sunday: Sun to Thu, and the Friday interview drawn with its note.
  await expect(heads(page)).toHaveCount(6);
  await expect(heads(page).last()).toContainText('Outside your work week');
  await expect(grid(page).getByText('Priya Nair')).toBeVisible();
  await expect(page.getByText('This week: 1 interview', { exact: false })).toBeVisible();

  await openSettings(page, admin);
  await change(page, '7 days');
  await openGrid(page, recruiter);
  await expect(heads(page)).toHaveCount(7);
  await expect(grid(page).getByText('Outside your work week')).toHaveCount(0);
});

test('Scenario: A recruiter reads the week, with no button', async ({ page }) => {
  await signIn(page, { email: recruiter });
  await page.goto('/app/settings#defaults');
  await expect(page.getByTestId('work-week')).toHaveText('7 days');
  await expect(page.getByText('Only an admin can change the work week.')).toBeVisible();
  await expect(changeButton(page)).toHaveCount(0);
});
