import { createDecipheriv, hkdfSync } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-312, a step of J3: the candidate chooses one of the offered interview times on a page that needs no account. A
// workspace of its own: a Senior AI Engineer job and Round 1 interviews with no time yet. Synthetic cast (personas.md).

const NAMES = [
  'Huda Al Mansoori',
  'Daniel Novak',
  'Sara Al Qahtani',
  'Arjun Menon',
  'Priya Nair',
  'Omar Al Suwaidi',
] as const;
type Name = (typeof NAMES)[number];

let creator: string;
let creatorUserId: string;
let workspaceId: string;
const interviewIds = new Map<string, string>();

/** Next week's day at `hour` in Dubai (UTC+4, no daylight saving). */
const at = (day: number, hour: number) => {
  const date = new Date(Date.now() + (6 + day) * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${date}T${String(hour - 4).padStart(2, '0')}:00:00.000Z`);
};
/** "Wednesday 9 December, 10:00", as the page writes it. */
const label = (time: Date) =>
  `${time.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Asia/Dubai' })} ${time.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Dubai',
  })}, ${time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}`;

type Ctx = Parameters<Parameters<ReturnType<typeof createWorkspaces>['withWorkspace']>[2]>[0];
const unwired = async (): Promise<never> => {
  throw new Error('not wired in this spec');
};
/** Runs `work` as the recruiter. */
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
        auditTimesOffered: async () => {},
      },
    );
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) => work(ctx, interviews));
  } finally {
    await pool.$client.end();
  }
}

/** Rows of the spec's workspace, as the app role (row-level security applies). */
const rows = <R extends Record<string, unknown>>(query: SQL) =>
  asRecruiter(async ({ tx }) => [...(await tx.execute<R>(query))]);
const offers = async (name: Name) =>
  (await rows(sql`select 1 from interviews.time_offers where interview_id = ${interviewIds.get(name) ?? ''}`)).length;
const emails = (template: string) =>
  rows<{
    sealed: string;
    status: string;
    held: boolean;
  }>(sql`select m.sealed, m.status, o.next_attempt_at > now() as held
    from notifications.message m join notifications.outbox o on o.payload->>'messageId' = m.id::text
    where m.template = ${template}`);

/** An email's plain text, opened with the e2e server's key as modules/notifications/src/infrastructure/seal.ts seals it. */
function textOf(sealed: string): string {
  const [, iv = '', tag = '', body = ''] = sealed.split('.');
  const key = Buffer.from(
    hkdfSync('sha256', Buffer.from('e2e-only-not-a-secret-e2e-only!!'), '', 'aivera notifications seal v1', 32),
  );
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const json = Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
  return (JSON.parse(json) as { text: string }).text;
}

/** Offers `name` the times and returns the link's path. */
const offer = (name: Name, times: Date[]) =>
  asRecruiter(async (ctx, interviews) => {
    const result = await interviews.offerTimes(ctx, {
      offerId: crypto.randomUUID(),
      interviewId: interviewIds.get(name) ?? '',
      interviewerUserId: creatorUserId,
      times,
      channel: 'link',
    });
    if (result.status !== 'offered') throw new Error('The times were not offered.');
    return `/pick/${result.token}`;
  });

const book = (name: Name, scheduledAt: Date) =>
  asRecruiter((ctx, interviews) =>
    interviews.scheduleInterview(ctx, {
      interviewId: interviewIds.get(name) ?? '',
      scheduledAt,
      interviewerUserId: creatorUserId,
    }),
  );

const booking = async (name: Name) =>
  (
    await rows(sql`select status,
      to_char(scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') as at,
      (select count(*)::int from audit.entry e where e.subject_id = i.id and e.action = 'interview.time_picked'
        and e.actor_type = 'candidate') as picks
      from interviews.interview i where id = ${interviewIds.get(name) ?? ''}`)
  )[0];
const unbooked = { status: 'to_schedule', at: null, picks: 0 };

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+pick-time-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Pick time ${stamp}`));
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

for (const [i, theme] of themes.entries())
  test(`Scenario: Offer and pick: by keyboard, axe clean, with no account (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    const name: Name = i === 0 ? 'Huda Al Mansoori' : 'Daniel Novak';
    const times = [at(i * 2, 9), at(i * 2, 11), at(i * 2, 14)] as const;
    const path = await offer(name, [...times]);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: 'Choose a time for your interview' })).toBeVisible();
    await expect(page.getByText('Round 1 for Senior AI Engineer.')).toBeVisible();
    // Nobody is named, and the address goes nowhere else.
    await expect(page.locator('body')).not.toContainText(name.split(' ')[0] ?? name);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    await expectAccessible(page);
    // Opened, and nothing booked.
    expect(await booking(name)).toEqual(unbooked);
    await hydrated(page.getByRole('radio').first());
    await page.getByRole('radio', { name: label(times[0]) }).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('radio', { name: label(times[1]) })).toBeChecked();
    expect(await booking(name)).toEqual(unbooked);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Book this time' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Booked: ${label(times[1])} Gulf time.`)).toBeVisible();
    await expectAccessible(page);
    expect(await booking(name)).toEqual({ status: 'scheduled', at: times[1].toISOString(), picks: 1 });
    // The link is used: it opens nothing, and names no job.
    await page.reload();
    await expect(page.getByText(/^This link is not open\./)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Senior AI Engineer');
    await expectAccessible(page);
  });

test('Scenario: A time that is gone, on a phone: it cannot be chosen, and the press finds one that just went', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const [first, second, third] = [at(4, 9), at(4, 11), at(4, 14)];
  const sara = await offer('Sara Al Qahtani', [first, second, third]);
  await page.goto(sara);
  await hydrated(page.getByRole('radio').first());
  await page.getByRole('radio', { name: label(second) }).check();
  // Someone else gets it while she decides.
  expect(await book('Arjun Menon', second)).toEqual({ status: 'scheduled' });
  await page.getByRole('button', { name: 'Book this time' }).click();
  await expect(page.getByText('That time has just gone. Choose another one.')).toBeVisible();
  await expect(page.getByRole('radio', { name: `${label(second)} Gulf time No longer available` })).toBeDisabled();
  await expect(page.locator('body')).not.toContainText('Arjun');
  await expectAccessible(page);
  expect(await booking('Sara Al Qahtani')).toEqual(unbooked);
});

test('Scenario: Offer and pick, from the recruiter to the candidate and back: nothing is sent before the confirm', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, { email: creator });
  await page.goto('/app/interviews');
  await hydrated(page.getByRole('radio', { name: 'List' }));
  const queue = page.getByRole('region', { name: 'Waiting on you', exact: true });
  const person = queue.getByRole('listitem').filter({ hasText: 'Priya Nair' });
  await person.getByRole('button', { name: 'Find a time for Priya Nair' }).click();
  const open = person.getByRole('button', { name: 'Let Priya pick a time instead' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Let Priya pick a time' });
  // The three suggested times, ready to change.
  for (const field of await dialog.getByLabel('Date').all()) await expect(field).not.toHaveValue('');
  await expectAccessibleInBothThemes(page);
  await dialog.getByRole('button', { name: 'Preview' }).click();
  const preview = dialog.getByRole('region', { name: 'Preview: times for Priya Nair' });
  await expect(preview).toContainText('Not sent yet');
  await expectAccessibleInBothThemes(page);
  expect([await offers('Priya Nair'), (await emails('interview-times')).length]).toEqual([0, 0]);
  await preview.getByRole('button', { name: 'Send times' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText(/^Sent\. Priya Nair can now choose a time\./)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  // She stays in To schedule, marked with an icon and words.
  await expect(person.getByText('Waiting for a choice')).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // The candidate, with no session, from the one email's link.
  const [email, ...more] = await emails('interview-times');
  expect(more).toEqual([]);
  const link = /\/pick\/[A-Za-z0-9_-]{43}/.exec(textOf(email?.sealed ?? ''))?.[0] ?? '';
  const candidate = await browser.newContext({ ...(baseURL && { baseURL }) });
  try {
    const theirs = await candidate.newPage();
    await theirs.goto(link);
    await hydrated(theirs.getByRole('radio').first());
    await theirs.getByRole('radio').nth(1).check();
    await theirs.getByRole('button', { name: 'Book this time' }).click();
    await expect(theirs.getByText(/^Booked: /)).toBeVisible();
  } finally {
    await candidate.close();
  }
  expect(await booking('Priya Nair')).toMatchObject({ status: 'scheduled', picks: 1 });
  // The interviewer's calendar file and the recruiter's news; nothing more to the candidate.
  expect((await emails('interview-time-picked')).map((each) => /Priya/.test(textOf(each.sealed)))).toContain(false);
  expect(await emails('interview-invitation')).toEqual([]);
  await page.reload();
  await expect(queue.getByRole('listitem').filter({ hasText: 'Priya Nair' })).toHaveCount(0);
  await page.goto('/app');
  await expect(page.getByText('Priya Nair chose an interview time')).toBeVisible();
  await expect(page.getByText('Huda Al Mansoori chose an interview time')).toBeVisible();
  await expectAccessible(page);
});

const gulfDay = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

test('Scenario: Remind me about a scorecard: by keyboard, whatever the hour', async ({ page }) => {
  const omar = interviewIds.get('Omar Al Suwaidi') ?? '';
  // Held yesterday at 10:00, so it is due by the browser's clock and by the server's.
  await rows(sql`update interviews.interview set status = 'scheduled', scheduled_at = ${`${gulfDay(1)}T10:00:00+04:00`}
    where id = ${omar}`);
  await signIn(page, { email: creator });
  const selected = page.getByRole('region', { name: 'Selected', exact: true });
  const remind = selected.getByRole('button', { name: 'Remind me at 17:00' });
  const set = selected.getByText('Reminder set for 17:00');
  const late = selected.getByText('It is past 17:00, so no reminder is sent today.');
  const open = async () => {
    await page.goto('/app/interviews');
    await hydrated(page.getByRole('radio', { name: 'List' }));
    // AIV-P1-514: the due count is no button now; choose the interview itself (its calendar entry or its list row).
    await page
      .getByRole('button', { name: /Omar Al Suwaidi/ })
      .first()
      .click();
  };
  // While it ran: its scorecard can be opened, and no reminder is offered yet.
  await page.clock.setFixedTime(new Date(`${gulfDay(1)}T10:20:00+04:00`));
  await page.goto('/app/interviews');
  await hydrated(page.getByRole('radio', { name: 'List' }));
  await page.getByRole('button', { name: /Omar Al Suwaidi, Round 1/ }).click();
  await expect(selected.getByRole('link', { name: 'Fill in scorecard' })).toBeVisible();
  await expect(remind).toHaveCount(0);
  // The button follows the browser's clock, which stands before 17:00. The server keeps its own: what it answers decides
  // which of the two outcomes is checked. Its answer at a fixed hour: scorecardReminder.test.ts.
  await page.clock.setFixedTime(new Date(`${gulfDay(0)}T16:30:00+04:00`));
  await open();
  await expect(remind).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await remind.focus();
  await page.keyboard.press('Enter');
  await expect(set.or(late)).toBeVisible();
  if (await set.isVisible()) {
    await expect(set).toBeFocused();
    expect(await emails('scorecard-reminder')).toMatchObject([{ status: 'queued' }]);
  } else {
    await expect(remind).toBeFocused();
    expect(await emails('scorecard-reminder')).toEqual([]);
    // As if it had been asked for in time.
    await rows(sql`insert into notifications.message (id, workspace_id, template, recipient_hash, sealed, status, caused_by,
      created_at) values (gen_random_uuid(), ${workspaceId}, 'scorecard-reminder', 'e2e', 'e2e', 'queued', ${omar}, now())`);
  }
  await open();
  await expect(set).toBeVisible();
  await expect(remind).toHaveCount(0);
  // Sent: its one reminder is used.
  await rows(sql`update notifications.message set status = 'sent' where template = 'scorecard-reminder'`);
  await open();
  await expect(selected.getByRole('link', { name: 'Fill in scorecard' })).toBeVisible();
  await expect(set).toHaveCount(0);
  await expect(remind).toHaveCount(0);
});
