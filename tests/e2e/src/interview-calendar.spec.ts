import { createDb } from '@credalent/db/client';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { Page } from '@playwright/test';
import { sql, type SQL } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-311, a step of J3: Ayesha plans and runs the week's interviews from one page. A workspace of its own; synthetic
// cast (personas.md). The browser's clock stands at 09:40 on "this Monday", the Monday after the run's own day, so every
// time the server is asked to book is still to come. The calendar's drawing, dragging, time zone, days, filters and who
// sees what are tested in apps/web features/interviews and modules/interviews.
const gulfDate = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(at);
const today = new Date(`${gulfDate(new Date())}T00:00:00Z`);
const plus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const monday = plus(today.toISOString().slice(0, 10), (8 - today.getUTCDay()) % 7 || 7);
/** A day of this week (0 is Monday), or with more or fewer days of another. */
const day = (days: number) => plus(monday, days);
const gulf = (days: number, time: string) => new Date(`${day(days)}T${time}:00+04:00`);
const MEETING = 'https://teams.microsoft.com/l/meetup-join/synthetic-e2e-calendar';
const AI = 'Senior AI Engineer';
const PAYMENTS = 'Senior Product Manager, Payments';

const grid = (page: Page) => page.locator('.interview-calendar');
/** A calendar entry is a keyboard stop of its own; its text is the time, the candidate and the state. */
const entry = (page: Page, candidate: string) =>
  grid(page).locator('[role="button"], button').filter({ hasText: candidate });
const column = (page: Page, days: number) => grid(page).locator(`[role="cell"][data-date="${day(days)}"]`);
const selected = (page: Page) => page.getByRole('region', { name: 'Selected', exact: true });
const queue = (page: Page) => page.getByRole('region', { name: 'Waiting on you', exact: true });

/** Opens the page at 09:40 on this Monday and waits until React has hydrated it, so no press is lost. */
async function open(page: Page) {
  await page.clock.setFixedTime(gulf(0, '09:40'));
  await page.goto('/app/interviews');
  await hydrated(page.getByRole('radio', { name: 'List' }));
}

let ayesha: string;
let workspaceId: string;
const ids = { priya: '', huda: '' };

async function inWorkspace(query: SQL) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
      return [...(await tx.execute(query))];
    });
  } finally {
    await db.$client.end();
  }
}
const stored = async (id: string) =>
  (await inWorkspace(sql`select status, scheduled_at from interviews.interview where id = ${id}`))[0];
const emails = async (template: string) =>
  (await inWorkspace(sql`select 1 from notifications.message where template = ${template}`)).length;

test.beforeAll(async () => {
  const stamp = Date.now();
  ayesha = `ayesha.calendar.${stamp}@example.com`;
  const created = await approvedWorkspace(ayesha, `Meridian Talent calendar ${stamp}`);
  workspaceId = created.workspaceId;
  const jobs = new Map<string, string>();
  const make = async (candidate: string, title = AI, held = false) => {
    const made = await jobWithInterview(created, { title, candidate, held, jobId: jobs.get(title) });
    jobs.set(title, made.jobId);
    return made.interviewId;
  };
  const priya = await make('Priya Nair');
  const daniel = await make('Daniel Novak');
  const arjun = await make('Arjun Menon');
  const huda = await make('Huda Al Mansoori');
  await make('Anjali Iyer', PAYMENTS);
  await make('Omar Al Suwaidi', AI, true);
  Object.assign(ids, { priya, huda });
  const book = (id: string, when: Date) =>
    inWorkspace(sql`update interviews.interview set status = 'scheduled', scheduled_at = ${when.toISOString()},
      interviewer_user_id = ${created.creatorUserId} where id = ${id}`);
  await book(priya, gulf(0, '10:00'));
  await book(daniel, gulf(0, '08:30'));
  await book(arjun, gulf(2, '13:00'));
  await inWorkspace(sql`update interviews.interview set meeting_url = ${MEETING} where id = ${priya}`);
});

test.describe.configure({ mode: 'serial' });

test('Scenario: The page says what waits, and a suggested time books it, with nobody invited', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page);
  await expect(
    page.getByText('This week: 3 interviews, 1 scorecard to fill in, 2 people to schedule.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Up next · 10:00/ })).toContainText('Priya Nair, Round 1');
  await expect(page.getByRole('link', { name: 'Join the call with Priya Nair in Teams' })).toHaveAttribute(
    'href',
    MEETING,
  );
  await expect(
    queue(page).getByRole('region', { name: 'Scorecards due' }).getByRole('link', {
      name: 'Open scorecard for Daniel Novak',
    }),
  ).toBeVisible();
  await expectAccessible(page);

  await queue(page).getByRole('button', { name: 'Find a time for Huda Al Mansoori' }).click();
  await queue(page)
    .getByRole('group', { name: 'Suggested times for Huda Al Mansoori' })
    .getByRole('button')
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('10:00');
  expect(await stored(ids.huda)).toEqual({ status: 'to_schedule', scheduled_at: null });
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toBeHidden();
  await expect(column(page, 1)).toContainText(/10:00.*Huda Al Mansoori/);
  await expect(selected(page)).toContainText('Huda Al Mansoori');
  expect((await stored(ids.huda))?.['status']).toBe('scheduled');
  expect(await emails('interview-invitation')).toBe(0);
});

test('"Plan Round 2" says what it did beside the record, and the round waits under To schedule', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page);
  const done = queue(page).getByRole('region', { name: 'Done without a booked time' });
  await done.getByRole('button', { name: 'Plan Round 2 for Omar Al Suwaidi' }).click();
  await expect(done.getByRole('status')).toHaveText('Next round planned, not scheduled yet.');
  await expect(queue(page).getByRole('region', { name: AI })).toContainText('Round 2');
  await expect(done).toContainText('Omar Al Suwaidi');
});

test('Starting an interview from "More actions" opens its scorecard', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page);
  await entry(page, 'Priya Nair').click();
  await selected(page).getByRole('button', { name: 'More actions for the interview with Priya Nair' }).click();
  await selected(page).getByRole('menuitem', { name: 'Start interview with Priya Nair' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/interviews/${ids.priya}(\\?from=[\\w-]+)?$`));
  expect((await stored(ids.priya))?.['status']).toBe('in_progress');
});
