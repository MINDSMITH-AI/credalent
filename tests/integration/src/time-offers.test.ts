import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { handleIn } from '@credalent/db/consumer';
import { createDb, withWorkspace, type Db, type Envelope, type Tx } from '@credalent/db';
import { applicationStages, createIntake, findApplication } from '@credalent/intake/composition';
import { InterviewError, type InterviewsContract, type TimePicks } from '@credalent/interviews';
import { createInterviews, createTimePicks, createTimesNotDeliveredHandler } from '@credalent/interviews/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { credalentSender, EmailNotDeliveredV1 } from '@credalent/notifications';
import { createNotifications } from '@credalent/notifications/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import {
  canSeeJobAsSystem,
  createWorkspaces,
  workspaceActiveAsSystem,
  timeZoneAsSystem,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { holdInterviewer, untilLockWait, whileHeld } from './lockWait.ts';

// AIV-P1-312 against real PostgreSQL, connected as the non-owner aivera_app role: a recruiter offers times, and the
// candidate books one by a signed link. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000a1e5a'; // recruiter and admin, creator of both workspaces
const LINA = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer granted Senior AI Engineer
const OMAR = '0190d4a2-0000-7000-8000-00000000a0a0'; // interviewer with no grant
const FAISAL = '0190d4a2-0000-7000-8000-0000000fa15a'; // hiring owner granted Senior AI Engineer
const NOW = new Date('2026-12-07T05:00:00.000Z'); // Mon 7 Dec, 09:00 in Dubai
const HOUR = 3_600_000;
const TUE = new Date('2026-12-08T10:00:00.000Z'); // 14:00 in Dubai
const WED = new Date('2026-12-09T06:00:00.000Z'); // 10:00 in Dubai
const THU = new Date('2026-12-10T05:00:00.000Z'); // 09:00 in Dubai

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let interviews: InterviewsContract;
let picks: TimePicks;
let w1: string;
let w2: string;
let jobId: string;
let competencyId: string;
let at = NOW;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const unwired = async (): Promise<never> => {
  throw new Error('not wired in this test');
};
const clock = () => at;

const picksOn = (db: Db) =>
  createTimePicks({
    db,
    readJob: readJobAsSystem,
    findApplication,
    canInterview: canSeeJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    timeZone: timeZoneAsSystem,
    audit: createAudit(db),
    now: clock,
  });

const newIntake = () =>
  createIntake(workspaces, createCandidates(workspaces, clock), jobs, displayNamesInWorkspace, createAudit(app), clock);

/** A new application of `name` with a Round 1 that has no time, Lina its interviewer. */
const newInterview = async (name: string) => {
  const { applicationId } = await as(AYESHA, w1, (ctx) =>
    newIntake().receiveApplication(ctx, {
      jobId,
      person: {
        displayName: name,
        identifiers: [{ type: 'email', value: `${crypto.randomUUID()}@example.com` }],
        synthetic: true,
      },
      source: 'careers_page',
    }),
  );
  return (
    await as(AYESHA, w1, (ctx) =>
      interviews.createInterview(ctx, {
        applicationId,
        round: 1,
        interviewerUserId: LINA,
        competencyIds: [competencyId],
      }),
    )
  ).interviewId;
};

const offer = async (interviewId: string, times = [TUE, WED, THU], interviewerUserId = LINA) => {
  const result = await as(AYESHA, w1, (ctx) =>
    interviews.offerTimes(ctx, {
      offerId: crypto.randomUUID(),
      interviewId,
      interviewerUserId,
      times,
      channel: 'link',
    }),
  );
  if (result.status !== 'offered') throw new Error(`not offered: ${result.status}`);
  return result.token;
};

/** The offers as the recruiter's list has them. */
const listed = () => as(AYESHA, w1, (ctx) => interviews.listTimeOffers(ctx));
/** The recruiter moves a booked interview, on `by`'s connection. */
const move = (interviewId: string, from: Date, to: Date, by = workspaces) =>
  by.withWorkspace({ userId: AYESHA }, w1, (ctx) =>
    interviews.rescheduleInterview(ctx, { interviewId, from, scheduledAt: to }),
  );
/** One confirm of a preview; `sent` collects what each one replaced. */
const confirm = (interviewId: string, offerId: string, channel: 'email' | 'link', sent: (string | null)[] = []) =>
  as(AYESHA, w1, (ctx) =>
    interviews.offerTimes(
      ctx,
      { offerId, interviewId, interviewerUserId: LINA, times: [WED], channel },
      async ({ replacedId }) => void sent.push(replacedId),
    ),
  );

const stored = async (interviewId: string) =>
  (
    await admin.execute<{ at: string | null; status: string; interviewer: string }>(
      sql`select to_char(scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') as at, status,
        interviewer_user_id as interviewer from interviews.interview where id = ${interviewId}`,
    )
  )[0];
const unbooked = { at: null, status: 'to_schedule', interviewer: LINA };

/** Everything a page view or a refused pick could have written. */
const writes = async () =>
  (
    await admin.execute(sql`select (select count(*) from audit.entry) as audit,
      (select count(*) from interviews.outbox) as events, (select count(*) from notifications.message) as emails,
      (select coalesce(string_agg(o::text, '|' order by o.interview_id), '') from interviews.time_offers o) as offers,
      (select string_agg(i::text, '|' order by i.id) from interviews.interview i) as interviews`)
  )[0];

const lastEntry = async () =>
  (
    await admin.execute(
      sql`select action, actor_type, actor_id, subject_id, before, after, note from audit.entry
        where workspace_id = ${w1} order by seq desc limit 1`,
    )
  )[0];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, clock);
  interviews = createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, clock, {
    latestAssessment: unwired,
    previewScoreChange: unwired,
    applyScoreChange: unwired,
    recordSummaryEvidence: unwired,
    auditPanel: async () => {},
    auditRescheduled: async () => {},
    applicationStages,
    auditTimesOffered: (ctx, { interviewId, times, channel, expiresAt }) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'interview.times_offered',
          subject: { type: 'interview', id: interviewId },
          after: { times: times.map((t) => t.toISOString()).join(', '), channel, expiresAt: expiresAt.toISOString() },
        },
      ),
    auditTimesWithdrawn: (ctx, { interviewId, times }) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'interview.times_withdrawn',
          subject: { type: 'interview', id: interviewId },
          before: { times: times.map((t) => t.toISOString()).join(', ') },
        },
      ),
  });
  picks = picksOn(app);
  const newWorkspace = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  w1 = await newWorkspace('Demo Hiring Co');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${LINA}, 'interviewer', 'active'), (${w1}, ${OMAR}, 'interviewer', 'active'),
      (${w1}, ${FAISAL}, 'hiring_owner', 'active')`),
  );
  jobId = await as(
    AYESHA,
    w1,
    async (ctx) =>
      (
        await jobs.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Senior AI Engineer, synthetic.',
          synthetic: true,
        })
      ).id,
  );
  await as(AYESHA, w1, async (ctx) => {
    const saved = await jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'Retrieval and evaluation',
          evidenceExpected: 'A repository',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    await workspaces.grantJobAccess(ctx, { userId: LINA, jobId });
    await workspaces.grantJobAccess(ctx, { userId: FAISAL, jobId });
  });
  const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, jobId));
  competencyId = rubric?.competencies[0]?.id ?? '';
});

beforeEach(async () => {
  at = NOW;
  // Nobody's earlier bookings or offers in the way.
  await admin.execute(sql`update interviews.interview set status = 'cancelled' where status <> 'cancelled'`);
  await admin.execute(sql`delete from interviews.time_offers`);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const withdraw = (interviewId: string, by = AYESHA, workspace = w1) =>
  as(by, workspace, (ctx) => interviews.withdrawTimes(ctx, interviewId));

describe('Scenario: An offer is withdrawn (AIV-P1-784)', () => {
  // SAFETY: mutation check: skipped the offer's delete in withdrawTimes -> this test failed (the link still opened)
  it('the candidate’s link opens and books nothing from then on, it is audited last, and new times can be offered', async () => {
    const sara = await newInterview('Sara Al Qahtani');
    const token = await offer(sara);
    expect(await picks.openPick(token)).not.toBeNull();
    await withdraw(sara);
    expect(await lastEntry()).toMatchObject({
      action: 'interview.times_withdrawn',
      actor_id: AYESHA,
      subject_id: sara,
      before: { times: [TUE, WED, THU].map((t) => t.toISOString()).join(', ') },
    });
    expect(await picks.openPick(token)).toBeNull();
    expect(await picks.pickTime(token, WED)).toBeNull();
    expect(await stored(sara)).toEqual(unbooked);
    expect(await listed()).toEqual([]);
    // Pressed twice, or by two recruiters: withdrawn once.
    const before = await writes();
    await withdraw(sara);
    expect(await writes()).toEqual(before);
    expect(await picks.openPick(await offer(sara))).not.toBeNull();
  });

  // SAFETY: mutation check: removed the status check from withdrawTimes -> this test failed (withdrawn under a booking)
  it('a time chosen first stands: refused, nothing written', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    expect(await picks.pickTime(token, WED)).toMatchObject({ status: 'booked' });
    const before = await writes();
    await expect(withdraw(huda)).rejects.toMatchObject({ code: 'not_schedulable' });
    expect(await writes()).toEqual(before);
  });

  // SAFETY: mutation check: withdrawTimes without the round's lock -> this test failed (the times were audited as
  // withdrawn under the booking)
  it('a pick under way when it is withdrawn wins: the withdrawal waits, then finds the booking', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    const other = createDb(urlFor('aivera_app'), { max: 2 });
    try {
      let late: Promise<unknown> | undefined;
      const picked = await picksOn(other).pickTime(token, WED, async () => {
        late = withdraw(huda).catch((error: unknown) => error);
        await untilLockWait(admin);
      });
      expect(picked).toEqual({ status: 'booked', at: WED });
      expect(await late).toMatchObject({ code: 'not_schedulable' });
      expect(await stored(huda)).toMatchObject({ status: 'scheduled' });
      expect(await lastEntry()).toMatchObject({ action: 'interview.time_picked' });
    } finally {
      await other.$client.end();
    }
  });

  it('only who schedules on the job withdraws it: an interviewer is refused, another workspace finds nothing', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    await expect(withdraw(huda, LINA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(withdraw(huda, AYESHA, w2)).rejects.toMatchObject({ code: 'interview_not_found' });
    expect(await picks.openPick(token)).not.toBeNull();
  });
});

describe('Scenario: Offer and pick', () => {
  it('three times offered: one link, only its hash stored, 7 days or the last time, audited last', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const before = await stored(huda);
    let audited = true;
    const result = await as(AYESHA, w1, (ctx) =>
      interviews.offerTimes(
        ctx,
        {
          offerId: crypto.randomUUID(),
          interviewId: huda,
          interviewerUserId: LINA,
          times: [THU, TUE, WED],
          channel: 'email',
        },
        // The caller's email goes in before the audit entry, the last write (AGENTS.md 3.6).
        async () => {
          const [row] = await ctx.tx.execute(
            sql`select 1 from audit.entry where subject_id = ${huda} and action = 'interview.times_offered'`,
          );
          audited = row !== undefined;
        },
      ),
    );
    expect(audited).toBe(false);
    expect(result).toMatchObject({ status: 'offered', times: [TUE, WED, THU], expiresAt: THU });
    const token = result.status === 'offered' ? result.token : '';
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = await admin.execute<Record<string, unknown>>(sql`select * from interviews.time_offers`);
    expect(row?.['token_hash']).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(token);
    // Nothing is booked by offering.
    expect(await stored(huda)).toEqual(before);
    expect(await lastEntry()).toEqual({
      action: 'interview.times_offered',
      actor_type: 'user',
      actor_id: AYESHA,
      subject_id: huda,
      before: null,
      after: {
        times: [TUE, WED, THU].map((t) => t.toISOString()).join(', '),
        channel: 'email',
        expiresAt: THU.toISOString(),
      },
      note: null,
    });
    // Times further than a week away: the link still closes after 7 days.
    const far = await as(AYESHA, w1, (ctx) =>
      interviews.offerTimes(ctx, {
        offerId: crypto.randomUUID(),
        interviewId: huda,
        interviewerUserId: LINA,
        times: [new Date(NOW.getTime() + 30 * 24 * HOUR)],
        channel: 'link',
      }),
    );
    expect(far).toMatchObject({ expiresAt: new Date(NOW.getTime() + 7 * 24 * HOUR) });
  });

  it('Huda picks the second: booked with the offered interviewer, the guide event written, and the audit says she chose it', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda, [TUE, WED, THU], AYESHA);
    const told: unknown[] = [];
    const outcome = await picks.pickTime(token, WED, async ({ tx }, picked) => {
      told.push(picked.interview.id, picked.at, picked.offeredBy, picked.jobTitle);
      const [row] = await tx.execute(
        sql`select 1 from audit.entry where subject_id = ${huda} and action = 'interview.time_picked'`,
      );
      expect(row).toBeUndefined();
    });
    expect(outcome).toEqual({ status: 'booked', at: WED });
    expect(told).toEqual([huda, WED, AYESHA, 'Senior AI Engineer']);
    expect(await stored(huda)).toEqual({ at: WED.toISOString(), status: 'scheduled', interviewer: AYESHA });
    const [candidate] = await admin.execute<{ id: string }>(
      sql`select candidate_id as id from interviews.interview where id = ${huda}`,
    );
    // Opaque ids and the time only: no name, address or token.
    expect(await lastEntry()).toEqual({
      action: 'interview.time_picked',
      actor_type: 'candidate',
      actor_id: candidate?.id,
      subject_id: huda,
      before: null,
      after: { scheduledAt: WED.toISOString(), via: 'signed link' },
      note: null,
    });
    const events = await admin.execute(sql`select type from interviews.outbox where payload->>'interviewId' = ${huda}`);
    expect([...events]).toEqual([{ type: 'InterviewScheduled.v1' }]);
    expect(await listed()).toMatchObject([{ interviewId: huda, offeredBy: AYESHA, state: 'picked', at: WED }]);
  });
});

// SAFETY: mutation check: dropped `timesMoved === 0`, then `scheduledAt > now()`, from listTimeOffers -> this test failed
it('the pick is news until the interview is moved or held', async () => {
  const huda = await newInterview('Huda Al Mansoori');
  await picks.pickTime(await offer(huda), WED);
  expect(await listed()).toMatchObject([{ state: 'picked' }]);
  at = WED;
  expect(await listed()).toEqual([]);
  at = NOW;
  await move(huda, WED, THU);
  expect(await listed()).toEqual([]);
});

describe('Scenario: Confirming twice is one offer', () => {
  // SAFETY: mutation check: dropped the `repeated` answer from offerTimes -> this test failed (the first link died)
  it('by email: the second sends nothing, and the link that was emailed stays good', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const offerId = crypto.randomUUID();
    const sent: (string | null)[] = [];
    const first = await confirm(huda, offerId, 'email', sent);
    const before = await writes();
    expect(await confirm(huda, offerId, 'email', sent)).toEqual({ status: 'repeated' });
    expect(await writes()).toEqual(before);
    expect(sent).toEqual([null]);
    const token = first.status === 'offered' ? first.token : '';
    expect(await picks.pickTime(token, WED)).toEqual({ status: 'booked', at: WED });
    // Even once the candidate has chosen: it was sent.
    expect(await confirm(huda, offerId, 'email')).toEqual({ status: 'repeated' });
  });

  it('by a link to copy: the first was never seen, so a new one is made; another offer names the one it replaces', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const offerId = crypto.randomUUID();
    const first = await confirm(huda, offerId, 'link');
    const second = await confirm(huda, offerId, 'link');
    if (first.status !== 'offered' || second.status !== 'offered') throw new Error('not offered');
    expect(await picks.openPick(first.token)).toBeNull();
    expect(await picks.openPick(second.token)).not.toBeNull();
    const sent: (string | null)[] = [];
    await confirm(huda, crypto.randomUUID(), 'email', sent);
    expect(sent).toEqual([offerId]);
  });
});

it("the email with the times was not delivered: its offer says so; another offer's, or another template, changes nothing", async () => {
  const huda = await newInterview('Huda Al Mansoori');
  const token = await offer(huda);
  const [row] = await admin.execute<{ id: string }>(sql`select id from interviews.time_offers`);
  const handler = createTimesNotDeliveredHandler({ event: EmailNotDeliveredV1, now: clock });
  const bounce = (template: 'interview-times' | 'interview-invitation', causedBy: string, workspaceId = w1) =>
    withWorkspace(app, workspaceId, (tx) =>
      handleIn(handler, tx, { messageId: crypto.randomUUID(), causedBy, template, status: 'bounced' }, {
        workspaceId,
      } as Envelope),
    );
  await bounce('interview-times', crypto.randomUUID());
  await bounce('interview-invitation', row?.id ?? '');
  await bounce('interview-times', row?.id ?? '', w2);
  expect(await listed()).toMatchObject([{ state: 'waiting' }]);
  await bounce('interview-times', row?.id ?? '');
  expect(await listed()).toMatchObject([{ state: 'undelivered' }]);
  // The link itself still works, if it reached her another way.
  expect(await picks.openPick(token)).not.toBeNull();
});

/** An admin of w1 sets its zone (AIV-P1-449). */
const zone = (timeZone: 'Europe/London' | 'Asia/Dubai') =>
  as(AYESHA, w1, (ctx) => workspaces.setTimeZone(ctx, { timeZone, reason: 'The team moved' }));

describe('Scenario: Opening the link changes nothing', () => {
  it('shows the job, the round and the times, names nobody, and writes nothing however often it is opened', async () => {
    const token = await offer(await newInterview('Huda Al Mansoori'));
    const before = await writes();
    const page = await picks.openPick(token);
    await picks.openPick(token);
    expect(page).toEqual({
      jobTitle: 'Senior AI Engineer',
      round: 1,
      roundName: null,
      timeZone: 'Asia/Dubai',
      times: [TUE, WED, THU].map((t) => ({ at: t, gone: false })),
    });
    expect(await writes()).toEqual(before);
  });

  // AIV-P1-449
  it('carries the zone of the link’s own workspace, which the page shows the times in', async () => {
    const token = await offer(await newInterview('Daniel Novak'));
    await zone('Europe/London');
    expect((await picks.openPick(token))?.timeZone).toBe('Europe/London');
    await zone('Asia/Dubai');
  });
});

describe('Scenario: A time that is gone, and one that was never offered', () => {
  it('cannot be picked, without saying why or who; the others still can', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const token = await offer(huda);
    // Scenario: An offered time is not a booking: no clash warning on a time offered to Huda.
    expect(
      await as(AYESHA, w1, (ctx) =>
        interviews.scheduleInterview(ctx, { interviewId: daniel, scheduledAt: WED, interviewerUserId: LINA }),
      ),
    ).toEqual({ status: 'scheduled' });
    const times = [
      { at: TUE, gone: false },
      { at: WED, gone: true },
      { at: THU, gone: false },
    ];
    const page = { jobTitle: 'Senior AI Engineer', round: 1, roundName: null, timeZone: 'Asia/Dubai', times };
    expect(await picks.openPick(token)).toEqual(page);
    const before = await writes();
    expect(await picks.pickTime(token, WED)).toEqual({ status: 'taken', page });
    expect(await writes()).toEqual(before);
    expect(await picks.pickTime(token, THU)).toEqual({ status: 'booked', at: THU });
  });

  // SAFETY: mutation check: dropped `!offered ||` from pickTime -> this test failed (a time nobody offered was booked)
  it('a time offered to someone else, or to nobody, is not hers to book', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const token = await offer(huda, [TUE]);
    await offer(daniel, [THU]);
    const before = await writes();
    expect((await picks.pickTime(token, THU))?.status).toBe('taken');
    expect(await writes()).toEqual(before);
  });

  // SAFETY: mutation check: dropped the token hash from findByHash (the workspace's first offer) -> this test failed
  it('each link reaches its own interview only, though both are in one workspace', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const hudaLink = await offer(huda, [TUE]);
    const danielLink = await offer(daniel, [THU]);
    expect((await picks.openPick(danielLink))?.times).toEqual([{ at: THU, gone: false }]);
    expect((await picks.openPick(hudaLink))?.times).toEqual([{ at: TUE, gone: false }]);
    expect(await picks.pickTime(danielLink, THU)).toEqual({ status: 'booked', at: THU });
    expect(await stored(huda)).toEqual(unbooked);
    expect(await stored(daniel)).toMatchObject({ at: THU.toISOString() });
  });

  it('Scenario: Every time is gone: the candidate and the recruiter both see it', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const token = await offer(huda, [TUE]);
    expect(await listed()).toMatchObject([{ state: 'waiting' }]);
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: daniel, scheduledAt: TUE, interviewerUserId: LINA }),
    );
    expect((await picks.openPick(token))?.times).toEqual([{ at: TUE, gone: true }]);
    expect(await listed()).toMatchObject([{ interviewId: huda, state: 'allGone', times: [{ at: TUE, gone: true }] }]);
  });

  it('an interviewer who lost the job, and a time that has passed, are gone too', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    at = new Date(TUE.getTime() + 60_000);
    expect((await picks.openPick(token))?.times.map((t) => t.gone)).toEqual([true, false, false]);
    expect((await picks.pickTime(token, TUE))?.status).toBe('taken');
    // SAFETY: mutation check: canSeeJobAsSystem true for every active member (no grantsCover) -> this test failed
    await as(AYESHA, w1, async (ctx) => {
      const grant = (await workspaces.listJobGrants(ctx)).find((g) => g.userId === LINA);
      await workspaces.revokeJobAccess(ctx, grant?.id ?? '');
    });
    expect((await picks.openPick(token))?.times.map((t) => t.gone)).toEqual([true, true, true]);
    expect((await picks.pickTime(token, WED))?.status).toBe('taken');
    await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId: LINA, jobId }));
    expect((await picks.openPick(token))?.times.map((t) => t.gone)).toEqual([true, false, false]);
    await admin.execute(sql`update workspaces.member set status = 'removed' where user_id = ${LINA}`);
    try {
      expect((await picks.openPick(token))?.times.map((t) => t.gone)).toEqual([true, true, true]);
      expect((await picks.pickTime(token, WED))?.status).toBe('taken');
      expect(await stored(huda)).toEqual(unbooked);
      // SAFETY: mutation check: counted a removed member in `interviewers` -> this test failed (the offer still waited)
      expect(await listed()).toMatchObject([{ interviewId: huda, state: 'allGone' }]);
    } finally {
      await admin.execute(sql`update workspaces.member set status = 'active' where user_id = ${LINA}`);
    }
  });
});

/** Two picks at once: the first holds its transaction open until the second waits on a lock. */
const both = async (first: [string, Date], second: [string, Date]) => {
  const other = createDb(urlFor('aivera_app'), { max: 2 });
  try {
    let late: ReturnType<TimePicks['pickTime']> | undefined;
    const early = await picks.pickTime(...first, async () => {
      late = picksOn(other).pickTime(...second);
      await expect
        .poll(async () => (await admin.execute(sql`select 1 from pg_locks where not granted`)).length, {
          timeout: 5_000,
        })
        .toBeGreaterThan(0);
    });
    return [early, await late];
  } finally {
    await other.$client.end();
  }
};

describe('Scenario: One time, one booking', () => {
  // SAFETY: mutation check: removed lockInterviewers from pickTime -> this test failed (nobody waited, both booked)
  it("two candidates pick the same interviewer's time at the same moment: one is booked, the other told it is gone", async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const [early, late] = await both([await offer(huda), WED], [await offer(daniel), WED]);
    expect(early).toEqual({ status: 'booked', at: WED });
    expect(late).toMatchObject({
      status: 'taken',
      page: { times: [{ gone: false }, { gone: true }, { gone: false }] },
    });
    expect(await stored(huda)).toMatchObject({ at: WED.toISOString() });
    expect(await stored(daniel)).toEqual(unbooked);
  });

  it('a double press for the same time: one booking, and both are told it is booked', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    // SAFETY: mutation check: the second press answered null after its wait, not alreadyBooked -> this test failed
    expect(await both([token, WED], [token, WED])).toEqual([
      { status: 'booked', at: WED },
      { status: 'booked', at: WED },
    ]);
    const [entries] = await admin.execute<{ n: string }>(
      sql`select count(*) as n from audit.entry where subject_id = ${huda} and action = 'interview.time_picked'`,
    );
    expect(Number(entries?.n)).toBe(1);
  });

  it('a double press gives one booking, one event and one audit entry', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    const [early, late] = await both([token, WED], [token, THU]);
    expect(early).toEqual({ status: 'booked', at: WED });
    expect(late).toBeNull();
    expect(await stored(huda)).toMatchObject({ at: WED.toISOString() });
    const [entries] = await admin.execute<{ n: string }>(
      sql`select count(*) as n from audit.entry where subject_id = ${huda} and action = 'interview.time_picked'`,
    );
    expect(Number(entries?.n)).toBe(1);
  });

  it("a recruiter's booking waits for the pick of the same time, then is warned of the clash", async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const other = createDb(urlFor('aivera_app'), { max: 2 });
    try {
      const own = createWorkspaces(other, createAudit(other));
      let late: Promise<unknown> | undefined;
      await picks.pickTime(await offer(huda), WED, async () => {
        late = own.withWorkspace({ userId: AYESHA }, w1, (ctx) =>
          interviews.scheduleInterview(ctx, { interviewId: daniel, scheduledAt: WED, interviewerUserId: LINA }),
        );
        await expect
          .poll(async () => (await admin.execute(sql`select 1 from pg_locks where not granted`)).length)
          .toBeGreaterThan(0);
      });
      expect(await late).toEqual({ status: 'clash', clashes: [{ interviewerUserId: LINA, clashAt: WED }] });
    } finally {
      await other.$client.end();
    }
  });
});

const closed = async (token: string) => {
  const before = await writes();
  expect(await picks.openPick(token)).toBeNull();
  expect(await picks.pickTime(token, WED)).toBeNull();
  expect(await writes()).toEqual(before);
};

// SAFETY: mutation check: removed lockRound from offerTimes -> this test failed (sent for a booked interview)
it('a new offer waits for a pick through the old link, then sends nothing: the interview is booked', async () => {
  const huda = await newInterview('Huda Al Mansoori');
  const token = await offer(huda);
  const other = createDb(urlFor('aivera_app'), { max: 2 });
  let sent = false;
  try {
    const own = createWorkspaces(other, createAudit(other));
    let late: Promise<unknown> | undefined;
    expect(
      await picks.pickTime(token, WED, async () => {
        late = own
          .withWorkspace({ userId: AYESHA }, w1, (ctx) =>
            interviews.offerTimes(
              ctx,
              {
                offerId: crypto.randomUUID(),
                interviewId: huda,
                interviewerUserId: AYESHA,
                times: [THU],
                channel: 'email',
              },
              async () => void (sent = true),
            ),
          )
          .catch((error: unknown) => error);
        await expect
          .poll(async () => (await admin.execute(sql`select 1 from pg_locks where not granted`)).length)
          .toBeGreaterThan(0);
      }),
    ).toEqual({ status: 'booked', at: WED });
    expect(await late).toEqual(new InterviewError('not_schedulable'));
    expect(sent).toBe(false);
  } finally {
    await other.$client.end();
  }
});

/** Runs `late` on another connection while `first` is still open, and waits until it is held by a lock. */
const meanwhile = async (late: () => Promise<unknown>) => {
  const outcome = late().catch((error: unknown) => error);
  await expect
    .poll(async () => (await admin.execute(sql`select 1 from pg_locks where not granted`)).length)
    .toBeGreaterThan(0);
  return { outcome };
};

describe('What waits for what', () => {
  let other: Db;
  let own: WorkspacesContract;
  beforeAll(async () => {
    other = createDb(urlFor('aivera_app'), { max: 4 });
    own = createWorkspaces(other, createAudit(other));
  });
  afterAll(() => other.$client.end());

  // SAFETY: mutation check: removed lockRound, or the read after it, from pickTime -> this test failed (booked)
  it('the old link waits for a new offer being made, then finds itself closed and books nothing', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const old = await offer(huda);
    let late: Promise<unknown> | undefined;
    await as(AYESHA, w1, (ctx) =>
      interviews.offerTimes(
        ctx,
        { offerId: crypto.randomUUID(), interviewId: huda, interviewerUserId: LINA, times: [THU], channel: 'link' },
        async () => void (late = (await meanwhile(() => picksOn(other).pickTime(old, WED))).outcome),
      ),
    );
    expect(await late).toBeNull();
    expect(await stored(huda)).toEqual(unbooked);
  });

  // SAFETY: mutation check: removed lockInterviewers from rescheduleInterview -> this test failed (moved onto the pick)
  it('moving another interview of the same interviewer waits for the pick, then is warned of the clash', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    const token = await offer(huda);
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: daniel, scheduledAt: THU, interviewerUserId: LINA }),
    );
    let late: Promise<unknown> | undefined;
    await picks.pickTime(token, WED, async () => {
      late = (await meanwhile(() => move(daniel, THU, WED, own))).outcome;
    });
    expect(await late).toEqual({ status: 'clash', clashes: [{ interviewerUserId: LINA, clashAt: WED }] });
  });

  // SAFETY: mutation check: removed lockRound from scheduleInterview -> this test failed (deadlock detected)
  it('a recruiter booking the same interview as the candidate picks never deadlock: the first in line books', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    let booking: Promise<unknown> | undefined;
    let pick: Promise<unknown> | undefined;
    // Someone else is booking Lina: both wait behind it, the recruiter first.
    await app.transaction(async (tx) => {
      const key = `interviews.interviewer:${w1}:${LINA}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
      const book = () =>
        own.withWorkspace({ userId: AYESHA }, w1, (ctx) =>
          interviews.scheduleInterview(ctx, { interviewId: huda, scheduledAt: TUE, interviewerUserId: LINA }),
        );
      booking = (await meanwhile(book)).outcome;
      pick = picksOn(other)
        .pickTime(token, WED)
        .catch((error: unknown) => error);
      await expect
        .poll(async () => (await admin.execute(sql`select 1 from pg_locks where not granted`)).length)
        .toBeGreaterThan(1);
    });
    expect(await booking).toEqual({ status: 'scheduled' });
    expect(await pick).toBeNull();
    expect(await stored(huda)).toMatchObject({ at: TUE.toISOString() });
  });
});

describe('Scenario Outline: A link that is not open says one thing', () => {
  it('unknown or malformed', async () => {
    await offer(await newInterview('Huda Al Mansoori'));
    await closed('A'.repeat(43));
    await closed("' or true --");
  });

  // SAFETY: mutation check: dropped `offer.expiresAt <= now()` from openOffer -> this test failed
  it('expired', async () => {
    const far = new Date(NOW.getTime() + 20 * 24 * HOUR);
    const token = await offer(await newInterview('Huda Al Mansoori'), [far]);
    at = new Date(NOW.getTime() + 7 * 24 * HOUR);
    await closed(token);
    expect(await picks.pickTime(token, far)).toBeNull();
    expect(await listed()).toMatchObject([{ state: 'expired' }]);
  });

  it('replaced by a new offer, whose link works', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const old = await offer(huda);
    const fresh = await offer(huda, [WED]);
    await closed(old);
    expect(await picks.pickTime(fresh, WED)).toEqual({ status: 'booked', at: WED });
    // Scenario Outline: used. Opened, it says the same as any other; pressed again for the time it booked, "booked".
    const before = await writes();
    expect(await picks.openPick(fresh)).toBeNull();
    expect(await picks.pickTime(fresh, THU)).toBeNull();
    expect(await picks.pickTime(fresh, WED)).toEqual({ status: 'booked', at: WED });
    expect(await writes()).toEqual(before);
    // Started, or its time reached: it confirms nothing.
    await admin.execute(sql`update interviews.interview set status = 'in_progress' where id = ${huda}`);
    expect(await picks.pickTime(fresh, WED)).toBeNull();
    await admin.execute(sql`update interviews.interview set status = 'scheduled' where id = ${huda}`);
    at = WED;
    expect(await picks.pickTime(fresh, WED)).toBeNull();
    at = NOW;
    // SAFETY: mutation check: dropped `timesMoved === 0` from alreadyBooked -> this test failed (the new time was confirmed)
    await move(huda, WED, THU);
    await closed(fresh);
    expect(await picks.pickTime(fresh, THU)).toBeNull();
  });

  it.each(['in_progress', 'cancelled'])('the interview is %s', async (status) => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    await admin.execute(sql`update interviews.interview set status = ${status} where id = ${huda}`);
    await closed(token);
    expect(await listed()).toEqual([]);
  });

  it('a recruiter booked it, and moved it since', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: huda, scheduledAt: TUE, interviewerUserId: LINA }),
    );
    await closed(token);
    expect(await listed()).toEqual([]);
  });

  // SAFETY: mutation check: dropped takesInterviews from openOffer -> these tests failed (the page opened)
  it.each(['withdrawn', 'not_advanced'])('the candidate is %s, and no times can be offered either', async (stage) => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    await admin.execute(sql`update intake.application set stage = ${stage}
      where id = (select application_id from interviews.interview where id = ${huda})`);
    await closed(token);
    expect(await listed()).toEqual([]);
    await expect(tryOffer(AYESHA, huda, [WED])).rejects.toEqual(new InterviewError('not_interviewing'));
    await expect(
      as(AYESHA, w1, (ctx) => interviews.checkTimes(ctx, { interviewId: huda, interviewerUserId: LINA, times: [WED] })),
    ).rejects.toEqual(new InterviewError('not_interviewing'));
  });

  it('the job is closed, and no times can be offered either', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const token = await offer(huda);
    const [job] = await admin.execute<{ stage: string }>(sql`select stage from jobs.job where id = ${jobId}`);
    await admin.execute(sql`update jobs.job set stage = 'closed', stage_before_close = stage where id = ${jobId}`);
    try {
      await closed(token);
      // SAFETY: mutation check: gave takesInterviews no job stage in listTimeOffers -> this test failed (the offer listed)
      expect(await listed()).toEqual([]);
      // AIV-P1-478: a closed job is refused before anything else is read.
      await expect(tryOffer(AYESHA, huda, [WED])).rejects.toMatchObject({ name: 'JobClosedError' });
    } finally {
      await admin.execute(
        sql`update jobs.job set stage = ${job?.stage ?? ''}, stage_before_close = null where id = ${jobId}`,
      );
    }
    expect(await picks.openPick(token)).not.toBeNull();
  });

  it('its workspace is suspended', async () => {
    const token = await offer(await newInterview('Huda Al Mansoori'));
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    try {
      await closed(token);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
    }
  });
});

const tryOffer = (userId: string, interviewId: string, times: Date[], interviewerUserId = LINA, workspaceId = w1) =>
  as(userId, workspaceId, (ctx) =>
    interviews.offerTimes(ctx, {
      offerId: crypto.randomUUID(),
      interviewId,
      interviewerUserId,
      times,
      channel: 'link',
    }),
  );

/** What the public role reads with the lookup's setting at `hash`. */
const publicRead = (hash: string) =>
  app.transaction(async (tx) => {
    await tx.execute(sql`set local role aivera_public`);
    await tx.execute(sql`select set_config('app.time_offer_token_hash', ${hash}, true)`);
    return tx.execute(sql`select workspace_id from interviews.time_offers`);
  });

describe('Scenario Outline: A time I cannot offer, and who can offer', () => {
  it('refuses a past time, an interviewer who cannot see the job, none, four or the same time twice, storing nothing', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const before = await writes();
    await expect(tryOffer(AYESHA, huda, [WED, NOW])).rejects.toEqual(new InterviewError('time_in_past'));
    await expect(tryOffer(AYESHA, huda, [WED], OMAR)).rejects.toEqual(new InterviewError('interviewer_not_on_job'));
    const four = [0, 1, 2, 3].map((n) => new Date(WED.getTime() + n * 2 * HOUR));
    for (const times of [[], four, [WED, new Date(WED)]])
      await expect(tryOffer(AYESHA, huda, times)).rejects.toMatchObject({ name: 'ZodError' });
    expect(await writes()).toEqual(before);
  });

  it("answers the interviewer's clash within the hour, and refuses an interview already booked", async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const daniel = await newInterview('Daniel Novak');
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: daniel, scheduledAt: WED, interviewerUserId: LINA }),
    );
    const before = await writes();
    const near = new Date(WED.getTime() + HOUR / 2);
    expect(await tryOffer(AYESHA, huda, [TUE, near])).toEqual({ status: 'clash', at: near, clashAt: WED });
    await expect(tryOffer(AYESHA, daniel, [THU])).rejects.toEqual(new InterviewError('not_schedulable'));
    expect(await writes()).toEqual(before);
  });

  // SAFETY: mutation check: removed `authorize` from offerTimes -> this test failed
  it('refuses an interviewer and a hiring owner, who see no offers either, and another workspace', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    await offer(huda);
    const before = await writes();
    for (const userId of [LINA, FAISAL]) {
      // An admin as interviewer: no grants are read, whose own check would refuse these roles anyway.
      await expect(tryOffer(userId, huda, [WED], AYESHA)).rejects.toBeInstanceOf(ForbiddenError);
      expect(await as(userId, w1, (ctx) => interviews.listTimeOffers(ctx))).toEqual([]);
    }
    await expect(tryOffer(AYESHA, huda, [WED], AYESHA, w2)).rejects.toEqual(new InterviewError('interview_not_found'));
    expect(await as(AYESHA, w2, (ctx) => interviews.listTimeOffers(ctx))).toEqual([]);
    expect(await writes()).toEqual(before);
  });

  // SAFETY: mutation check: DISABLE ROW LEVEL SECURITY on time_offers -> this test failed (W2 read and changed W1's offer)
  it("with the repository filter removed, row-level security alone hides another workspace's offer", async () => {
    await offer(await newInterview('Huda Al Mansoori'));
    const seen = (workspaceId: string) =>
      withWorkspace(app, workspaceId, (tx) => tx.execute(sql`select 1 from interviews.time_offers`));
    expect(await seen(w1)).toHaveLength(1);
    expect(await seen(w2)).toHaveLength(0);
    const changed = await withWorkspace(app, w2, (tx) =>
      tx.execute(sql`update interviews.time_offers set expires_at = now() returning 1`),
    );
    expect(changed).toHaveLength(0);
  });

  it('the public role finds one link by its hash and can list none', async () => {
    const token = await offer(await newInterview('Huda Al Mansoori'));
    expect([...(await publicRead(createHash('sha256').update(token).digest('hex')))]).toEqual([{ workspace_id: w1 }]);
    expect([...(await publicRead(''))]).toEqual([]);
  });
});

const notifications = () =>
  createNotifications({
    encryptionKey: Buffer.from('test-only-not-a-secret-32-bytes!').toString('base64'),
    origin: 'https://credalent.example',
    synthetic: true,
    now: clock,
  });

describe('Scenario: Remind me about a scorecard', () => {
  const FIVE = new Date('2026-12-07T13:00:00.000Z'); // 17:00 in Dubai
  const ask = (interviewId: string) =>
    withWorkspace(app, w1, (tx) =>
      notifications().queueEmail(
        { tx, workspaceId: w1 },
        {
          template: 'scorecard-reminder',
          to: 'lina.interviewer@example.com',
          causedBy: interviewId,
          sender: credalentSender('Demo Hiring Co'),
          notBefore: FIVE,
          data: {
            jobTitle: 'Senior AI Engineer',
            round: 1,
            scheduledAt: NOW,
            competencies: 1,
            link: `https://credalent.example/app/interviews/${interviewId}`,
          },
        },
      ),
    );
  const reminders = async (interviewId: string) => [
    ...(await admin.execute(sql`select m.status, o.next_attempt_at = ${FIVE.toISOString()}::timestamptz as held
      from notifications.message m join notifications.outbox o on o.payload->>'messageId' = m.id::text
      where m.caused_by = ${interviewId}`)),
  ];

  it('is held until 17:00, once per scorecard, and taken back when the scorecard comes in first', async () => {
    const daniel = await newInterview('Daniel Novak');
    await ask(daniel);
    // SAFETY: mutation check: dropped message_scorecard_reminder_key -> this test failed (two reminders)
    await expect(ask(daniel)).rejects.toMatchObject({ constraint: 'message_scorecard_reminder_key' });
    expect(await reminders(daniel)).toEqual([{ status: 'queued', held: true }]);
    const cancel = (template: 'interview-times' | 'scorecard-reminder') =>
      withWorkspace(app, w1, (tx) => notifications().cancelQueued({ tx, workspaceId: w1 }, daniel, template));
    // SAFETY: mutation check: cancelQueued ignored its template -> this test failed (another email was taken back)
    await cancel('interview-times');
    expect(await reminders(daniel)).toEqual([{ status: 'queued', held: true }]);
    expect(await cancel('scorecard-reminder')).toBe(true);
    // The worker sends queued rows only (modules/notifications sendQueued).
    expect(await reminders(daniel)).toEqual([{ status: 'cancelled', held: true }]);
  });
});

const setLina = (tx: Tx, status: string) =>
  tx.execute(sql`update workspaces.member set status = ${status} where workspace_id = ${w1} and user_id = ${LINA}`);

// AIV-P2-213: a removal holds the person's bookings (`lockInterviewers`) until it commits. Whoever books them meanwhile
// waits, then reads that they are gone, so nothing is booked in the name of someone who left.
describe('Scenario: Booked while they are being removed', () => {
  let other: Db;
  beforeAll(() => {
    other = createDb(urlFor('aivera_app'), { max: 1 });
  });
  afterAll(() => other.$client.end());
  /** Sends `late` while Lina is held and being removed; what it threw. She is back on the team afterwards. */
  const whileRemoved = async (late: () => Promise<unknown>) => {
    try {
      return await whileHeld(
        { admin, db: other, workspaceId: w1 },
        (tx) => holdInterviewer(tx, w1, LINA),
        late,
        (tx) => setLina(tx, 'removed'),
      );
    } finally {
      await withWorkspace(other, w1, (tx) => setLina(tx, 'active'));
    }
  };
  const gone = { code: 'interviewer_not_on_job' };

  // SAFETY: mutation check: removed lockInterviewers from createInterview -> this test failed (it did not wait: the
  // interview was planned with her)
  it('createInterview', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    const [row] = await admin.execute<{ id: string }>(
      sql`select application_id as id from interviews.interview where id = ${huda}`,
    );
    const late = await whileRemoved(() =>
      as(AYESHA, w1, (ctx) =>
        interviews.createInterview(ctx, {
          applicationId: row?.id ?? '',
          round: 1,
          interviewerUserId: LINA,
          competencyIds: [competencyId],
        }),
      ),
    );
    expect(late).toMatchObject(gone);
  });

  // SAFETY: mutation check: removed lockInterviewers from offerTimes -> this test failed (her times were offered)
  it('offerTimes', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    expect(await whileRemoved(() => offer(huda))).toMatchObject(gone);
    expect([...(await admin.execute(sql`select 1 from interviews.time_offers`))]).toEqual([]);
  });

  // SAFETY: mutation check: removed lockInterviewers from addToRound -> this test failed (she was put on the round)
  it('addInterviewer', async () => {
    const huda = await newInterview('Huda Al Mansoori');
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: huda, scheduledAt: TUE, interviewerUserId: FAISAL }),
    );
    const late = await whileRemoved(() =>
      as(AYESHA, w1, (ctx) =>
        interviews.addInterviewer(ctx, huda, { interviewerUserId: LINA, reason: 'Second opinion' }),
      ),
    );
    expect(late).toMatchObject(gone);
  });
});
