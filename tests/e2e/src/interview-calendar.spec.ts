import { assess, type Assessment } from '@credalent/assessment';
import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createApprovedRubricReads } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { type Locator, type Page } from '@playwright/test';
import { sql, type SQL } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { test, expect } from './csp.ts';
import { hydrated, primaryButtons, themes, volatile } from './gallery.ts';
import { approvedWorkspace, jobWithInterview, syntheticUser } from './workspaces.ts';

// AIV-P1-311, a step of J3: Ayesha plans and runs the week's interviews from one page. A workspace of its own; synthetic
// cast (personas.md). The browser's clock stands at 09:40 on "this Monday", the Monday after the run's own day, so every
// time the server is asked to book is still to come.
const gulfDate = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(at);
const today = new Date(`${gulfDate(new Date())}T00:00:00Z`);
const plus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const monday = plus(today.toISOString().slice(0, 10), (8 - today.getUTCDay()) % 7 || 7);
/** A day of this week (0 is Monday), or with more or fewer days of another. */
const day = (days: number) => plus(monday, days);
/** "15 Dec", the one day-and-month shape (AIV-P1-353). */
const dayMonth = (days: number) =>
  new Intl.DateTimeFormat('en-AE', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${day(days)}T00:00:00Z`),
  );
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
const upNext = (page: Page) => page.getByRole('region', { name: 'Up next', exact: true });
const state = (page: Page, candidate: string) => entry(page, candidate).locator('[data-status]');
const background = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
/** A token's colour as the page computes it. */
const token = (page: Page, name: string) =>
  page.evaluate((property) => {
    const probe = document.createElement('i');
    probe.style.backgroundColor = `var(${property})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, name);

/** The state's icon and word lie inside the entry, and nothing is drawn over them. */
const expectStateInside = (shown: Locator) =>
  expect
    .poll(() =>
      shown.evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        const status = el.querySelector('[data-status]');
        const icon = status?.querySelector('svg');
        if (!status || !icon) return 'no state or icon';
        // Text for screen readers only is not drawn.
        const words = [...status.querySelectorAll('span:not(.sr-only)')].flatMap((span) =>
          [...span.childNodes].flatMap((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return node.nodeType === Node.TEXT_NODE ? [...range.getClientRects()] : [];
          }),
        );
        const box = el.getBoundingClientRect();
        const parts = [icon.getBoundingClientRect(), ...words].filter((part) => part.width > 0);
        if (parts.length < 2) return 'no word';
        for (const part of parts) {
          if (part.left < box.left || part.right > box.right || part.top < box.top || part.bottom > box.bottom)
            return `outside: ${JSON.stringify([part, box])}`;
          const top = document.elementFromPoint(part.right - 1, part.top + part.height / 2);
          if (!top || !el.contains(top)) return `covered by ${top?.className}`;
        }
        return 'inside';
      }),
    )
    .toBe('inside');

/**
 * Opens the page at 09:40 on this Monday and waits until React has hydrated it, so no press is lost.
 */
async function open(page: Page, query = '', at = gulf(0, '09:40')) {
  await page.clock.setFixedTime(at);
  await visit(page, query);
}
async function visit(page: Page, query = '') {
  await page.goto(`/app/interviews${query}`);
  await hydrated(page.getByRole('radio', { name: 'List' }));
}

/** The point of `time` on a day of the week on show. */
async function pointAt(page: Page, days: number, time: string) {
  const [hour = '', minute = '0'] = time.split(':');
  const lane = grid(page).locator(`[data-time="${hour}:00:00"]`).first();
  await lane.scrollIntoViewIfNeeded();
  const row = await lane.boundingBox();
  const cell = await column(page, days).last().boundingBox();
  if (!row || !cell) throw new Error('not drawn');
  return { x: cell.x + cell.width / 2, y: row.y + 4 + (Number(minute) / 60) * row.height * 2 };
}

/** Drags `what`, held by its middle, until its top is at a time on a day; a name is dropped where the pointer is. */
async function drag(page: Page, what: Locator, days: number, time: string) {
  const to = await pointAt(page, days, time);
  const from = await what.boundingBox();
  if (!from) throw new Error('nothing to drag');
  const held = (await what.getAttribute('data-person')) ? 0 : from.height / 2;
  await page.mouse.move(from.x + from.width / 3, from.y + (held || 4));
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 3 + 12, from.y + held + 12, { steps: 3 });
  await page.mouse.move(to.x, to.y + held, { steps: 6 });
  await page.mouse.up();
}

let ayesha: string;
let workspaceId: string;
let rami: string;
let hassan: string;
const ids = { priya: '', huda: '', arjun: '' };
/** Arjun's and Priya's assessment, as beforeAll stores it. */
let scored: Assessment;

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
  rami = `rami.calendar.${stamp}@example.com`;
  hassan = `hassan.calendar.${stamp}@example.com`;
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
  const sara = await make('Sara Al Qahtani');
  const huda = await make('Huda Al Mansoori');
  await make('Anjali Iyer', PAYMENTS);
  await make('Omar Al Suwaidi', AI, true);
  // Next week: two at one time, the longest state among them. The week after: a Saturday evening.
  const maria = await make('Maria Santos');
  const rana = await make('Rana Malik');
  const khoury = await make('Rana Khoury', PAYMENTS);
  const karim = await make('Karim Nasser', PAYMENTS);
  const hessa = await make('Hessa Al Mazrouei', PAYMENTS);
  // A week of its own: five at one time, three at another, and one at 06:30.
  const five: string[] = [];
  for (const name of ['Tarek Mansour', 'Imran Qureshi', 'Sneha Iyer', 'Kristine Dela Cruz', 'Youssef Aziz'])
    five.push(await make(name));
  const three: string[] = [];
  for (const name of ['Fatima Al Hammadi', 'Layla Hassan', 'Maha Saleh']) three.push(await make(name));
  const early = await make('Hala Saleh');
  Object.assign(ids, { priya, huda, arjun });
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const ramiId = await syntheticUser(db, rami);
    const hassanId = await syntheticUser(db, hassan);
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, title)
        values (${workspaceId}, ${ramiId}, 'interviewer', 'active', 'Rami Panel'),
          (${workspaceId}, ${hassanId}, 'hiring_owner', 'active', 'Hassan Barakat')`);
      const book = (id: string, when: Date, status = 'scheduled', by = created.creatorUserId) =>
        tx.execute(sql`update interviews.interview set status = ${status}, scheduled_at = ${when.toISOString()},
          interviewer_user_id = ${by} where id = ${id}`);
      await book(priya, gulf(0, '10:00'), 'scheduled', ramiId);
      await book(daniel, gulf(0, '08:30'));
      await book(arjun, gulf(2, '13:00'));
      await book(sara, gulf(-4, '11:00'), 'completed');
      await book(maria, gulf(8, '10:00'), 'in_progress');
      await book(rana, gulf(8, '10:15'));
      await book(khoury, gulf(9, '10:00'));
      await book(karim, gulf(19, '19:00'));
      await book(hessa, gulf(9, '15:00'), 'cancelled');
      for (const id of five) await book(id, gulf(23, '10:00'), 'scheduled', ramiId);
      for (const id of three) await book(id, gulf(22, '10:00'), 'scheduled', ramiId);
      await book(early, gulf(24, '06:30'));
      // Karim's round was moved after Rami was marked not taking part: his part stays at the old time.
      await tx.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id, round,
          interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
        select gen_random_uuid(), workspace_id, application_id, job_id, candidate_id, 1, ${ramiId},
          ${gulf(-3, '12:00').toISOString()}, 'cancelled', rubric_version_id, competency_ids, created_by, now()
        from interviews.interview where id = ${karim}`);
      await tx.execute(sql`update interviews.interview set meeting_url = ${MEETING} where id = ${priya}`);
      await tx.execute(sql`update interviews.interview i set round = 2, competency_ids = (select array_agg(c.id)
        from jobs.competency c where c.rubric_version_id = i.rubric_version_id) where id = ${arjun}`);
      await tx.execute(sql`insert into interviews.guides (interview_id, workspace_id, status, gaps, created_at)
        values (${arjun}, ${workspaceId}, 'no_gaps', '[]'::jsonb, now())`);
      // AIV-P1-073: their result is what assess() gives submitted work at the first competency's need and a claim on
      // the rest, so no score is typed; it cites that (synthetic) item, as a score must (AIV-P1-325).
      const rubric = await createApprovedRubricReads().approvedRubric(tx, workspaceId, jobs.get(AI) ?? '');
      if (!rubric) throw new Error(`${AI} has no approved rubric.`);
      scored = assess(
        { versionId: rubric.id, competencies: rubric.competencies },
        rubric.competencies.map((c, k) => ({
          itemId: crypto.randomUUID(),
          competencyId: c.id,
          level: c.levelNeeded,
          ...(k === 0
            ? ({ strength: 'medium', provenance: 'submitted' } as const)
            : ({ strength: 'supporting', provenance: 'claim' } as const)),
        })),
      );
      await tx.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id, rubric_version_id,
          backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence, competencies, assessed_at)
        select gen_random_uuid(), workspace_id, candidate_id, job_id, rubric_version_id, ${scored.backedScore},
          ${scored.upperBound}, ${scored.meetsNeed}, ${scored.competencyCount},
          ${JSON.stringify(scored.missingCritical)}::jsonb, ${scored.confidence},
          ${JSON.stringify(scored.competencies)}::jsonb, now()
        from interviews.interview where id in (${arjun}, ${priya})`);
    });
    const jobId = jobs.get(AI) ?? '';
    await workspaces.withWorkspace({ userId: created.creatorUserId }, workspaceId, async (ctx) => {
      for (const userId of [ramiId, hassanId]) await workspaces.grantJobAccess(ctx, { userId, jobId });
    });
  } finally {
    await db.$client.end();
  }
});

test.describe.configure({ mode: 'serial' });

test('Scenario: The page answers the first questions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  await expect(page.getByRole('radio', { name: 'Week' })).toBeChecked();
  await expect(grid(page)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Calendar' })).toHaveCount(0);
  await expect(page.getByText('Redesign')).toHaveCount(0);
  await expect(
    page.getByText('This week: 3 interviews, 1 scorecard to fill in, 2 people to schedule.', { exact: true }),
  ).toBeVisible();
  const next = page.getByRole('button', { name: /^Up next · 10:00/ });
  await expect(next).toContainText('Priya Nair, Round 1');
  await expect(upNext(page)).toContainText('20min');
  await expect(upNext(page).getByRole('link', { name: 'Open scorecard' })).toBeVisible();
  const join = page.getByRole('link', { name: 'Join the call with Priya Nair in Teams' });
  await expect(join).toHaveAttribute('href', MEETING);
  await expect(join).toHaveAttribute('rel', 'noopener noreferrer');
  // "Waiting on you": the scorecard due, then the people to schedule (R-Interviews.dc.html).
  const due = queue(page).getByRole('region', { name: 'Scorecards due' });
  await expect(due).toContainText('Daniel Novak');
  await expect(due).toContainText('Scorecard due');
  await expect(due.getByRole('link', { name: 'Open scorecard for Daniel Novak' })).toBeVisible();
  await expect(queue(page).getByRole('button', { name: /^Find a time for / })).toHaveCount(2);
  await expect(page.getByRole('radio', { name: 'Day' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Month' })).toBeVisible();
  await expect(page.getByText('Ask Credalent, or let your agent do it')).toBeVisible();
  await expect(page.getByText('list_interviews_to_schedule', { exact: true })).toBeVisible();
  await expect(grid(page).getByRole('columnheader')).toHaveCount(5);
  await expect(page.getByRole('heading', { name: new RegExp(`^${Number(day(0).slice(8))}.* to `) })).toBeVisible();
  await expect(grid(page).getByRole('columnheader').last()).toContainText('Free day');
  await expect(grid(page).getByText('Lunch').first()).toBeVisible();
  await expect(grid(page).locator('.calendar-now')).toBeVisible();
  // Nothing inside the calendar scrolls, and "Selected" stands beside it.
  const boxes = await grid(page).evaluate((root) =>
    [root, ...root.querySelectorAll('*'), root.parentElement?.parentElement]
      .filter((el) => el && el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))
      .map((el) => el?.className),
  );
  expect(boxes).toEqual([]);
  expect((await selected(page).boundingBox())?.x).toBeGreaterThan(
    await grid(page).evaluate((el) => el.getBoundingClientRect().right),
  );
  // One primary button per view (DESIGN.md).
  await expect(primaryButtons(page)).toHaveText(['Schedule']);
  // Up next goes to what it names.
  await next.click();
  await expect(selected(page)).toContainText('Priya Nair');
});

test('Scenario: Colours with words', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page);
  for (const [name, word, colour] of [
    ['Priya Nair', 'In 20 min', '--brand-subtle'],
    ['Daniel Novak', 'Scorecard due', '--err-bg'],
    ['Arjun Menon', 'Upcoming', '--info-bg'],
  ] as const) {
    await expect(state(page, name).getByText(word, { exact: true })).toBeVisible();
    await expect(state(page, name).locator('svg')).toBeVisible();
    expect(await background(entry(page, name))).toBe(await token(page, colour));
  }
  const legend = page.getByRole('list', { name: 'What the colours mean' });
  await expect(legend.getByRole('listitem')).toHaveText([
    'Next',
    'Today',
    'Upcoming',
    'Scorecard due',
    'Completed',
    'Suggested time',
    'NewJust booked',
  ]);
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(state(page, 'Sara Al Qahtani').getByText('Completed', { exact: true })).toBeVisible();
  expect(await background(entry(page, 'Sara Al Qahtani'))).toBe(await token(page, '--ok-bg'));
});

test('Scenario: Select an interview', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  await entry(page, 'Arjun Menon').click();
  const panel = selected(page);
  await expect(panel.getByRole('heading', { name: 'Arjun Menon' })).toBeVisible();
  await expect(
    panel.getByRole('img', {
      name: `${scored.backedScore} of 100 backed by evidence · up to ${scored.upperBound} if claims hold`,
    }),
  ).toBeVisible();
  // AIV-P1-328: the visible score is the one notation, never a bare number ring.
  await expect(panel).toContainText(`${scored.backedScore} of 100up to ${scored.upperBound} if claims hold`);
  await expect(panel).toContainText(`${AI} · Round 2`);
  await expect(panel).toContainText(/Wed \d+ [A-Z][a-z]{2}, 13:00 to 13:45/);
  await expect(panel).toContainText('You');
  await expect(panel.getByText('Test in this interview')).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'System design' })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Interview guide' })).toHaveAttribute(
    'href',
    `/app/interviews/${ids.arjun}`,
  );
  await expect(panel.getByRole('button', { name: 'Reschedule Arjun Menon' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The chosen interview is page state: nothing in the address or the browser's storage names it.
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(storage + page.url()).not.toMatch(/Arjun|Menon|[0-9a-f]{8}-[0-9a-f]{4}-/);
});

test('"Send invitation" opens the confirmed preview for a booked interview, and "Not now" sends nothing', async ({
  page,
}) => {
  await signIn(page, { email: ayesha });
  await open(page);
  await entry(page, 'Arjun Menon').click();
  await selected(page).getByText('More actions').click();
  await selected(page).getByRole('button', { name: 'Send invitation to Arjun Menon' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invitation for Round 2' });
  const card = dialog.getByRole('region', { name: 'Preview: invitation to Arjun Menon' });
  await expect(card).toContainText('13:00 Gulf time');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toBeHidden();
  expect(await emails('interview-invitation')).toBe(0);
});

// SAFETY: mutation check: eventDrop saved the new time itself instead of opening the dialog -> this test failed (Arjun moved)
test('Scenario: Reschedule by dragging', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1500 });
  await signIn(page, { email: ayesha });
  await open(page);
  const before = await stored(ids.arjun);
  await drag(page, entry(page, 'Arjun Menon'), 3, '14:00');
  const dialog = page.getByRole('dialog', { name: 'Reschedule Round 2' });
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day(3));
  await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('14:00');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(column(page, 2)).toContainText('Arjun Menon');
  await expect(column(page, 3)).not.toContainText('Arjun Menon');
  expect(await stored(ids.arjun)).toEqual(before);
});

test('Scenario: Schedule from anywhere: the header, an empty time, and dragging', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1500 });
  await signIn(page, { email: ayesha });
  await open(page);
  const dialog = page.getByRole('dialog');
  // The header: nobody is known yet.
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Schedule an interview' })).toBeVisible();
  await expect(dialog.getByLabel('Candidate').getByRole('option')).toHaveCount(3);
  await page.keyboard.press('Escape');
  // An empty time: the time is known, the person is not.
  const empty = await pointAt(page, 4, '11:00');
  await page.mouse.click(empty.x, empty.y);
  await dialog.getByLabel('Candidate').selectOption({ label: `Anjali Iyer · ${PAYMENTS} · Round 1` });
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day(4));
  await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('11:00');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // Dragging: both are known.
  await drag(page, queue(page).locator('[data-person]').filter({ hasText: 'Anjali Iyer' }), 3, '11:00');
  await expect(dialog).toContainText(`Anjali Iyer · ${PAYMENTS}`);
  await expect(dialog.getByLabel('Candidate')).toHaveCount(0);
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day(3));
  await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('11:00');
  await page.keyboard.press('Escape');
  await expect(grid(page).getByText('Anjali Iyer')).toHaveCount(0);
  expect(await inWorkspace(sql`select 1 from interviews.interview where status = 'to_schedule'`)).toHaveLength(2);
});

test('Scenario: Find a time, by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  const find = queue(page).getByRole('button', { name: 'Find a time for Huda Al Mansoori' });
  await find.focus();
  await page.keyboard.press('Enter');
  await expect(find).toHaveAttribute('aria-expanded', 'true');
  await expect(queue(page)).toContainText('No other interview in Credalent then.');
  await expect(queue(page)).toContainText('Credalent cannot see Outlook or Google calendars.');
  const times = queue(page).getByRole('group', { name: 'Suggested times for Huda Al Mansoori' }).getByRole('button');
  await expect(times).toHaveText([
    `Tue ${dayMonth(1)}, 10:00 Gulf time`,
    `Wed ${dayMonth(2)}, 10:00 Gulf time`,
    `Thu ${dayMonth(3)}, 10:00 Gulf time`,
  ]);
  await expect(grid(page).locator('.calendar-slot')).toHaveCount(3);
  await times.first().focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await expect(dialog).toContainText('Huda Al Mansoori');
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day(1));
  await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('10:00');
  expect(await stored(ids.huda)).toEqual({ status: 'to_schedule', scheduled_at: null });
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toBeHidden();
  await expect(column(page, 1)).toContainText(/10:00.*Huda Al Mansoori/);
  await expect(state(page, 'Huda Al Mansoori')).toContainText('New');
  await expect(selected(page)).toBeFocused();
  await expect(queue(page)).not.toContainText('Huda Al Mansoori');
  await expect(selected(page)).toContainText('Huda Al Mansoori');
  await expect(grid(page).locator('.calendar-slot')).toHaveCount(0);
  expect(await emails('interview-invitation')).toBe(0);
});

// SAFETY: mutation check: weekends always hidden in gridOf -> this test failed (no Saturday column)
test('Scenario: Records are never removed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  const done = queue(page).getByRole('region', { name: 'Done without a booked time' });
  await expect(done).toContainText('Omar Al Suwaidi');
  await expect(done.getByRole('button', { name: 'Plan Round 2 for Omar Al Suwaidi' })).toBeVisible();
  await expect(queue(page).getByRole('button', { name: /^Find a time for / })).toHaveCount(1);
  // A Saturday at 19:00 brings its day and its hour; Sunday stays out.
  await open(page, `?show=week&date=${day(14)}`);
  await expect(grid(page).getByRole('columnheader')).toHaveCount(6);
  await expect(column(page, 19)).toContainText(/19:00.*Karim Nasser/);
  await expectStateInside(entry(page, 'Karim Nasser'));
  await expect(grid(page).getByText('19:00', { exact: true }).first()).toBeVisible();
  // A cancelled one stays where it was, with its word.
  await open(page, `?show=week&date=${day(7)}`);
  await expect(state(page, 'Hessa Al Mazrouei').getByText('Cancelled', { exact: true })).toBeVisible();
  await open(page, '?show=list');
  const table = page.getByRole('table', { name: 'Interviews' });
  for (const name of ['Priya Nair', 'Daniel Novak', 'Arjun Menon', 'Anjali Iyer', 'Karim Nasser'])
    await expect(table).toContainText(name);
  await page.locator('label').filter({ hasText: 'Completed' }).click();
  for (const name of ['Sara Al Qahtani', 'Omar Al Suwaidi']) await expect(table).toContainText(name);
  await page.locator('label').filter({ hasText: 'Cancelled' }).click();
  await expect(table).toContainText('Hessa Al Mazrouei');
});

// SAFETY: mutation check: the short word left out of calendar.css -> the tests with two at one time failed (outside)
for (const width of [1280, 1440, 1920, 2560])
  for (const show of ['week', 'month'])
    test(`A state stays inside its own entry, also with two at one time: ${show} at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await signIn(page, { email: ayesha });
      await open(page, `?show=${show}&date=${day(0)}`);
      for (const name of ['Priya Nair', 'Daniel Novak', 'Arjun Menon']) await expectStateInside(entry(page, name));
      // The calendar takes a wide window's room; the right-hand column keeps its width.
      if (width >= 1440) expect((await selected(page).boundingBox())?.width).toBe(360);
      // Due is the widest state. From here on one more scorecard is due than at the start.
      await inWorkspace(sql`update interviews.interview set status = 'scorecard_due' where status = 'in_progress'`);
      await open(page, `?show=${show}&date=${day(7)}`);
      for (const name of ['Maria Santos', 'Rana Malik', 'Rana Khoury']) await expectStateInside(entry(page, name));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

// SAFETY: mutation check: step() from the last render instead of the address -> this test failed (one step)
test('Two quick presses are two steps, with no request to the server, and the URL holds the view and date only', async ({
  page,
}) => {
  await signIn(page, { email: ayesha });
  await open(page);
  await expect(grid(page)).toBeVisible();
  const asked: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/app/interviews') asked.push(request.url());
  });
  // Both presses in one task: nothing renders between them.
  await page
    .getByRole('button', { name: 'Next week' })
    .evaluate((button: HTMLButtonElement) => (button.click(), button.click()));
  await expect(column(page, 14).first()).toBeVisible();
  expect(new URL(page.url()).search).toBe(`?show=week&date=${day(14)}`);
  expect(asked).toEqual([]);
});

// SAFETY: mutation check: timeZone="local" in InterviewCalendar -> this test failed (Arjun drawn four hours off)
test.describe('in another browser time zone', () => {
  test.use({ timezoneId: 'Europe/London' });
  test('times stay in the workspace time zone, drawn and dropped', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1500 });
    await signIn(page, { email: ayesha });
    await open(page);
    await expect(page.getByText('Gulf time', { exact: true })).toBeVisible();
    await expect(column(page, 2)).toContainText(/13:00.*Arjun Menon/);
    const at = await entry(page, 'Arjun Menon').boundingBox();
    expect(Math.abs((at?.y ?? 0) - (await pointAt(page, 2, '13:00')).y)).toBeLessThan(8);
    await drag(page, entry(page, 'Arjun Menon'), 3, '09:00');
    const dialog = page.getByRole('dialog', { name: 'Reschedule Round 2' });
    await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day(3));
    await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('09:00');
  });
});

for (const show of ['Day', 'Week', 'Month', 'List'])
  test(`Scenario: Axe finds nothing in light and dark: ${show}`, async ({ page }) => {
    await signIn(page, { email: ayesha });
    await open(page, `?show=${show.toLowerCase()}`);
    await expect(page.getByRole('radio', { name: show })).toBeChecked();
    if (show === 'List') await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
    else await expect(entry(page, 'Priya Nair')).toBeVisible();
    if (show === 'Week') await queue(page).getByRole('button', { name: 'Find a time for Anjali Iyer' }).click();
    await expectAccessibleInBothThemes(page);
  });

for (const theme of themes)
  test(`the Interviews week against the artboard (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, { email: ayesha });
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(entry(page, 'Priya Nair')).toBeVisible();
    // The week is "the Monday after the run's own day": its dates move, the layout does not.
    await expect(page).toHaveScreenshot(`interviews-week-${theme}.png`, {
      fullPage: true,
      mask: [...volatile(page), grid(page).getByRole('columnheader')],
    });
  });

test('Scenario: Keyboard path: the views, the weeks, an interview, and back from its dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  await page.getByRole('radio', { name: 'Week' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: 'Day' })).toBeChecked();
  await expect(page).toHaveURL(/show=day/);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/show=week/);
  const arjun = entry(page, 'Arjun Menon');
  await arjun.focus();
  await page.keyboard.press('Enter');
  await expect(selected(page)).toContainText('Arjun Menon');
  const move = selected(page).getByRole('button', { name: 'Reschedule Arjun Menon' });
  await move.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Reschedule Round 2' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(move).toBeFocused();
});

test('With "Selected" below the calendar, choosing an interview brings it into view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  await entry(page, 'Arjun Menon').click();
  await expect(selected(page)).toBeFocused();
  await expect(selected(page).getByRole('heading', { name: 'Arjun Menon' })).toBeInViewport();
});

test('Scenario: A phone opens on List, with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, { email: ayesha });
  await open(page);
  await expect(page.getByRole('radio', { name: 'List' })).toBeChecked();
  const list = page.getByRole('list', { name: 'Interviews' });
  await expect(list.getByRole('listitem').filter({ hasText: 'Arjun Menon' })).toContainText('Scheduled');
  await expect(list.getByRole('button', { name: 'Reschedule Arjun Menon' })).toBeVisible();
  const wide = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('main *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && /auto|scroll|visible/.test(getComputedStyle(el).overflowX))
      .filter((el) => el.clientWidth > 0 && getComputedStyle(el).display !== 'inline')
      // A filter-tab strip scrolls sideways on a phone by design (AIV-P1-358), marked by its edge fade.
      .filter((el) => !el.classList.contains('max-md:scroll-fade-end'))
      .map((el) => el.className),
  );
  expect(wide).toEqual([]);
  await expectAccessibleInBothThemes(page);
});

// SAFETY: mutation check: a static import of InterviewCalendar in CalendarSection -> this test failed (library in List)
test('The library loads only on this page, and not for List', async ({ page }) => {
  const bodies: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.ok() && response.url().includes('/_next/static/') && response.url().includes('.js'))
      bodies.push(response.text().catch(() => ''));
  });
  // The library's own code names its views; the app's chunks do not.
  const loaded = async () => (await Promise.all(bodies)).some((text) => text.includes('timeGridWeek'));
  await signIn(page, { email: ayesha });
  await expect(page).toHaveURL(/\/app/);
  await page.waitForLoadState('networkidle');
  bodies.length = 0;
  await open(page, '?show=list');
  await expect(page.getByRole('table', { name: 'Interviews' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(bodies.length).toBeGreaterThan(0);
  expect(await loaded()).toBe(false);
  await page
    .locator('label')
    .filter({ hasText: /^Week$/ })
    .click();
  await expect(grid(page)).toBeVisible();
  expect(await loaded()).toBe(true);
});

// SAFETY: mutation check: loadInterviews lists as an admin (an unscoped read feeding the calendar) -> this test failed
// SAFETY: mutation check: calendarFacts reads the ranking for an interviewer too -> this test failed (a score)
test('Scenario: No more than before', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: rami });
  await open(page);
  await expect(entry(page, 'Priya Nair')).toBeVisible();
  await expect(grid(page).locator('[data-entry]')).toHaveCount(1);
  await expect(page.getByText(/Daniel|Arjun|Huda|Anjali|Omar/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Schedule|Reschedule|Find a time/ })).toHaveCount(0);
  await expect(queue(page)).toHaveCount(0);
  await expect(selected(page).getByRole('link', { name: /Join on Teams/ })).toHaveAttribute('href', MEETING);
  // He judges what he sees in the interview: no score.
  await expect(page.getByRole('img', { name: /backed by evidence/ })).toHaveCount(0);
  await drag(page, entry(page, 'Priya Nair'), 1, '12:00');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(column(page, 0)).toContainText('Priya Nair');

  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: hassan });
  await open(page);
  await expect(entry(page, 'Arjun Menon')).toBeVisible();
  await expect(page.getByText('Anjali Iyer')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Schedule|Reschedule|Find a time/ })).toHaveCount(0);
  await entry(page, 'Priya Nair').click();
  await expect(
    selected(page).getByRole('img', { name: new RegExp(`^${scored.backedScore} of 100 backed by evidence`) }),
  ).toBeVisible();
  await expect(selected(page)).toContainText('Teams meeting link saved');
  await expect(selected(page).getByRole('link', { name: /Join/ })).toHaveCount(0);
});

test('A direct call is still refused', async ({ page, context }) => {
  // Ayesha's own "Reschedule" request is caught on its way out (nothing is saved), then sent as Rami, an interviewer.
  let call: { headers: Record<string, string>; body: string } | null = null;
  await page.route('**/app/interviews**', async (route) => {
    const request = route.request();
    if (!('next-action' in request.headers())) return route.continue();
    call = { headers: request.headers(), body: request.postData() ?? '' };
    return route.abort();
  });
  await signIn(page, { email: ayesha });
  await open(page);
  const before = await stored(ids.priya);
  await entry(page, 'Priya Nair').click();
  await selected(page).getByText('More actions').click();
  await selected(page).getByRole('button', { name: 'Reschedule Priya Nair' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reschedule Round 1' });
  await dialog.getByLabel('Time (Gulf time)').fill('16:00');
  await dialog.getByRole('button', { name: 'Reschedule', exact: true }).click();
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
  expect(await stored(ids.priya)).toEqual(before);
});

// SAFETY: mutation check: the day read from the UTC date -> this test failed (today was taken for yesterday)
test('Month: a day, and a name dropped on it, open the dialog on that day; a past day does not', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1500 });
  await signIn(page, { email: ayesha });
  // The 15th, so the days around it are on show.
  const middle = `${day(0).slice(0, 8)}15`;
  await open(page, `?show=month&date=${middle}`, new Date(`${middle}T09:40:00+04:00`));
  const cell = (date: string) => grid(page).locator(`[role="cell"][data-date="${date}"]`);
  const corner = { position: { x: 8, y: 8 } };
  const dialog = page.getByRole('dialog');
  await cell(plus(middle, -1)).click(corner);
  await expect(dialog).toHaveCount(0);
  for (const date of [middle, plus(middle, 12)]) {
    await cell(date).click(corner);
    await dialog.getByLabel('Candidate').selectOption({ label: `Anjali Iyer · ${PAYMENTS} · Round 1` });
    await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(date);
    await expect(dialog.getByLabel('Time (Gulf time)')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  const from = await queue(page).locator('[data-person]').filter({ hasText: 'Anjali Iyer' }).boundingBox();
  const to = await cell(plus(middle, 12)).boundingBox();
  if (!from || !to) throw new Error('not drawn');
  await page.mouse.move(from.x + 60, from.y + 6);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(dialog).toContainText('Anjali Iyer');
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(plus(middle, 12));
});

// SAFETY: mutation check: `now` given as a function of the opening time -> this test failed (the line stayed)
test('The now line moves with the clock, and today with midnight', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1500 });
  await signIn(page, { email: ayesha });
  await page.clock.install({ time: gulf(0, '09:40') });
  await visit(page);
  const line = grid(page).locator('.calendar-now');
  await expect(line).toBeVisible();
  const top = async () => (await line.boundingBox())?.y ?? 0;
  const before = await top();
  await page.clock.fastForward('02:00:00');
  // Two hours of 76 px.
  await expect.poll(async () => Math.round((await top()) - before)).toBeGreaterThan(145);
  expect((await top()) - before).toBeLessThan(159);
  const tint = await background(column(page, 0).last());
  expect(tint).not.toBe(await background(column(page, 1).last()));
  await page.clock.fastForward('13:00:00');
  await expect.poll(() => background(column(page, 1).last())).toBe(tint);
  expect(await background(column(page, 0).last())).not.toBe(tint);
  await expect(grid(page).locator('[data-today]')).toHaveText(/^Tue/);
});

// SAFETY: mutation check: Up next only before the start -> this test failed (Up next named someone else at 10:05)
test('A page left open over a start keeps "Join" and the interview in view until its end', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await page.clock.install({ time: gulf(0, '09:40') });
  await visit(page);
  const next = page.getByRole('button', { name: /^Up next/ });
  const joinNext = page.getByRole('link', { name: 'Join the call with Priya Nair in Teams' });
  const joinSelected = selected(page).getByRole('link', { name: /^Join on Teams/ });
  await expect(next).toContainText('Priya Nair');
  await expect(joinSelected).toBeVisible();
  // AIV-P1-514: the due count is no card of its own; the scorecards due are the rows under To schedule.
  const due = () => queue(page).getByRole('region', { name: 'Scorecards due' }).getByRole('listitem').count();
  const before = await due();
  await page.clock.fastForward('00:25:00');
  const now = page.getByRole('button', { name: /^Now · 10:00/ });
  await expect(now).toContainText('Priya Nair');
  await expect(joinNext).toBeVisible();
  await expect(selected(page).getByRole('heading', { name: 'Priya Nair' })).toBeVisible();
  await expect(selected(page)).toContainText('10:00 to 10:45 Gulf time · now');
  await expect(joinSelected).toBeVisible();
  await expect(selected(page).getByRole('link', { name: 'Fill in scorecard' })).toBeVisible();
  // Under way is not due yet.
  await expect(state(page, 'Priya Nair').getByText('In progress', { exact: true })).toBeVisible();
  expect(await due()).toBe(before);
  await page.clock.fastForward('00:45:00');
  await expect(state(page, 'Priya Nair').getByText('Scorecard due', { exact: true })).toBeVisible();
  expect(await due()).toBe(before + 1);
  await expect(next).toBeVisible();
  await expect(next).not.toContainText('Priya Nair');
});

test('Choosing an interview is said once, and the entry says it is chosen; the countdown is not read out', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page);
  const said = page.getByRole('status').filter({ hasText: /^Selected: / });
  await expect(said).toHaveCount(0);
  await expect(entry(page, 'Priya Nair')).toHaveAttribute('aria-pressed', 'true');
  await entry(page, 'Arjun Menon').click();
  await expect(said).toHaveText('Selected: Arjun Menon, Round 2');
  await expect(entry(page, 'Arjun Menon')).toHaveAttribute('aria-pressed', 'true');
  await expect(entry(page, 'Priya Nair')).toHaveAttribute('aria-pressed', 'false');
  await expect(selected(page).locator('[aria-live]')).toHaveCount(0);
});

test('An early interview: every hour stands on its line but the first', async ({ page }) => {
  await signIn(page, { email: ayesha });
  await open(page, `?show=week&date=${day(21)}`);
  await expect(column(page, 24)).toContainText(/06:30.*Hala Saleh/);
  /** How far an hour's text starts below its line. */
  const offset = (hour: string) =>
    grid(page)
      .locator(`.calendar-hour[data-time="${hour}:00:00"]`)
      .evaluate((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        return Math.round(words.getBoundingClientRect().top - el.getBoundingClientRect().top);
      });
  expect(await offset('06')).toBeGreaterThanOrEqual(0);
  expect(await offset('08')).toBeLessThan(0);
  expect(await offset('08')).toBe(await offset('09'));
});

test('A crowded time: "+1" opens Day, "+1" there opens List, and a suggested time never takes a place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page, '', gulf(21, '09:40'));
  // Three at once on Tuesday, all Rami's: Ayesha is free then, so 10:00 is suggested, and the third still says "+1".
  const tuesday = column(page, 22);
  await queue(page).getByRole('button', { name: 'Find a time for Anjali Iyer' }).click();
  const times = queue(page).getByRole('group', { name: 'Suggested times for Anjali Iyer' }).getByRole('button');
  await expect(times.first()).toHaveText(`Tue ${dayMonth(22)}, 10:00 Gulf time`);
  await expect(tuesday.locator('[data-entry]')).toHaveCount(2);
  for (const shown of await tuesday
    .locator('[role="button"]')
    .filter({ has: page.locator('[data-entry]') })
    .all())
    await expectStateInside(shown);
  const more = tuesday.getByRole('button', { name: 'Show 1 more interview at this time', exact: true });
  await expect(tuesday.locator('.calendar-slot')).toHaveCount(0);
  await expect(queue(page)).not.toContainText('Also shown on the calendar.');
  // Thursday has room: the dashed slot itself opens the dialog.
  const slot = grid(page).locator('.calendar-slot').last();
  const drawn = await slot.evaluate((el) => el.closest('[data-date]')?.getAttribute('data-date'));
  await slot.click();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await expect(dialog).toContainText('Anjali Iyer');
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(drawn ?? '');
  await page.keyboard.press('Escape');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`show=day&date=${day(22)}$`));
  await expect(grid(page).locator('[data-entry]')).toHaveCount(3);
  // Five at once on Wednesday: Day has room for four.
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(grid(page).locator('[data-entry]')).toHaveCount(4);
  await column(page, 23).getByRole('button', { name: 'Show 1 more interview at this time', exact: true }).click();
  await expect(page).toHaveURL(/show=list/);
  const table = page.getByRole('table', { name: 'Interviews' });
  for (const name of ['Tarek Mansour', 'Imran Qureshi', 'Sneha Iyer', 'Kristine Dela Cruz', 'Youssef Aziz'])
    await expect(table).toContainText(name);
  await expect(queue(page).locator('[data-person]')).toHaveCount(0);
});

test('An interviewer marked not taking part is a record of their part, not of a cancelled interview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page, `?show=week&date=${day(-7)}`);
  const part = entry(page, 'Karim Nasser');
  await expect(part).toContainText('Not taking part');
  await expect(part).toContainText('Rami Panel');
  await expect(part).not.toContainText('Cancelled');
  await part.click();
  await expect(selected(page)).toContainText('Rami Panel is not taking part. The interview goes on without them.');
  await open(page, '?show=list');
  await page.locator('label').filter({ hasText: 'Cancelled' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Karim Nasser' })).toContainText('Not taking part');
});

test('Beside "+1" the countdown is "20m", read as "20 min"', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: ayesha });
  await open(page, '', gulf(22, '09:40'));
  const next = grid(page).locator('.look-next [data-status]');
  await expect(next.getByText('20m', { exact: true })).toBeVisible();
  await expect(next.locator('.calendar-short')).toBeHidden();
  await expect(grid(page).getByRole('button', { name: /20 min/ })).toHaveCount(1);
  await expectStateInside(grid(page).locator('.look-next'));
  // With the room of a Month cell, the whole unit.
  await open(page, `?show=month&date=${day(22)}`, gulf(22, '09:40'));
  await expect(next.locator('.calendar-short')).toHaveText('20 min');
  await expect(next.locator('.calendar-short')).toBeVisible();
});

test('"Nothing booked ahead" points to To schedule only for someone who can schedule', async ({ page }) => {
  await signIn(page, { email: rami });
  await open(page, '', gulf(40, '09:40'));
  await expect(page.getByText('Nothing booked ahead')).toBeVisible();
  await expect(page.getByText('Find a time for someone under Waiting on you.')).toHaveCount(0);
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
  await selected(page).getByText('More actions').click();
  await selected(page).getByRole('button', { name: 'Start interview with Priya Nair' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/interviews/${ids.priya}$`));
  expect((await stored(ids.priya))?.['status']).toBe('in_progress');
});
