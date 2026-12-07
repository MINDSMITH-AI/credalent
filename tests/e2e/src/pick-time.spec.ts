import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-312, a step of J3: the candidate chooses one of the offered interview times on a page that needs no account. A
// workspace of its own: a Senior AI Engineer job and Round 1 interviews with no time yet. Synthetic cast (personas.md).

const NAMES = ['Huda Al Mansoori', 'Daniel Novak', 'Sara Al Qahtani', 'Arjun Menon'] as const;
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
/** Runs `work` as the recruiter, with the modules it needs. */
async function asRecruiter<T>(
  work: (
    ctx: Ctx,
    modules: {
      jobs: ReturnType<typeof createJobs>;
      intake: ReturnType<typeof createIntake>;
      interviews: ReturnType<typeof createInterviews>;
    },
  ) => Promise<T>,
): Promise<T> {
  const pool = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(pool);
    const workspaces = createWorkspaces(pool, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const interviews = createInterviews(
      workspaces,
      jobs,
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
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) =>
      work(ctx, { jobs, intake, interviews }),
    );
  } finally {
    await pool.$client.end();
  }
}

/** Offers `name` the times and returns the link's path. */
const offer = (name: Name, times: Date[]) =>
  asRecruiter(async (ctx, { interviews }) => {
    const result = await interviews.offerTimes(ctx, {
      interviewId: interviewIds.get(name) ?? '',
      interviewerUserId: creatorUserId,
      times,
      channel: 'link',
    });
    if (result.status !== 'offered') throw new Error('The times were not offered.');
    return `/pick/${result.token}`;
  });

const book = (name: Name, scheduledAt: Date) =>
  asRecruiter((ctx, { interviews }) =>
    interviews.scheduleInterview(ctx, {
      interviewId: interviewIds.get(name) ?? '',
      scheduledAt,
      interviewerUserId: creatorUserId,
    }),
  );

const booking = async (name: Name) => {
  const pool = createDb(databaseUrl, { max: 1 });
  try {
    const [row] = await withWorkspace(pool, workspaceId, (tx) =>
      tx.execute<{ status: string; at: string | null; picks: number }>(sql`select status,
        to_char(scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') as at,
        (select count(*)::int from audit.entry e where e.subject_id = i.id and e.action = 'interview.time_picked'
          and e.actor_type = 'candidate') as picks
        from interviews.interview i where id = ${interviewIds.get(name) ?? ''}`),
    );
    return row;
  } finally {
    await pool.$client.end();
  }
};
const unbooked = { status: 'to_schedule', at: null, picks: 0 };

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+pick-time-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Pick time ${stamp}`));
  await asRecruiter(async (ctx, { jobs, intake, interviews }) => {
    const job = await jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Senior AI Engineer, synthetic e2e job for choosing an interview time.',
      synthetic: true,
    });
    const saved = await jobs.saveRubric(ctx, job.id, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'Retrieval and evaluation',
          evidenceExpected: 'Evidence of retrieval and evaluation',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    for (const [i, displayName] of NAMES.entries())
      await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName,
          identifiers: [
            { type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}+${stamp}@example.com` },
            { type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') },
          ],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
    for (const application of await intake.listApplicationsForJob(ctx, job.id)) {
      const { interviewId } = await interviews.createInterview(ctx, {
        applicationId: application.applicationId,
        round: 1,
        interviewerUserId: creatorUserId,
        competencyIds: [],
      });
      interviewIds.set(application.displayName ?? '', interviewId);
    }
  });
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
  await expect(page.getByRole('radio', { name: `${label(second)} No longer available` })).toBeDisabled();
  await expect(page.locator('body')).not.toContainText('Arjun');
  await expectAccessible(page);
  expect(await booking('Sara Al Qahtani')).toEqual(unbooked);
});

test('the recruiter is told on My desk', async ({ page }) => {
  await signIn(page, { email: creator });
  await page.goto('/app');
  await expect(page.getByText('Huda Al Mansoori chose an interview time')).toBeVisible();
  await expectAccessible(page);
});
