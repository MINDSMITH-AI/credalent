import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import type { Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-200, a step of J3: the candidate answers, from the interview page link, whether a transcript may be used and
// whether live tasks may be sent, and asks for extra time. The interviewer's live page and the calendar's panel show the
// answers. A workspace of its own. Synthetic cast (personas.md).

const NAMES = ['Daniel Novak', 'Huda Al Mansoori', 'Sara Al Qahtani', 'Priya Nair', 'Arjun Menon'] as const;
type Name = (typeof NAMES)[number];
const TEAMS = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';

let creator: string;
let creatorUserId: string;
let workspaceId: string;
const interviewIds = new Map<string, string>();
const id = (name: Name) => interviewIds.get(name) ?? '';

/** Next week's day at `hour` in Dubai (UTC+4, no daylight saving). */
const at = (day: number, hour: number) => {
  const date = new Date(Date.now() + (6 + day) * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${date}T${String(hour - 4).padStart(2, '0')}:00:00.000Z`);
};

type Ctx = Parameters<Parameters<ReturnType<typeof createWorkspaces>['withWorkspace']>[2]>[0];
const unwired = async (): Promise<never> => {
  throw new Error('not wired in this spec');
};
async function asRecruiter<T>(
  work: (ctx: Ctx, interviews: ReturnType<typeof createInterviews>) => Promise<T>,
): Promise<T> {
  const pool = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(pool);
    const workspaces = createWorkspaces(pool, audit);
    const interviews = createInterviews(
      workspaces,
      createJobs(workspaces, audit),
      createApprovedRubricReads().approvedRubric,
      findApplication,
      undefined,
      {
        latestAssessment: unwired,
        previewScoreChange: unwired,
        applyScoreChange: unwired,
        recordSummaryEvidence: unwired,
        auditMeetingLink: async () => {},
        auditRescheduled: async () => {},
      },
    );
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) => work(ctx, interviews));
  } finally {
    await pool.$client.end();
  }
}
const rows = <R extends Record<string, unknown>>(query: SQL) =>
  asRecruiter(async ({ tx }) => [...(await tx.execute<R>(query))]);

/** Books `name` at `time` with the Teams link, and returns the page link the invitation carries. */
const book = (name: Name, time: Date) =>
  asRecruiter(async (ctx, interviews) => {
    const booked = await interviews.scheduleInterview(ctx, {
      interviewId: id(name),
      scheduledAt: time,
      interviewerUserId: creatorUserId,
      meetingUrl: TEAMS,
    });
    if (booked.status !== 'scheduled') throw new Error(`${name} was not booked: ${booked.status}`);
    return `/i/${(await interviews.issueCandidateLink(ctx, id(name))).token}`;
  });

/**
 * Its own address for the candidate's browser: the page keeps a budget of 30 views and answers a minute per address
 * (AIV-P1-199), shared by every spec of a shard, so these many answers must not spend another spec's.
 */
let nextAddress = 10;
const ownAddress = () => ({ 'x-forwarded-for': `198.51.100.${nextAddress++}` });

const answers = (name: Name) =>
  rows<{ transcription: boolean; challenges: boolean; extra_time: boolean; wording_version: string }>(
    sql`select transcription, challenges, extra_time, wording_version from interviews.candidate_consents
      where interview_id = ${id(name)} order by answered_at`,
  );
const audited = async (name: Name) =>
  (
    await rows<{ n: number }>(sql`select count(*)::int as n from audit.entry
      where subject_id = ${id(name)} and action = 'interview.consent_recorded' and actor_type = 'candidate'`)
  )[0]?.n;

/** What the interviewer's live page shows of the answers. */
const liveBadges = (page: Page) => page.getByRole('list', { name: "Candidate's answers" });

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+interview-consent-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Interview consent ${stamp}`));
  let jobId: string | undefined;
  for (const candidate of NAMES) {
    const made = await jobWithInterview(
      { workspaceId, creatorUserId },
      {
        title: 'Senior AI Engineer',
        candidate,
        jobId,
        email: `${candidate.toLowerCase().replaceAll(' ', '.')}+${stamp}@example.com`,
      },
    );
    jobId = made.jobId;
    interviewIds.set(candidate, made.interviewId);
  }
});

test.describe.configure({ mode: 'serial' });

test('Scenario: Agree to both and ask for extra time, by keyboard, and the interviewer sees it', async ({
  page,
  browser,
  baseURL,
}) => {
  const path = await book('Daniel Novak', at(1, 14));
  const candidate = await browser.newContext({ ...(baseURL && { baseURL }), extraHTTPHeaders: ownAddress() });
  try {
    const theirs = await candidate.newPage();
    await theirs.goto(path);
    await expect(theirs.getByRole('heading', { name: 'Your answers about the call' })).toBeVisible();
    await expect(theirs.getByText(/Credalent stores no video or audio\./)).toBeVisible();
    await expect(theirs.getByText(/The meeting tool may also show its own notice\./)).toBeVisible();
    await expect(theirs.getByText('You have not answered yet. No answer counts as no.')).toBeVisible();
    const yes = theirs.getByRole('radio', { name: 'Yes, transcribe' });
    await hydrated(yes);
    // Keyboard only: Tab reaches each radio group, ArrowUp picks "Yes", Space ticks extra time, Tab reaches Save.
    await theirs.getByRole('checkbox', { name: 'I have read the guidelines' }).focus();
    await theirs.keyboard.press('Tab');
    await expect(theirs.getByRole('radio', { name: 'No, notes only' })).toBeFocused();
    await theirs.keyboard.press('ArrowUp');
    await expect(yes).toBeChecked();
    await theirs.keyboard.press('Tab');
    await expect(theirs.getByRole('radio', { name: 'No', exact: true })).toBeFocused();
    await theirs.keyboard.press('ArrowUp');
    await expect(theirs.getByRole('radio', { name: 'Yes', exact: true })).toBeChecked();
    await theirs.keyboard.press('Tab');
    await expect(theirs.getByRole('checkbox', { name: 'I would like extra time on timed tasks.' })).toBeFocused();
    await theirs.keyboard.press('Space');
    await expect(theirs.getByText('Not saved yet. Save to apply.')).toBeVisible();
    await theirs.keyboard.press('Tab');
    const save = theirs.getByRole('button', { name: 'Save my answers' });
    await expect(save).toBeFocused();
    await theirs.keyboard.press('Enter');
    await expect(theirs.getByText('Your answers are saved. You can change them until the call starts.')).toBeVisible();
    // The button is aria-disabled while it waits, not disabled, so the focus stays where the candidate left it.
    await expect(save).toBeFocused();
    expect(await answers('Daniel Novak')).toEqual([
      { transcription: true, challenges: true, extra_time: true, wording_version: 'interview-consent@1' },
    ]);
    expect(await audited('Daniel Novak')).toBe(1);
    // Kept: a reload shows the answers as given.
    await theirs.reload();
    await expect(theirs.getByRole('radio', { name: 'Yes, transcribe' })).toBeChecked();
    await expect(theirs.getByRole('checkbox', { name: 'I would like extra time on timed tasks.' })).toBeChecked();
  } finally {
    await candidate.close();
  }

  await signIn(page, { email: creator });
  await page.goto(`/app/interviews/${id('Daniel Novak')}/live`);
  const badges = liveBadges(page);
  await expect(badges.getByText('Transcription agreed')).toBeVisible();
  await expect(badges.getByText('Tasks agreed')).toBeVisible();
  await expect(badges.getByText('Extra time requested')).toBeVisible();
  // The wording the candidate answered.
  await page.getByText('What the candidate was asked').click();
  await expect(page.getByText('May we use a transcript of this interview?')).toBeVisible();
  // The calendar's panel shows the same, for the next interview.
  await page.goto('/app/interviews');
  await expect(
    page.getByRole('region', { name: 'Selected', exact: true }).getByText('Transcription agreed'),
  ).toBeVisible();
});

for (const [i, theme] of themes.entries())
  test(`Scenario: No, notes only still joins the call, and shows as notes only (${theme})`, async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await context.setExtraHTTPHeaders(ownAddress());
    const name: Name = i === 0 ? 'Huda Al Mansoori' : 'Sara Al Qahtani';
    await page.goto(await book(name, at(2 + i, 10)));
    await expect(page.getByRole('heading', { name: 'Your answers about the call' })).toBeVisible();
    await expectAccessible(page);
    await hydrated(page.getByRole('radio', { name: 'No, notes only' }));
    await page.getByRole('checkbox', { name: 'I have read the guidelines' }).check();
    await page.getByRole('button', { name: 'Save my answers' }).click();
    await expect(page.getByText('Your answers are saved. You can change them until the call starts.')).toBeVisible();
    // Joining never depends on the answer.
    const join = page.getByRole('link', { name: 'Join the call in Teams' });
    await expect(join).toBeVisible();
    await expect(join).toHaveAttribute('href', TEAMS);
    await expectAccessible(page);
    expect(await answers(name)).toEqual([
      { transcription: false, challenges: false, extra_time: false, wording_version: 'interview-consent@1' },
    ]);

    const recruiter = await browser.newContext({ ...(baseURL && { baseURL }) });
    try {
      const mine = await recruiter.newPage();
      await signIn(mine, { email: creator });
      await mine.goto(`/app/interviews/${id(name)}/live`);
      await expect(liveBadges(mine).getByText('Notes only · no transcription')).toBeVisible();
      await expect(liveBadges(mine).getByText('No tasks')).toBeVisible();
      await expect(liveBadges(mine).getByText('Extra time requested')).toHaveCount(0);
      await expectAccessible(mine);
    } finally {
      await recruiter.close();
    }
  });

test('Scenario: Withdrawing during the call is honoured from that moment', async ({ page, browser, baseURL }) => {
  const name: Name = 'Arjun Menon';
  const path = await book(name, at(5, 10));
  await rows(sql`insert into interviews.candidate_consents
    (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
    values (gen_random_uuid(), ${workspaceId}, ${id(name)}, true, false, false, 'interview-consent@1', now() - interval '1 hour')`);
  // The call started twenty minutes ago; the link, closing two hours after the booked time, is still open.
  await rows(sql`update interviews.interview set scheduled_at = now() - interval '20 minutes' where id = ${id(name)}`);
  const candidate = await browser.newContext({ ...(baseURL && { baseURL }), extraHTTPHeaders: ownAddress() });
  try {
    const theirs = await candidate.newPage();
    await theirs.goto(path);
    await expect(
      theirs.getByText('The call has started. You agreed to a transcript. You can stop it at any time.'),
    ).toBeVisible();
    // Only "Stop transcription" is left: no radios, no save.
    await expect(theirs.getByRole('radio')).toHaveCount(0);
    await expect(theirs.getByRole('button', { name: 'Save my answers' })).toHaveCount(0);
    await expectAccessible(theirs);
    const stop = theirs.getByRole('button', { name: 'Stop transcription' });
    await hydrated(stop);
    await stop.focus();
    await theirs.keyboard.press('Enter');
    await expect(theirs.getByText(/Transcription stopped\./)).toBeVisible();
    await expect(stop).toHaveCount(0);
    // The button is gone: the focus moves to the result line, not to the top of the page.
    await expect(theirs.locator('output')).toBeFocused();
  } finally {
    await candidate.close();
  }
  expect((await answers(name)).map((a) => a.transcription)).toEqual([true, false]);
  await signIn(page, { email: creator });
  await page.goto(`/app/interviews/${id(name)}/live`);
  await expect(liveBadges(page).getByText(/Notes only · no transcription from \d\d:\d\d/)).toBeVisible();
});

test('Scenario: On a phone the answers hold together, with touch-sized actions', async ({ browser, baseURL }) => {
  const path = await book('Priya Nair', at(4, 15));
  const phone = await browser.newContext({
    ...(baseURL && { baseURL }),
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    extraHTTPHeaders: ownAddress(),
  });
  try {
    const theirs = await phone.newPage();
    await theirs.goto(path);
    const save = theirs.getByRole('button', { name: 'Save my answers' });
    await hydrated(save);
    await expectAccessible(theirs);
    for (const target of [
      theirs.locator('label').filter({ has: theirs.getByRole('radio', { name: 'Yes, transcribe' }) }),
      theirs.locator('label').filter({ has: theirs.getByRole('checkbox', { name: /extra time/ }) }),
      save,
    ])
      expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await theirs.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // After the start the one action left is "Stop transcription": also 44 px.
    await rows(sql`insert into interviews.candidate_consents
      (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
      values (gen_random_uuid(), ${workspaceId}, ${id('Priya Nair')}, true, false, false, 'interview-consent@1', now() - interval '1 hour')`);
    await rows(
      sql`update interviews.interview set scheduled_at = now() - interval '20 minutes' where id = ${id('Priya Nair')}`,
    );
    await theirs.reload();
    const stop = theirs.getByRole('button', { name: 'Stop transcription' });
    await hydrated(stop);
    expect((await stop.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  } finally {
    await phone.close();
  }
});

test('Scenario: A closed or unknown link records nothing and shows the same closed page', async ({ page, context }) => {
  await context.setExtraHTTPHeaders(ownAddress());
  const before = (await answers('Priya Nair')).length;
  await page.goto(`/i/${'b'.repeat(43)}`);
  await expect(page.getByText('This interview link is no longer open.', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your answers about the call' })).toHaveCount(0);
  expect((await answers('Priya Nair')).length).toBe(before);
});
