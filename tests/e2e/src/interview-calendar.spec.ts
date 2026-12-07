import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { type Locator, type Page } from '@playwright/test';
import { sql, type SQL } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { test, expect } from './csp.ts';
import { hydrated } from './gallery.ts';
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
/** A week with interviews at the same time and one after another. */
const busyMonday = dayOf(nextMonday, 7);
const gulf = (day: string, time: string) => new Date(`${day}T${time}:00+04:00`);
const MEETING = 'https://teams.microsoft.com/l/meetup-join/synthetic-e2e-calendar';
const week = (monday: string) => `/app/interviews?view=calendar&show=week&date=${monday}`;
const grid = (page: Page) => page.locator('.interview-calendar');
/** A calendar entry is a keyboard stop of its own; its text is the candidate, round and status. */
const entry = (page: Page, candidate: string) => grid(page).locator('[tabindex="0"]').filter({ hasText: candidate });

/** The day's column in Week, its cell in Month. */
const column = (page: Page, day: string) => grid(page).locator(`[role="cell"][data-date="${day}"]`);
const nextWeek = (page: Page) => page.getByRole('button', { name: 'Next', exact: true });
const heading = (page: Page) => page.getByRole('region', { name: 'Interview calendar' }).getByRole('heading').first();

/** The status's icon and whole word lie inside the entry, and nothing is drawn over them. */
const expectStatusInside = (shown: Locator) =>
  expect
    .poll(() =>
      shown.evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        const status = el.querySelector('[data-status]');
        const icon = status?.querySelector('svg');
        if (!status || !icon) return 'no status or icon';
        const words = document.createRange();
        words.selectNodeContents(status);
        const box = el.getBoundingClientRect();
        for (const part of [status.getBoundingClientRect(), icon.getBoundingClientRect(), ...words.getClientRects()]) {
          if (part.left < box.left || part.right > box.right || part.top < box.top || part.bottom > box.bottom)
            return `outside: ${JSON.stringify([part, box])}`;
          const top = document.elementFromPoint(part.right - 1, part.top + part.height / 2);
          if (!top || !el.contains(top)) return `covered by ${top?.className}`;
        }
        return 'inside';
      }),
    )
    .toBe('inside');

/** A segment of the switch: its radio is visually hidden, so the label is what a pointer presses. */
const choose = (page: Page, name: string) =>
  page
    .locator('label')
    .filter({ hasText: new RegExp(`^${name}$`) })
    .click();

/**
 * Opens the Interviews page and waits until React has hydrated it: the server draws the toolbar and "Not scheduled yet",
 * so on a slow runner a press right after the load was lost.
 */
async function open(page: Page, path: string, options?: Parameters<Page['goto']>[1]) {
  await page.goto(path, options);
  await hydrated(page.getByRole('radio', { name: 'List' }));
}

let ayesha: string;
let workspaceId: string;
let rami: string;
let hassan: string;
const ids = { priya: '', huda: '', omar: '' };

/** What an action may not change: every score, rating and stage in the workspace. */
const judged = () =>
  inWorkspace(sql`select (select json_agg(a.stage order by a.id) from intake.application a) as stages,
    (select count(*) from assessment.result) as scores, (select count(*) from assessment.interview_change) as ratings,
    (select json_agg(d.competencies) from interviews.scorecard_drafts d where d.competencies::text ~ '"rating": ?[^n]') as drafts`);
const statusOf = async (id: string) =>
  (await inWorkspace(sql`select status, scheduled_at from interviews.interview where id = ${id}`))[0];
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

test.beforeAll(async () => {
  const stamp = Date.now();
  ayesha = `ayesha.calendar.${stamp}@example.com`;
  rami = `rami.calendar.${stamp}@example.com`;
  hassan = `hassan.calendar.${stamp}@example.com`;
  const created = await approvedWorkspace(ayesha, `Meridian Talent calendar ${stamp}`);
  workspaceId = created.workspaceId;
  const make = (candidate: string, title = 'Senior AI Engineer') => jobWithInterview(created, { title, candidate });
  const priya = await make('Priya Nair');
  const huda = await make('Huda Al Mansoori');
  const omar = await make('Omar Al Suwaidi');
  const arjun = await make('Arjun Menon');
  const anjali = await make('Anjali Iyer', 'Senior Product Manager, Payments');
  const daniel = await make('Daniel Novak');
  const sara = await make('Sara Al Qahtani');
  const maria = await make('Maria Santos');
  const rana = await make('Rana Malik');
  const karim = await make('Karim Nasser', 'Senior Product Manager, Payments');
  const tarek = await make('Tarek Mansour', 'Staff Backend Engineer');
  const hessa = await make('Hessa Al Mazrouei', 'QA Automation Engineer');
  const khoury = await make('Rana Khoury', 'Senior Product Manager, Payments');
  Object.assign(ids, { priya: priya.interviewId, huda: huda.interviewId, omar: omar.interviewId });
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const ramiId = await syntheticUser(db, rami);
    const hassanId = await syntheticUser(db, hassan);
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, title)
        values (${workspaceId}, ${ramiId}, 'interviewer', 'active', 'Rami Panel'),
          (${workspaceId}, ${hassanId}, 'hiring_owner', 'active', 'Hassan Barakat')`);
      const set = (
        { interviewId: id }: { interviewId: string },
        status: string,
        when: Date,
        url: string | null = null,
        by = created.creatorUserId,
      ) =>
        tx.execute(
          sql`update interviews.interview set status = ${status}, scheduled_at = ${when.toISOString()}, meeting_url = ${url},
            interviewer_user_id = ${by} where id = ${id}`,
        );
      await set(priya, 'scheduled', gulf(dayOf(nextMonday, 1), '14:00'), MEETING, ramiId);
      await set(arjun, 'scheduled', gulf(dayOf(nextMonday, 2), '12:00'), MEETING, hassanId);
      await set(anjali, 'scheduled', gulf(dayOf(nextMonday, 3), '10:00'));
      await set(daniel, 'scorecard_due', gulf(dayOf(lastMonday, 1), '10:00'));
      await set(sara, 'completed', gulf(dayOf(lastMonday, 3), '11:00'));
      // Two at once on Tuesday, two back to back on Wednesday, with the longest status.
      await set(maria, 'scorecard_due', gulf(dayOf(busyMonday, 1), '10:00'));
      await set(rana, 'scheduled', gulf(dayOf(busyMonday, 1), '10:15'));
      await set(karim, 'scorecard_due', gulf(dayOf(busyMonday, 2), '10:00'));
      await set(tarek, 'scheduled', gulf(dayOf(busyMonday, 2), '10:45'));
      // The same minute on Thursday, the less pressing one first by name.
      await set(hessa, 'scheduled', gulf(dayOf(busyMonday, 3), '10:00'));
      await set(khoury, 'in_progress', gulf(dayOf(busyMonday, 3), '10:00'));
    });
    await workspaces.withWorkspace({ userId: created.creatorUserId }, workspaceId, async (ctx) => {
      // Rami is granted Tarek's job too, where he interviews nobody until he is added to the round.
      for (const { jobId } of [priya, huda, tarek]) await workspaces.grantJobAccess(ctx, { userId: ramiId, jobId });
      for (const { jobId } of [priya, huda, arjun]) await workspaces.grantJobAccess(ctx, { userId: hassanId, jobId });
    });
  } finally {
    await db.$client.end();
  }
});

test.describe.configure({ mode: 'serial' });

test('Scenario: See the week', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
  await expect(page.getByText('Times in Asia/Dubai')).toBeVisible();
  const tuesday = column(page, dayOf(nextMonday, 1)).getByRole('button').filter({ hasText: 'Priya Nair' });
  await expect(tuesday).toContainText('14:00');
  await expect(tuesday).toContainText('Rami Panel');
  await expect(tuesday.locator('[data-status="scheduled"]')).toHaveText('Scheduled');
  await expect(tuesday.locator('[data-status] svg')).toBeVisible();
  const thursday = column(page, dayOf(nextMonday, 3)).getByRole('button').filter({ hasText: 'Anjali Iyer' });
  await expect(thursday).toContainText('10:00');
  await expect(thursday).toContainText('Scheduled');
  // Reloading keeps the calendar, the view and the week; the URL holds those three and nothing else.
  await page.reload();
  await hydrated(page.getByRole('radio', { name: 'List' }));
  await expect(entry(page, 'Priya Nair')).toBeVisible();
  expect(new URL(page.url()).search).toBe(`?view=calendar&show=week&date=${nextMonday}`);
  // The week before: the overdue scorecard and the completed interview, each with its word.
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`date=${dayOf(nextMonday, -7)}$`));
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`date=${lastMonday}$`));
  await expect(column(page, dayOf(lastMonday, 1)).locator('[data-status] svg')).toBeVisible();
  await expect(column(page, dayOf(lastMonday, 1))).toContainText(/10:00.*Daniel Novak.*Scorecard due/);
  await expect(column(page, dayOf(lastMonday, 3))).toContainText(/11:00.*Sara Al Qahtani.*Completed/);
  // The list is still the default, and the switch goes back to it.
  await choose(page, 'List');
  await expect(page).toHaveURL(/\/app\/interviews$/);
  await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
});

const range = new Intl.DateTimeFormat('en-AE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const weekTitle = (monday: string) => range.formatRange(new Date(monday), new Date(dayOf(monday, 6)));

// SAFETY: mutation check: step() from the last render instead of the address -> this test failed (one step)
test('Two quick presses are two steps, with no request to the server, and the heading names the days', async ({
  page,
}) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
  await expect(entry(page, 'Priya Nair')).toBeVisible();
  await expect(heading(page)).toHaveText(weekTitle(nextMonday));
  const asked: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/app/interviews') asked.push(request.url());
  });
  // Both presses in one task: nothing renders between them.
  await nextWeek(page).evaluate((button: HTMLButtonElement) => (button.click(), button.click()));
  await expect(heading(page)).toHaveText(weekTitle(dayOf(nextMonday, 14)));
  await expect(page).toHaveURL(new RegExp(`show=week&date=${dayOf(nextMonday, 14)}$`));
  // "Next" then "Day" keeps the step.
  await page.evaluate(() => {
    for (const [selector, text] of [
      ['button', 'Next'],
      ['label', 'Day'],
    ] as const)
      [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent === text)?.click();
  });
  await expect(page).toHaveURL(new RegExp(`show=day&date=${dayOf(nextMonday, 21)}$`));
  await expect(column(page, dayOf(nextMonday, 21)).first()).toBeVisible();
  expect(asked).toEqual([]);
});

// SAFETY: mutation check: the status word kept on one line -> the Week tests failed (outside)
// SAFETY: mutation check: no room made for "+1" in calendar.css -> the Week tests failed (covered)
// 1536 px is where "Not scheduled yet" moves beside the calendar.
for (const width of [1280, 1536])
  for (const show of ['month', 'week'])
    test(`A status stays inside its own entry: ${show} at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await signIn(page, { email: ayesha });
      await open(page, `/app/interviews?view=calendar&show=${show}&date=${dayOf(nextMonday, 1)}`);
      await expectStatusInside(entry(page, 'Priya Nair'));
      await open(page, `/app/interviews?view=calendar&show=${show}&date=${dayOf(busyMonday, 1)}`);
      for (const name of ['Maria Santos', 'Karim Nasser', 'Tarek Mansour']) await expectStatusInside(entry(page, name));
      if (show === 'month') await expectStatusInside(entry(page, 'Rana Malik'));
    });

// SAFETY: mutation check: focus not moved to the heading after "+1" -> this test failed (focus on the body)
test('Week has room for one at a time: "+1" opens the day, where both stand side by side', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(busyMonday));
  await expect(entry(page, 'Maria Santos')).toBeVisible();
  await expect(entry(page, 'Rana Malik')).toHaveCount(0);
  const more = column(page, dayOf(busyMonday, 1)).getByRole('button', {
    name: 'Show 1 more interview at this time',
    exact: true,
  });
  await expect(more).toHaveText(/^\+1/);
  await expect(more).not.toHaveAttribute('aria-haspopup');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`show=day&date=${dayOf(busyMonday, 1)}$`));
  for (const name of ['Maria Santos', 'Rana Malik']) await expectStatusInside(entry(page, name));
});

// SAFETY: mutation check: eventOrder removed -> this test failed (Hessa shown, the interview in progress hidden)
test('At the same minute Week shows the most pressing interview', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(busyMonday));
  await expect(column(page, dayOf(busyMonday, 3))).toContainText(/10:00.*Rana Khoury.*In progress/);
  await expect(entry(page, 'Hessa Al Mazrouei')).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
});

test('The count of interviews with no time leads to their card while it is below', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
  const card = page.getByRole('region', { name: 'Not scheduled yet' });
  const count = page.getByRole('button', { name: /^\d+ not scheduled yet$/ });
  await expect(count).toHaveText(`${await card.getByRole('listitem').count()} not scheduled yet`);
  const address = page.url();
  await expect(grid(page)).toBeVisible();
  await expect(count).toBeInViewport();
  await count.focus();
  await page.keyboard.press('Enter');
  await expect(card).toBeFocused();
  await expect(card.getByRole('heading')).toBeInViewport();
  expect(page.url()).toBe(address);
  await page.setViewportSize({ width: 1536, height: 900 });
  await expect(count).toBeHidden();
});

test('Week and Day open on the working day', async ({ page }) => {
  await signIn(page, { email: ayesha });
  for (const show of ['week', 'day']) {
    await open(page, `/app/interviews?view=calendar&show=${show}&date=${dayOf(nextMonday, 3)}`);
    await expect(entry(page, 'Anjali Iyer')).toBeInViewport();
    await expect(grid(page).getByText('08:00', { exact: true })).toBeInViewport();
    await expect(grid(page).getByText('05:00', { exact: true })).not.toBeInViewport();
  }
});

// SAFETY: mutation check: timeZone="local" in InterviewCalendar -> the Europe/London test failed (Agenda showed 10:00)
test.describe('in another browser time zone', () => {
  test.use({ timezoneId: 'Europe/London' });
  test('Scenario: Times stay in the workspace time zone', async ({ page }) => {
    await signIn(page, { email: ayesha });
    await open(page, `/app/interviews?view=calendar&show=agenda&date=${nextMonday}`);
    await expect(page.getByText('Times in Asia/Dubai')).toBeVisible();
    // Priya's 14:00 and Anjali's 10:00 in the Gulf are 10:00 and 06:00 in London: the Agenda keeps the Gulf times.
    await expect(grid(page)).toContainText('14:00');
    await expect(grid(page)).toContainText('10:00');
    await expect(grid(page)).not.toContainText('06:00');
    await entry(page, 'Priya Nair').click();
    await expect(page.getByRole('dialog')).toContainText(/\d{1,2} [A-Z][a-z]{2}, 14:00/);
  });
});

test('Scenario: Empty week', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(dayOf(nextMonday, 70)));
  await expect(grid(page)).toBeVisible();
  await expect(page.getByText('No interviews this week.')).toBeInViewport();
  await expect(page.getByRole('heading', { level: 2, name: 'Not scheduled yet' })).toBeVisible();
});

// The read that is still running or fails is the route's loading.tsx and error.tsx: states.test.tsx beside them.
test('Scenario: Loading, until the calendar itself has arrived', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, '/app/interviews');
  await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
  const held = Promise.withResolvers<void>();
  await page.route('**/_next/static/**', async (route) => {
    await held.promise;
    await route.continue();
  });
  await choose(page, 'Calendar');
  await expect(page.getByText('Loading interviews…', { exact: true })).toBeVisible();
  await expect(grid(page)).toHaveCount(0);
  held.resolve();
  await expect(grid(page)).toBeVisible();
  await expect(page.getByText('Loading interviews…')).toHaveCount(0);
});

for (const show of ['Month', 'Week', 'Day', 'Agenda'])
  test(`Scenario: Axe finds nothing in light and dark: ${show}`, async ({ page }) => {
    await signIn(page, { email: ayesha });
    await open(page, `/app/interviews?view=calendar&show=${show.toLowerCase()}&date=${dayOf(nextMonday, 1)}`);
    await expect(page.getByRole('radio', { name: show })).toBeChecked();
    await expect(entry(page, 'Priya Nair')).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

test('Scenario: Axe finds nothing in light and dark: the open panel', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
  await entry(page, 'Priya Nair').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectAccessibleInBothThemes(page);
});

// SAFETY: mutation check: onCloseAutoFocus removed from the panel's Dialog -> this test failed (no action dialog opens)
// SAFETY: mutation check: focus return without a trigger removed from the shared Dialog -> this test failed
test('Scenario: Keyboard path, and focus returns to the interview', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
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
  // A side panel: the full height, at the end of the window.
  const box = await panel.boundingBox();
  const window = page.viewportSize();
  expect([box?.y, box?.height, (box?.x ?? 0) + (box?.width ?? 0)]).toEqual([0, window?.height, window?.width]);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(priya).toBeFocused();
  // An action's own dialog, opened and saved by keyboard, ends on the entry too.
  await page.keyboard.press('Enter');
  await panel.getByRole('button', { name: 'Change meeting link for Priya Nair' }).focus();
  await page.keyboard.press('Enter');
  const link = page.getByRole('dialog', { name: 'Meeting link' });
  await expect(link).toBeVisible();
  await expect(panel).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(link).toBeHidden();
  await expect(priya).toBeFocused();
  // The chosen interview is page state: nothing in the address or the browser's storage names it.
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(storage + page.url()).not.toMatch(/Priya|Nair|teams\.microsoft|[0-9a-f]{8}-[0-9a-f]{4}-/);
});

test('Scenario: A phone opens on the Agenda, with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, { email: ayesha });
  await open(page, '/app/interviews?view=calendar');
  await expect(page.getByRole('radio', { name: 'Agenda' })).toBeChecked();
  // With entries on show, or an empty page would pass.
  await open(page, `/app/interviews?view=calendar&date=${busyMonday}`);
  await expect(page.getByRole('radio', { name: 'Agenda' })).toBeChecked();
  for (const name of ['Maria Santos', 'Rana Malik', 'Karim Nasser', 'Tarek Mansour'])
    await expectStatusInside(entry(page, name));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// SAFETY: mutation check: a static import of InterviewCalendar in CalendarSection -> this test failed (library on the list page)
// The library's own code names its views; the app's chunks do not.
const library = (text: string) => text.includes('timeGridWeek');

test('Scenario: The calendar loads only when it is opened', async ({ page }) => {
  const bodies: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.ok() && response.url().includes('/_next/static/') && response.url().includes('.js'))
      bodies.push(response.text().catch(() => ''));
  });
  // Every script's body has been read before it is judged.
  const loaded = async () => (await Promise.all(bodies)).some(library);
  await signIn(page, { email: ayesha });
  // The sign-in pages' scripts are not the list's, and their bodies go with the page.
  await expect(page).toHaveURL(/\/app/);
  await page.waitForLoadState('networkidle');
  bodies.length = 0;
  await open(page, '/app/interviews', { waitUntil: 'networkidle' });
  await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
  expect(bodies.length).toBeGreaterThan(0);
  expect(await loaded()).toBe(false);
  await choose(page, 'Calendar');
  await expect(grid(page)).toBeVisible();
  expect(await loaded()).toBe(true);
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
  await open(page, week(nextMonday));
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
  expect(await statusOf(ids.huda)).toEqual({ status: 'to_schedule', scheduled_at: null });
});

test('Scenario: Schedule from "Not scheduled yet"', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
  const card = page.getByRole('region', { name: 'Not scheduled yet' });
  await expect(card.getByRole('listitem').filter({ hasText: 'Omar Al Suwaidi' })).toContainText(
    'Senior AI Engineer, Round 1',
  );
  await card.getByRole('button', { name: 'Schedule Omar Al Suwaidi' }).click();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(dayOf(nextMonday, 5));
  await dialog.getByLabel('Time (Asia/Dubai)').fill('11:00');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(card).not.toContainText('Omar Al Suwaidi');
  await expect(column(page, dayOf(nextMonday, 5))).toContainText(/11:00.*Omar Al Suwaidi.*Scheduled/);
});

test('An added interviewer is named on the entry, and focus comes back to it', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(busyMonday));
  const tarek = entry(page, 'Tarek Mansour');
  await tarek.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Add interviewer' }).click();
  const add = page.getByRole('dialog', { name: /Tarek Mansour/ });
  await add.getByLabel('Interviewer').selectOption({ label: rami.slice(0, rami.indexOf('@')) });
  await add.getByLabel('Reason').fill('Synthetic: a second interviewer.');
  await add.getByRole('button', { name: 'Add interviewer' }).click();
  await expect(add).toBeHidden();
  await expect(tarek).toHaveCount(1);
  await expect(tarek).toContainText('You');
  await expect(tarek).toContainText('Rami Panel');
  await expect(tarek).toBeFocused();
  await page.keyboard.press('Enter');
  for (const name of ['You', 'Rami Panel'])
    await expect(page.getByRole('dialog').getByRole('region', { name })).toContainText('Scheduled');
});

test('"Plan Round 2" says what it did inside the panel', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(lastMonday));
  await entry(page, 'Sara Al Qahtani').click();
  const panel = page.getByRole('dialog', { name: 'Round 1 with Sara Al Qahtani' });
  await panel.getByRole('button', { name: 'Plan Round 2 for Sara Al Qahtani' }).click();
  // A status region the open panel does not hide, so a screen reader hears it too.
  await expect(panel.getByRole('status')).toHaveText(
    'Next round planned, not scheduled yet. Nobody has been contacted.',
  );
  await expect(panel.getByRole('status')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Not scheduled yet' })).toContainText('Senior AI Engineer, Round 2');
});

test('Scenario: No meeting link, then join and start from the panel', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, week(nextMonday));
  await entry(page, 'Anjali Iyer').click();
  const anjali = page.getByRole('dialog', { name: 'Round 1 with Anjali Iyer' });
  await expect(anjali).toContainText('Senior Product Manager, Payments');
  await expect(anjali.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
  await anjali.getByRole('button', { name: 'Add meeting link' }).click();
  await expect(page.getByRole('dialog', { name: 'Meeting link' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(entry(page, 'Anjali Iyer')).toBeFocused();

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
  const before = await judged();
  expect((await statusOf(ids.priya))?.['status']).toBe('scheduled');
  await priya.getByRole('button', { name: 'Start interview with Priya Nair' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/interviews/${ids.priya}$`));
  expect((await statusOf(ids.priya))?.['status']).toBe('in_progress');
  expect(await judged()).toEqual(before);
});

test('Scenario: The calendar shows no more than the list', async ({ page, context }) => {
  // SAFETY: mutation check: loadInterviews lists as an admin (an unscoped read feeding the calendar) -> this test failed (Huda waiting)
  await signIn(page, { email: rami });
  await open(page, week(nextMonday));
  await expect(entry(page, 'Priya Nair')).toBeVisible();
  await expect(grid(page).getByText(/Anjali|Arjun|Omar/)).toHaveCount(0);
  // Huda has no time yet, on a job Rami is granted: not his interview, so not in "Not scheduled yet" either.
  const waiting = page.getByRole('region', { name: 'Not scheduled yet' });
  await expect(waiting).toContainText('Every interview has a time.');
  await expect(waiting).not.toContainText('Huda');
  await entry(page, 'Priya Nair').click();
  const panel = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
  await expect(panel.getByRole('link', { name: /Join the call in Teams/ })).toHaveAttribute('href', MEETING);
  await expect(panel.getByRole('button', { name: /^(Schedule|Add meeting link|Change meeting link)/ })).toHaveCount(0);

  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: hassan });
  await open(page, week(nextMonday));
  await expect(entry(page, 'Arjun Menon')).toBeVisible();
  await expect(grid(page).getByText(/Anjali|Omar/)).toHaveCount(0);
  await expect(waiting).toContainText('Huda Al Mansoori');
  await expect(waiting.getByRole('button', { name: /^Schedule/ })).toHaveCount(0);
  await entry(page, 'Priya Nair').click();
  const owner = page.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
  await expect(owner).toContainText('Teams meeting link saved');
  await expect(owner.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Where he interviews, he may join.
  await entry(page, 'Arjun Menon').click();
  await expect(
    page
      .getByRole('dialog', { name: 'Round 1 with Arjun Menon' })
      .getByRole('link', { name: /Join the call in Teams/ }),
  ).toHaveAttribute('href', MEETING);
});
