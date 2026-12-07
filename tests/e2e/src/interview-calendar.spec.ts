import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { test, expect } from './csp.ts';
import { approvedWorkspace, jobWithInterview, syntheticUser } from './workspaces.ts';

// AIV-P1-305, a step of J3: Ayesha sees the week's interviews in a calendar and joins or starts one from there. A
// workspace of its own; synthetic cast (personas.md). Dates are counted from the run: "next week" starts on the Monday
// after today in the Gulf and "last week" two Mondays before it, so every scheduled time is in the future.
const gulfDate = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(at);
const dayOf = (monday: string, plus: number) => {
  const at = new Date(`${monday}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + plus);
  return at.toISOString().slice(0, 10);
};
const today = new Date(`${gulfDate(new Date())}T00:00:00Z`);
const nextMonday = dayOf(today.toISOString().slice(0, 10), (8 - today.getUTCDay()) % 7 || 7);
const lastMonday = dayOf(nextMonday, -14);
const gulf = (day: string, time: string) => new Date(`${day}T${time}:00+04:00`);
const MEETING = 'https://teams.microsoft.com/l/meetup-join/synthetic-e2e-calendar';
const week = (monday: string) => `/app/interviews?view=calendar&show=week&date=${monday}`;
const grid = (page: Page) => page.locator('.interview-calendar');
/** A calendar entry is a keyboard stop of its own; its text is the candidate, round and status. */
const entry = (page: Page, candidate: string) => grid(page).locator('[tabindex="0"]').filter({ hasText: candidate });

/** A segment of the switch: its radio is visually hidden, so the label is what a pointer presses. */
const choose = (page: Page, name: string) =>
  page
    .locator('label')
    .filter({ hasText: new RegExp(`^${name}$`) })
    .click();

let ayesha: string;
let workspaceId: string;
let rami: string;
let hassan: string;
const ids = { priya: '', huda: '', anjali: '', daniel: '', sara: '' };
const jobs = { priya: '', huda: '' };

test.beforeAll(async () => {
  const stamp = Date.now();
  ayesha = `ayesha.calendar.${stamp}@example.com`;
  rami = `rami.calendar.${stamp}@example.com`;
  hassan = `hassan.calendar.${stamp}@example.com`;
  const created = await approvedWorkspace(ayesha, `Meridian Talent calendar ${stamp}`);
  workspaceId = created.workspaceId;
  const make = (title: string, candidate: string) => jobWithInterview(created, { title, candidate });
  const priya = await make('Senior AI Engineer', 'Priya Nair');
  const huda = await make('Senior AI Engineer', 'Huda Al Mansoori');
  ids.priya = priya.interviewId;
  ids.huda = huda.interviewId;
  jobs.priya = priya.jobId;
  jobs.huda = huda.jobId;
  ids.anjali = (await make('Senior Product Manager, Payments', 'Anjali Iyer')).interviewId;
  ids.daniel = (await make('Senior AI Engineer', 'Daniel Novak')).interviewId;
  ids.sara = (await make('Senior AI Engineer', 'Sara Al Qahtani')).interviewId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const ramiId = await syntheticUser(db, rami);
    const hassanId = await syntheticUser(db, hassan);
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, title)
        values (${workspaceId}, ${ramiId}, 'interviewer', 'active', 'Rami Panel'),
          (${workspaceId}, ${hassanId}, 'hiring_owner', 'active', 'Hassan Barakat')`);
      const set = (id: string, status: string, when: Date, url: string | null = null, by = created.creatorUserId) =>
        tx.execute(
          sql`update interviews.interview set status = ${status}, scheduled_at = ${when.toISOString()}, meeting_url = ${url},
            interviewer_user_id = ${by} where id = ${id}`,
        );
      await set(ids.priya, 'scheduled', gulf(dayOf(nextMonday, 1), '14:00'), MEETING, ramiId);
      await set(ids.anjali, 'scheduled', gulf(dayOf(nextMonday, 3), '10:00'));
      await set(ids.daniel, 'scorecard_due', gulf(dayOf(lastMonday, 1), '10:00'));
      await set(ids.sara, 'completed', gulf(dayOf(lastMonday, 3), '11:00'));
    });
    await workspaces.withWorkspace({ userId: created.creatorUserId }, workspaceId, async (ctx) => {
      for (const jobId of [jobs.priya, jobs.huda]) await workspaces.grantJobAccess(ctx, { userId: ramiId, jobId });
      for (const jobId of [jobs.priya, jobs.huda]) await workspaces.grantJobAccess(ctx, { userId: hassanId, jobId });
    });
  } finally {
    await db.$client.end();
  }
});

test.describe.configure({ mode: 'serial' });

test('Scenario: See the week', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await page.goto(week(nextMonday));
  await expect(page.getByText('Times in Asia/Dubai')).toBeVisible();
  await expect(entry(page, 'Priya Nair')).toContainText('Scheduled');
  await expect(entry(page, 'Anjali Iyer')).toContainText('Scheduled');
  // Reloading keeps the calendar, the view and the week; the URL holds those three and nothing else.
  await page.reload();
  await expect(entry(page, 'Priya Nair')).toBeVisible();
  expect(new URL(page.url()).search).toBe(`?view=calendar&show=week&date=${nextMonday}`);
  // The week before: the overdue scorecard and the completed interview, each with its word.
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`date=${dayOf(nextMonday, -7)}$`));
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`date=${lastMonday}$`));
  await expect(entry(page, 'Daniel Novak')).toContainText('Scorecard due');
  await expect(entry(page, 'Sara Al Qahtani')).toContainText('Completed');
  // The list is still the default, and the switch goes back to it.
  await choose(page, 'List');
  await expect(page).toHaveURL(/\/app\/interviews$/);
  await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
});

// SAFETY: mutation check: timeZone="local" in InterviewCalendar -> the Europe/London test failed (Agenda showed 10:00)
test.describe('in another browser time zone', () => {
  test.use({ timezoneId: 'Europe/London' });
  test('Scenario: Times stay in the workspace time zone', async ({ page }) => {
    await signIn(page, { email: ayesha });
    await page.goto(`/app/interviews?view=calendar&show=agenda&date=${nextMonday}`);
    await expect(page.getByText('Times in Asia/Dubai')).toBeVisible();
    // Priya's 14:00 and Anjali's 10:00 in the Gulf are 10:00 and 06:00 in London: the Agenda keeps the Gulf times.
    await expect(grid(page)).toContainText('14:00');
    await expect(grid(page)).toContainText('10:00');
    await expect(grid(page)).not.toContainText('06:00');
    await entry(page, 'Priya Nair').click();
    await expect(page.getByRole('dialog')).toContainText(/\d{1,2} [A-Z][a-z]{2}, 14:00/);
  });
});

test('Scenario: Empty week and loading', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await page.goto(week(dayOf(nextMonday, 70)));
  await expect(page.getByText('No interviews this week.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Not scheduled yet' })).toBeVisible();
});

test('Scenario: Axe finds nothing in any view, in light and dark', async ({ page }) => {
  await signIn(page, { email: ayesha });
  for (const show of ['month', 'week', 'day', 'agenda']) {
    await page.goto(`/app/interviews?view=calendar&show=${show}&date=${dayOf(nextMonday, 1)}`);
    await expect(page.getByRole('radio', { name: show, exact: false }).first()).toBeVisible();
    await expect(page.getByText('Priya Nair').first()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  }
  await entry(page, 'Priya Nair').or(page.getByText('Priya Nair').first()).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectAccessibleInBothThemes(page);
});

// SAFETY: mutation check: onCloseAutoFocus removed from the panel's Dialog -> this test failed (focus not on the entry)
test('Scenario: Keyboard path, and focus returns to the interview', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await page.goto(week(nextMonday));
  const priya = entry(page, 'Priya Nair');
  await expect(priya).toBeVisible();
  // Switch the view and move between weeks with the keyboard alone.
  await page.getByRole('radio', { name: 'Week' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Day' })).toBeChecked();
  await expect(page).toHaveURL(/show=day/);
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/show=week/);
  await page.getByRole('button', { name: 'Next', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`date=${dayOf(nextMonday, 7)}$`));
  await page.getByRole('button', { name: 'Previous', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`date=${nextMonday}$`));
  await priya.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(priya).toBeFocused();
  // The chosen interview is page state: nothing in the address or the browser's storage names it.
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(storage + page.url()).not.toMatch(/Priya|Nair|teams\.microsoft|[0-9a-f]{8}-[0-9a-f]{4}-/);
});

test('Scenario: A phone opens on the Agenda, with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, { email: ayesha });
  await page.goto('/app/interviews?view=calendar');
  await expect(page.getByRole('radio', { name: 'Agenda' })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// SAFETY: mutation check: a static import of InterviewCalendar in CalendarSection -> this test failed (library on the list page)
// The library's own code names its views; the app's chunks do not.
const library = (text: string) => text.includes('timeGridWeek');

test('Scenario: The calendar loads only when it is opened', async ({ page }) => {
  const chunks = new Map<string, string>();
  page.on('response', async (response) => {
    if (response.url().includes('/_next/static/') && response.url().endsWith('.js'))
      chunks.set(response.url(), await response.text().catch(() => ''));
  });
  await signIn(page, { email: ayesha });
  await page.goto('/app/interviews');
  await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
  expect([...chunks.values()].some(library)).toBe(false);
  await choose(page, 'Calendar');
  await expect(grid(page)).toBeVisible();
  expect([...chunks.values()].some(library)).toBe(true);
});

test('Scenario: A direct call is still refused', async ({ page, context }) => {
  // Ayesha's own "Schedule" request is caught on its way out (nothing is saved), then sent as Rami, an interviewer.
  let call: { headers: Record<string, string>; body: string } | null = null;
  await page.route('**/app/interviews**', async (route) => {
    const request = route.request();
    if (!('next-action' in request.headers())) return route.continue();
    call = { headers: request.headers(), body: request.postData() ?? '' };
    return route.abort();
  });
  await signIn(page, { email: ayesha });
  await page.goto(week(nextMonday));
  const card = page.getByRole('region', { name: 'Not scheduled yet' });
  await card.getByRole('button', { name: 'Schedule Huda Al Mansoori' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(dayOf(nextMonday, 5));
  await dialog.getByLabel('Time (Asia/Dubai)').fill('11:00');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect.poll(() => call).not.toBeNull();
  const sent = call as unknown as { headers: Record<string, string>; body: string };
  await context.clearCookies({ name: '__Host-credalent-session' });
  await page.unroute('**/app/interviews**');
  await signIn(page, { email: rami });
  const { cookie: _cookie, host: _host, 'content-length': _length, ...headers } = sent.headers;
  const response = await page.request.post(new URL('/app/interviews', page.url()).href, {
    headers,
    data: sent.body,
    maxRedirects: 0,
  });
  expect(response.status()).toBe(403);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [stored] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ status: string; scheduled_at: Date | null }>(
        sql`select status, scheduled_at from interviews.interview where id = ${ids.huda}`,
      ),
    );
    expect(stored).toEqual({ status: 'to_schedule', scheduled_at: null });
  } finally {
    await db.$client.end();
  }
});

test('Scenario: Schedule from "Not scheduled yet"', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await page.goto(week(nextMonday));
  const card = page.getByRole('region', { name: 'Not scheduled yet' });
  await expect(card).toContainText('Huda Al Mansoori');
  await expect(card).toContainText('Senior AI Engineer, Round 1');
  await card.getByRole('button', { name: 'Schedule Huda Al Mansoori' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(dayOf(nextMonday, 5));
  await dialog.getByLabel('Time (Asia/Dubai)').fill('11:00');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(card).not.toContainText('Huda Al Mansoori');
  await expect(entry(page, 'Huda Al Mansoori')).toContainText('Scheduled');
});

test('Scenario: No meeting link, then join and start from the panel', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await page.goto(week(nextMonday));
  await entry(page, 'Anjali Iyer').click();
  const anjali = page.getByRole('dialog', { name: 'Round 1 with Anjali Iyer' });
  await expect(anjali).toContainText('Senior Product Manager, Payments');
  await expect(anjali.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
  await anjali.getByRole('button', { name: 'Add meeting link' }).click();
  await expect(page.getByRole('dialog', { name: 'Meeting link' })).toBeVisible();
  await page.keyboard.press('Escape');

  await entry(page, 'Priya Nair').click();
  const priya = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
  await expect(priya).toContainText('Senior AI Engineer');
  await expect(priya).toContainText('Rami Panel');
  await expect(priya).toContainText(/\d{1,2} [A-Z][a-z]{2}, 14:00/);
  await expect(priya).toContainText('Scheduled');
  const join = priya.getByRole('link', { name: /Join the call in Teams/ });
  await expect(join).toHaveAttribute('href', MEETING);
  await expect(join).toHaveAttribute('target', '_blank');
  await expect(join).toHaveAttribute('rel', 'noopener noreferrer');
  await priya.getByRole('button', { name: 'Start interview with Priya Nair' }).click();
  await expect(page).toHaveURL(/\/app\/interviews\/[0-9a-f-]{36}$/);
});

test('Scenario: The calendar shows no more than the list', async ({ page, context }) => {
  // SAFETY: mutation check: loadInterviews read as an admin (an unscoped read feeding the calendar) -> this test failed
  await signIn(page, { email: rami });
  await page.goto(week(nextMonday));
  await expect(entry(page, 'Priya Nair')).toBeVisible();
  await expect(grid(page).getByText(/Anjali|Huda|Daniel|Sara/)).toHaveCount(0);
  await expect(page.getByText('Every interview has a time.')).toBeVisible();
  await entry(page, 'Priya Nair').click();
  const panel = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
  await expect(panel.getByRole('link', { name: /Join the call in Teams/ })).toHaveAttribute('href', MEETING);
  await expect(panel.getByRole('button', { name: /^(Schedule|Add meeting link|Change meeting link)/ })).toHaveCount(0);

  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: hassan });
  await page.goto(week(nextMonday));
  await expect(entry(page, 'Huda Al Mansoori')).toBeVisible();
  await expect(grid(page).getByText(/Anjali|Daniel|Sara/)).toHaveCount(0);
  await entry(page, 'Priya Nair').click();
  const owner = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
  await expect(owner).toContainText('Teams meeting link saved');
  await expect(owner.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
});
