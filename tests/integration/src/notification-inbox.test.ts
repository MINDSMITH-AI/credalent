import { execFileSync } from 'node:child_process';
import { createDecipheriv, hkdfSync, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, newEnvelope, withWorkspace, type Db, type Envelope, type EventDefinition } from '@credalent/db';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import { EvidenceRequestAnsweredV1 } from '@credalent/evidence';
import { createEvidence, readRequestAsSystem } from '@credalent/evidence/composition';
import { ApplicationReceivedV1 } from '@credalent/intake';
import {
  applicationStages,
  findApplication,
  readApplicationSourceAsSystem,
  readJobHasApplicationsAsSystem,
} from '@credalent/intake/composition';
import { InterviewScheduledV1 } from '@credalent/interviews';
import {
  createInterviews,
  readDueScorecardsAsSystem,
  readInterviewAsSystem,
  readTimeOfferAsSystem,
} from '@credalent/interviews/composition';
import { RubricApprovedV1, RubricSubmittedV1, type JobsContract } from '@credalent/jobs';
import {
  createApprovedRubricReads,
  createJobs,
  readJobAsSystem,
  readRubricApproverAsSystem,
} from '@credalent/jobs/composition';
import {
  EmailNotDeliveredV1,
  EmailQueuedV1,
  BroadcastError,
  RuleError,
  type ComposeInput,
  type MemberTemplate,
  type NotificationFeed,
  type QueueEmailInput,
  statusOf as messageStatus,
} from '@credalent/notifications';
import {
  createEmailHandler,
  candidateMessages,
  createInboxHandlers,
  createMessageConsole,
  createMessageSweep,
  createNeedsYouSweep,
  createNotificationFeed,
  createNotificationPurge,
  createNotifications,
  createReminderQueue,
  createScorecardDueSweep,
  personErasure,
  settleRead,
  storeNotification,
} from '@credalent/notifications/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import {
  canSeeJobAsSystem,
  createWorkspaces,
  membersByRoleAsSystem,
  recruitersAsSystem,
  workspaceNameAsSystem,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P2-179 against real PostgreSQL as the non-owner aivera_app role (ADR-005, ADR-028): the worker's notification
// handlers on the real consumer, wired as apps/backend/worker wires them, and the bell's contract over the real jobs,
// evidence and interviews modules. No email is sent or queued anywhere here (OUTBOUND is off). Synthetic cast only
// (docs/00-product/personas.md): Gulf Talent Partners, with Layla Haddad, Huda Client (hiring owner, Falcon Pay's jobs
// only) and Sara Al Qahtani as the candidate.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000017a1'; // admin
const LAYLA = '0190d4a2-0000-7000-8000-0000000017a2'; // recruiter
const HUDA = '0190d4a2-0000-7000-8000-0000000017a3'; // hiring owner, granted Falcon Pay's jobs only
const LINA = '0190d4a2-0000-7000-8000-0000000017a4'; // interviewer, granted the Falcon Pay job
const SARA = '0190d4a2-0000-7000-8000-0000000017c1'; // candidate

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let feed: NotificationFeed;
let deliver: (envelope: Envelope) => Promise<string[]>;
let ws: string;
let other: string;
let falcon: string;
let elsewhere: string;
let client: string;
let clock = new Date('2026-11-16T06:00:00.000Z');
const now = () => clock;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = ws) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const send = async <P>(event: EventDefinition<P>, payload: P) => {
  const envelope = newEnvelope(event, { workspaceId: ws, payload, occurredAt: clock });
  expect(await deliver(envelope)).toEqual(['complete']);
  return envelope;
};

type Row = {
  user_id: string;
  subject: string;
  kind: string;
  count: number;
  job_id: string | null;
  candidate_id: string | null;
};
const rows = async (subject: string) => [
  ...(await admin.execute<Row>(sql`select user_id, subject, kind, count, job_id, candidate_id
    from notifications.notification where subject = ${subject} order by user_id`)),
];
const told = async (subject: string) => (await rows(subject)).map((r) => [r.user_id, r.kind, r.count, r.job_id]);

/** An evidence request as its send, answer or bounce leaves it. */
async function request(over: { job?: string; candidate?: string; status?: string; bounced?: boolean } = {}) {
  const id = randomUUID();
  const at = clock.toISOString();
  await admin.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by, message,
      status, sent_at, created_at, delivery_failed_at, delivery_failure)
    values (${id}, ${ws}, ${over.candidate ?? randomUUID()}, ${over.job ?? falcon}, ${LAYLA}, 'Synthetic ask.',
      ${over.status ?? 'answered'}, ${at}, ${at}, ${over.bounced ? at : null}, ${over.bounced ? 'bounced' : null})`);
  return id;
}

async function arrival(job = falcon, candidate: string = randomUUID(), addedBy: string | null = null) {
  const application = randomUUID();
  const source = randomUUID();
  const at = clock.toISOString();
  await admin.execute(sql`insert into intake.application (id, workspace_id, person_id, job_id, stage, received_at)
    values (${application}, ${ws}, ${candidate}, ${job}, 'new', ${at})`);
  await admin.execute(sql`insert into intake.application_source (id, workspace_id, application_id, source, received_at,
      file_ids, links, added_by)
    values (${source}, ${ws}, ${application}, 'recruiter', ${at}, '{}', '{}', ${addedBy})`);
  return { applicationId: application, sourceId: source };
}

async function interview(interviewer: string, at: Date, job = falcon, candidate = SARA) {
  const id = randomUUID();
  await admin.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id,
      round, interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
    values (${id}, ${ws}, ${randomUUID()}, ${job}, ${candidate}, 1, ${interviewer}, ${at.toISOString()}, 'scheduled',
      ${randomUUID()}, '{}', ${AYESHA}, ${at.toISOString()})`);
  return id;
}

/** One application per person and job: a second arrival of hers needs the first one gone. */
const forgetArrivals = async () => {
  await admin.execute(sql`delete from intake.application_source`);
  await admin.execute(sql`delete from intake.application`);
};

const sweep = () =>
  createScorecardDueSweep({
    db: app,
    reads: { recruiters: recruitersAsSystem, canSee: canSeeJobAsSystem, job: readJobAsSystem },
    due: readDueScorecardsAsSystem,
    workspaceIds: async () => [ws],
    now,
  })();

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  const audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, now);
  const create = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  ws = await create('Gulf Talent Partners');
  other = await create('Meridian Talent');
  for (const [user, role] of [
    [LAYLA, 'recruiter'],
    [HUDA, 'hiring_owner'],
    [LINA, 'interviewer'],
  ])
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${ws}, ${user}, ${role}, 'active')`);
  const job = async (title: string) =>
    (
      await as(AYESHA, (ctx) =>
        jobs.createJob(ctx, {
          title,
          jobType: 'software_engineering',
          description: `${title}, synthetic.`,
          synthetic: true,
        }),
      )
    ).id;
  falcon = await job('Staff Backend Engineer');
  elsewhere = await job('Senior AI Engineer');
  client = randomUUID();
  await admin.execute(
    sql`insert into workspaces.client (id, workspace_id, name) values (${client}, ${ws}, 'Falcon Pay')`,
  );
  await admin.execute(
    sql`update jobs.job set client_id = ${client}, hiring_owner_user_id = ${HUDA} where id = ${falcon}`,
  );
  await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, client_id, granted_by)
    values (${randomUUID()}, ${ws}, ${HUDA}, ${client}, ${AYESHA})`);
  await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
    values (${randomUUID()}, ${ws}, ${LINA}, ${falcon}, ${AYESHA})`);

  feed = createNotificationFeed({
    workspaces,
    jobs,
    evidence: createEvidence(workspaces, audit, now),
    interviews: createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, now, {
      applicationStages,
    }),
    now,
  });
  const handlers = createInboxHandlers({
    events: {
      requestAnswered: EvidenceRequestAnsweredV1,
      rubricSubmitted: RubricSubmittedV1,
      rubricApproved: RubricApprovedV1,
      applicationReceived: ApplicationReceivedV1,
      interviewScheduled: InterviewScheduledV1,
    },
    reads: {
      recruiters: recruitersAsSystem,
      canSee: canSeeJobAsSystem,
      job: readJobAsSystem,
      request: readRequestAsSystem,
      approver: readRubricApproverAsSystem,
      hasCvs: readJobHasApplicationsAsSystem,
      arrival: readApplicationSourceAsSystem,
      interview: readInterviewAsSystem,
      timeOffer: readTimeOfferAsSystem,
    },
    now,
  });
  const consumer = createConsumer({
    db: app,
    queue: 'evidence',
    handlers: handlers as Parameters<typeof createConsumer>[0]['handlers'],
    now,
  });
  deliver = async (body) => {
    const settled: string[] = [];
    await consumer.handle({
      body,
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    });
    return settled;
  };
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  clock = new Date('2026-11-16T06:00:00.000Z');
  await admin.execute(sql`delete from notifications.notification`);
  await admin.execute(sql`delete from notifications.choice`);
  await admin.execute(sql`delete from notifications.message`);
  await admin.execute(sql`delete from notifications.outbox`);
  await admin.execute(sql`delete from interviews.interview`);
  await admin.execute(sql`delete from evidence.request`);
  await forgetArrivals();
});

describe('Scenario Outline: One event reaches the right people', () => {
  it('a proof sent: the recruiter who asked, Needs you', async () => {
    const requestId = await request({ candidate: SARA });
    await send(EvidenceRequestAnsweredV1, { requestId, candidateId: SARA, jobId: falcon });
    expect(await rows('proof_answered')).toEqual([
      { user_id: LAYLA, subject: 'proof_answered', kind: 'needs_you', count: 1, job_id: falcon, candidate_id: SARA },
    ]);
  });

  it('a guide sent for a yes reaches the hiring owner, and approved reaches the recruiters', async () => {
    const competencies = [60, 40].map((weightPercent, i) => ({
      name: `Competency ${i + 1}`,
      evidenceExpected: 'A repository',
      weightPercent,
      levelNeeded: 4,
      type: 'mandatory' as const,
      origin: 'from_description' as const,
    }));
    const version = await as(LAYLA, (ctx) =>
      jobs.saveRubric(ctx, falcon, { successStatement: 'Ships.', competencies }),
    );
    await as(LAYLA, (ctx) => jobs.submitRubric(ctx, version.id));
    const [sent] = await admin.execute<{ payload: { jobId: string; rubricVersionId: string } }>(
      sql`select payload from jobs.outbox where type = ${RubricSubmittedV1.type}`,
    );
    expect(sent?.payload).toEqual({ jobId: falcon, rubricVersionId: version.id });
    await send(RubricSubmittedV1, sent?.payload ?? { jobId: '', rubricVersionId: '' });
    expect(await told('guide_to_approve')).toEqual([[HUDA, 'needs_you', 1, falcon]]);
    expect(await as(HUDA, (ctx) => feed.count(ctx))).toBe(1);

    await as(HUDA, (ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic: approved.'));
    // Approved from the job page, so what waited on her closes.
    expect(await as(HUDA, (ctx) => feed.count(ctx))).toBe(0);
    await send(RubricApprovedV1, { jobId: falcon, rubricVersionId: version.id, supersededVersionId: null });
    expect(await told('guide_approved')).toEqual([
      [AYESHA, 'needs_you', 1, falcon],
      [LAYLA, 'needs_you', 1, falcon],
    ]);
  });

  // AIV-P1-786 (F154) and AIV-P1-788 (F43).
  it('"You can add CVs now" skips who approved, closes with the first CV and is news once CVs are in', async () => {
    const competencies = [60, 40].map((weightPercent, i) => ({
      name: `Competency ${i + 1}`,
      evidenceExpected: 'A repository',
      weightPercent,
      levelNeeded: 4,
      type: 'mandatory' as const,
      origin: 'from_description' as const,
    }));
    const version = await as(LAYLA, (ctx) =>
      jobs.saveRubric(ctx, elsewhere, { successStatement: 'Ships.', competencies }),
    );
    await as(LAYLA, (ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic.', { revision: version.revision }));
    const approved = { jobId: elsewhere, rubricVersionId: version.id, supersededVersionId: null };
    await send(RubricApprovedV1, approved);
    expect(await told('guide_approved')).toEqual([[AYESHA, 'needs_you', 1, elsewhere]]);
    expect(await as(AYESHA, (ctx) => feed.count(ctx))).toBe(1);

    await send(ApplicationReceivedV1, await arrival(elsewhere));
    expect(await as(AYESHA, (ctx) => feed.count(ctx))).toBe(0);

    // With CVs already in, the approval is still told, as news, and a later CV leaves it.
    await admin.execute(sql`delete from notifications.notification`);
    await send(RubricApprovedV1, approved);
    expect(await told('guide_approved')).toEqual([[AYESHA, 'good_to_know', 1, elsewhere]]);
    await send(ApplicationReceivedV1, await arrival(elsewhere));
    expect(await listed(AYESHA)).toContainEqual(expect.objectContaining({ subject: 'guide_approved', closedAt: null }));

    // A row stored before the release carries no refId: the job id closes it.
    await admin.execute(sql`delete from notifications.notification`);
    await forgetArrivals();
    await send(RubricApprovedV1, approved);
    await admin.execute(sql`update notifications.notification set ref_id = null`);
    await send(ApplicationReceivedV1, await arrival(elsewhere));
    expect(await as(AYESHA, (ctx) => feed.count(ctx))).toBe(0);
  });

  it('a new CV: the recruiters, Good to know; a link added by hand tells nobody', async () => {
    await send(ApplicationReceivedV1, await arrival(falcon, randomUUID(), LAYLA));
    expect(await rows('cv_received')).toEqual([]);
    await send(ApplicationReceivedV1, await arrival());
    expect(await told('cv_received')).toEqual([
      [AYESHA, 'good_to_know', 1, falcon],
      [LAYLA, 'good_to_know', 1, falcon],
    ]);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(0);
  });

  it('a scorecard due today: the interviewer, Needs you, told once', async () => {
    await interview(LINA, clock);
    clock = new Date(clock.getTime() + 3_600_000);
    await sweep();
    await sweep();
    expect(await told('scorecard_due')).toEqual([[LINA, 'needs_you', 1, falcon]]);
    expect(await as(LINA, (ctx) => feed.count(ctx))).toBe(1);
  });

  it('an email that comes back: the recruiter, Needs you', async () => {
    const causedBy = await request({ status: 'sent', bounced: true });
    await send(EmailNotDeliveredV1, {
      messageId: randomUUID(),
      causedBy,
      template: 'evidence-request',
      status: 'bounced',
    });
    expect(await told('email_not_delivered')).toEqual([[LAYLA, 'needs_you', 1, falcon]]);
  });

  it('an interview booked: the interviewer, Good to know', async () => {
    const interviewId = await interview(LINA, new Date(clock.getTime() + 86_400_000));
    await send(InterviewScheduledV1, { interviewId, applicationId: randomUUID() });
    expect(await told('interview_booked')).toEqual([[LINA, 'good_to_know', 1, falcon]]);
  });
});

describe('Scenario: Many become one', () => {
  it('12 new CVs on one job within an hour: one each, count 12, naming nobody', async () => {
    for (let i = 0; i < 12; i++) await send(ApplicationReceivedV1, await arrival());
    expect(await rows('cv_received')).toMatchObject([
      { user_id: AYESHA, count: 12, candidate_id: null },
      { user_id: LAYLA, count: 12, candidate_id: null },
    ]);
  });

  it('ten bounced emails give one for the job, and several proofs give one', async () => {
    for (let i = 0; i < 10; i++)
      await send(EmailNotDeliveredV1, {
        messageId: randomUUID(),
        causedBy: await request({ status: 'sent', bounced: true }),
        template: 'evidence-request',
        status: 'bounced',
      });
    for (let i = 0; i < 3; i++) {
      const requestId = await request();
      await send(EvidenceRequestAnsweredV1, { requestId, candidateId: randomUUID(), jobId: falcon });
    }
    expect(await told('email_not_delivered')).toEqual([[LAYLA, 'needs_you', 10, falcon]]);
    expect(await told('proof_answered')).toEqual([[LAYLA, 'needs_you', 3, falcon]]);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(2);
  });
});

describe('Scenario: A repeated delivery changes nothing', () => {
  it('the same event twice leaves one notification with its count unchanged', async () => {
    const envelope = await send(ApplicationReceivedV1, await arrival());
    expect(await deliver(envelope)).toEqual(['complete']);
    expect((await rows('cv_received')).map((r) => r.count)).toEqual([1, 1]);
  });
});

describe('Scenario: It closes when the work is done elsewhere', () => {
  it("Layla's scorecard is submitted from the Interviews page: closed, and no longer counted", async () => {
    const id = await interview(LAYLA, clock);
    clock = new Date(clock.getTime() + 3_600_000);
    await sweep();
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(1);
    // What the submit stores (AIV-P2-006, submit-scorecard.test.ts).
    await admin.execute(sql`update interviews.interview set status = 'completed' where id = ${id}`);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(0);
    const { rows: listed } = await as(LAYLA, (ctx) => feed.list(ctx));
    expect(listed).toMatchObject([{ subject: 'scorecard_due', closedAt: clock }]);
    expect((await as(LAYLA, (ctx) => feed.list(ctx, { tab: 'needs_you' }))).total).toBe(0);
    // It is not told again.
    await sweep();
    expect(await rows('scorecard_due')).toHaveLength(1);
  });

  it('a proof closes with its request and a bounce once sent again, not before', async () => {
    const answered = await request();
    await send(EvidenceRequestAnsweredV1, { requestId: answered, candidateId: SARA, jobId: falcon });
    const bounced = await request({ status: 'sent', bounced: true });
    await send(EmailNotDeliveredV1, {
      messageId: randomUUID(),
      causedBy: bounced,
      template: 'evidence-request',
      status: 'bounced',
    });
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(2);
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${answered}`);
    await admin.execute(
      sql`update evidence.request set delivery_failed_at = null, delivery_failure = null where id = ${bounced}`,
    );
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(0);
  });
});

const store = (userId: string, groupKey: string, at = clock) =>
  withWorkspace(app, ws, (tx) =>
    storeNotification({ tx, workspaceId: ws }, { userIds: [userId], subject: 'support_reply', groupKey, at }),
  );
const readAll = (workspaceId: string) =>
  withWorkspace(app, workspaceId, async (tx) => [
    ...(await tx.execute(sql`select id from notifications.notification`)),
  ]);

describe('The list a member reads and writes', () => {
  // SAFETY: mutation check: removed the recipient filter from `openWaiting` -> this test failed
  it('keeps a support reply as one row until the person it is for opens the request', async () => {
    const refId = crypto.randomUUID();
    const reply = () =>
      withWorkspace(app, ws, (tx) =>
        storeNotification(
          { tx, workspaceId: ws },
          { userIds: [LAYLA], subject: 'support_reply', groupKey: `support_reply:${refId}`, refId, at: clock },
        ),
      );
    const open = (userId: string) =>
      as(userId, (ctx) => settleRead(ctx, { subject: 'support_reply', refId, at: clock }));
    const waiting = () => as(LAYLA, (ctx) => feed.count(ctx));
    await reply();
    await reply();
    await store(LAYLA, 'support_reply:another');
    expect(await waiting()).toBe(2);
    await open(AYESHA);
    expect(await waiting()).toBe(2);
    await open(LAYLA);
    expect(await waiting()).toBe(1);
    await reply();
    expect(await waiting()).toBe(2);
  });

  it('is 10 a page newest first, by tab; seen, cleared and put back', async () => {
    for (let i = 0; i < 12; i++) await store(LAYLA, `support:${i}`, new Date(clock.getTime() + i));
    await as(LAYLA, async (ctx) => {
      const first = await feed.list(ctx);
      expect([first.total, first.rows.length]).toEqual([12, 10]);
      expect((await feed.list(ctx, { page: 2 })).rows).toHaveLength(2);
      expect((await feed.list(ctx, { tab: 'good_to_know' })).total).toBe(0);
      const id = first.rows[0]?.id ?? '';
      await feed.markSeen(ctx, id);
      expect((await feed.list(ctx)).rows[0]?.seenAt).toEqual(clock);
      await feed.clear(ctx, id);
      expect(await feed.count(ctx)).toBe(11);
      await feed.undoClear(ctx, id);
      expect(await feed.count(ctx)).toBe(12);
      await feed.markAllSeen(ctx);
      expect((await feed.list(ctx)).rows.every((r) => r.seenAt)).toBe(true);
      // Seen things still wait.
      expect(await feed.count(ctx)).toBe(12);
    });
  });

  // AIV-P2-181. SAFETY: mutation check: dropped the userId condition from the paged read (`visible`) -> this test failed
  it('pages are stable, 10 at a time, and hold only my own rows', async () => {
    // Stored at one instant, so only the tie-break orders them.
    for (let i = 0; i < 23; i++) await store(LAYLA, `support:${i}`);
    for (let i = 0; i < 5; i++) await store(AYESHA, `support:${i}`);
    const read = () =>
      as(LAYLA, async (ctx) => {
        const pages = [];
        for (const page of [1, 2, 3]) pages.push(await feed.list(ctx, { page }));
        return pages;
      });
    const pages = await read();
    expect(pages.map((p) => [p.total, p.rows.length])).toEqual([
      [23, 10],
      [23, 10],
      [23, 3],
    ]);
    const ids = pages.flatMap((p) => p.rows.map((r) => r.id));
    const mine = await admin.execute<{ id: string }>(
      sql`select id from notifications.notification where user_id = ${LAYLA}`,
    );
    expect(ids.toSorted()).toEqual(mine.map((r) => r.id).toSorted());
    expect((await read()).flatMap((p) => p.rows.map((r) => r.id))).toEqual(ids);
  });

  it('undo after something new in the group joins the two', async () => {
    await store(LAYLA, 'support:a');
    const id = (await as(LAYLA, (ctx) => feed.list(ctx))).rows[0]?.id ?? '';
    await as(LAYLA, (ctx) => feed.clear(ctx, id));
    await store(LAYLA, 'support:a');
    await as(LAYLA, (ctx) => feed.undoClear(ctx, id));
    expect((await as(LAYLA, (ctx) => feed.list(ctx))).rows).toMatchObject([{ count: 2 }]);
  });

  // AIV-P2-180, the 403. SAFETY: mutation check: dropped the userId condition from the row a write finds
  // (`store.find`, the clear action's recipient filter) -> this test failed
  it("a crafted write to another member's row is refused and changes nothing", async () => {
    await store(LAYLA, 'support:a');
    const id = (await as(LAYLA, (ctx) => feed.list(ctx))).rows[0]?.id ?? '';
    for (const write of [feed.clear, feed.undoClear, feed.markSeen])
      for (const user of [HUDA, AYESHA])
        await expect(as(user, (ctx) => write(ctx, id))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(as(LAYLA, (ctx) => feed.clear(ctx, 'not-an-id'))).rejects.toBeInstanceOf(ForbiddenError);
    const [row] = await admin.execute(sql`select seen_at, cleared_at from notifications.notification where id = ${id}`);
    expect(row).toEqual({ seen_at: null, cleared_at: null });
  });

  it('is deleted 90 days after its last change', async () => {
    await store(LAYLA, 'support:old', new Date(clock.getTime() - 91 * 86_400_000));
    await store(LAYLA, 'support:new', new Date(clock.getTime() - 89 * 86_400_000));
    await createNotificationPurge({ db: app, workspaceIds: async () => [ws], now })();
    const left = await admin.execute<{ group_key: string }>(sql`select group_key from notifications.notification`);
    expect([...left]).toEqual([{ group_key: 'support:new' }]);
  });
});

describe('Scenario: Grants and workspaces are honoured', () => {
  it('Huda has nothing about another job, and a removed grant hides the older notification', async () => {
    for (const job of [falcon, elsewhere])
      await withWorkspace(app, ws, (tx) =>
        storeNotification(
          { tx, workspaceId: ws },
          { userIds: [HUDA], subject: 'support_reply', groupKey: `support:${job}`, jobId: job, at: clock },
        ),
      );
    // Stored for her by mistake, the other job's is still never read.
    const jobsSeen = async () => (await as(HUDA, (ctx) => feed.list(ctx))).rows.map((r) => r.jobId);
    expect(await jobsSeen()).toEqual([falcon]);
    const id = (await as(HUDA, (ctx) => feed.list(ctx))).rows[0]?.id ?? '';
    await admin.execute(sql`delete from workspaces.job_grant where user_id = ${HUDA}`);
    try {
      // SAFETY: mutation check: replaced `seen.keys()` with `ids` in `scopeOf` -> this test failed
      expect(await jobsSeen()).toEqual([]);
      expect(await as(HUDA, (ctx) => feed.count(ctx))).toBe(0);
      await expect(as(HUDA, (ctx) => feed.clear(ctx, id))).rejects.toBeInstanceOf(ForbiddenError);
    } finally {
      await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, client_id, granted_by)
        values (${randomUUID()}, ${ws}, ${HUDA}, ${client}, ${AYESHA})`);
    }
  });

  // SAFETY: mutation check: dropped `notification_tenant_isolation` in the migration, and separately disabled row-level
  // security on the table -> this test failed each time
  it('a read inside another workspace with no filter returns no row', async () => {
    await send(ApplicationReceivedV1, await arrival());
    expect(await readAll(ws)).toHaveLength(2);
    expect(await readAll(other)).toEqual([]);
  });
});

describe('Scenario: Erasure and no email', () => {
  it('stores with sending off, and erasing her removes every row holding her id', async () => {
    await send(ApplicationReceivedV1, await arrival(falcon, SARA));
    await send(ApplicationReceivedV1, await arrival(elsewhere));
    expect((await rows('cv_received')).filter((r) => r.candidate_id === SARA)).toHaveLength(2);
    const [queued] = await admin.execute<{ messages: number }>(
      sql`select count(*)::int as messages from notifications.message`,
    );
    expect(queued?.messages).toBe(0);
    await withWorkspace(app, ws, (tx) => personErasure.erase(tx, ws, SARA));
    const left = await rows('cv_received');
    expect(left.map((r) => r.job_id)).toEqual([elsewhere, elsewhere]);
    const [all] = await admin.execute<{ text: string }>(
      sql`select coalesce(string_agg(n::text, ' '), '') as text from notifications.notification n`,
    );
    expect(all?.text).not.toContain(SARA);
  });
});

const bounce = async (template: 'evidence-request' | 'evidence-request-reminder', causedBy: string) =>
  send(EmailNotDeliveredV1, { messageId: randomUUID(), causedBy, template, status: 'bounced' });
const answer = async (candidate: string = randomUUID()) => {
  const requestId = await request({ candidate });
  await send(EvidenceRequestAnsweredV1, { requestId, candidateId: candidate, jobId: falcon });
  return requestId;
};
const listed = async (user: string) => (await as(user, (ctx) => feed.list(ctx))).rows;
/** The SQL statements the app's connections run during `fn`. */
async function statements(fn: () => Promise<unknown>) {
  const options = app.$client.options as { debug: unknown };
  const seen: string[] = [];
  options.debug = (_connection: number, query: string) => seen.push(query);
  try {
    await fn();
  } finally {
    options.debug = false;
  }
  return seen.length;
}

describe('What closing and counting must not lose', () => {
  // SAFETY: mutation check: passed `onDesk` true for the reminder -> this test failed
  it('a bounced reminder stays open: no desk task lists it', async () => {
    await bounce('evidence-request-reminder', await request({ status: 'sent' }));
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(1);
    expect(await listed(LAYLA)).toMatchObject([{ subject: 'candidate_email_not_delivered', closedAt: null }]);
  });

  // SAFETY: mutation check: dropped the `updated_at` condition from `unchanged` -> this test failed
  it('an event stored between the read and the closing keeps its row open', async () => {
    const requestId = await answer();
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${requestId}`);
    const evidence = createEvidence(workspaces, createAudit(app, now), now);
    const racing = createNotificationFeed({
      workspaces,
      jobs,
      interviews: createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, now, {
        applicationStages,
      } as never),
      evidence: {
        ...evidence,
        // The next proof arrives, and is committed, while the reading request still looks at what waits.
        listOpenRequestsForJobs: async (ctx, jobIds) => {
          const open = await evidence.listOpenRequestsForJobs(ctx, jobIds);
          clock = new Date(clock.getTime() + 1000);
          await answer();
          return open;
        },
      },
      now,
    });
    expect(await as(LAYLA, (ctx) => racing.count(ctx))).toBe(1);
    const [row] = await admin.execute(sql`select closed_at, count from notifications.notification
      where user_id = ${LAYLA}`);
    expect(row).toEqual({ closed_at: null, count: 2 });
  });

  // SAFETY: mutation check: compared `updated_at` without `date_trunc` -> this test failed
  it('closes a row whose stored time is finer than the one read', async () => {
    const requestId = await answer();
    await admin.execute(sql`update notifications.notification set updated_at = updated_at + interval '7 microseconds'`);
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${requestId}`);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(0);
  });

  // SAFETY: mutation check: removed the `setCount` call -> this test failed
  it('a count that waits on work says no more than still waits', async () => {
    const first = await answer();
    await answer();
    await answer();
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${first}`);
    expect(await listed(LAYLA)).toMatchObject([{ subject: 'proof_answered', count: 2 }]);
  });

  // SAFETY: mutation check: made `fresh` in `add` always false -> this test failed
  it("seen news starts again at the next event, with that event's person", async () => {
    for (let i = 0; i < 12; i++) await send(ApplicationReceivedV1, await arrival());
    await as(LAYLA, (ctx) => feed.markAllSeen(ctx));
    await send(ApplicationReceivedV1, await arrival(falcon, SARA));
    expect(await listed(LAYLA)).toMatchObject([{ count: 1, candidateId: SARA, seenAt: null }]);
    await send(ApplicationReceivedV1, await arrival());
    expect(await listed(LAYLA)).toMatchObject([{ count: 2, candidateId: null }]);
  });

  it('seen work that still waits keeps adding up', async () => {
    await answer();
    await as(LAYLA, (ctx) => feed.markAllSeen(ctx));
    await answer();
    expect(await listed(LAYLA)).toMatchObject([{ count: 2, seenAt: null }]);
  });

  // SAFETY: mutation check: kept `candidateId` in `mergeIntoOpen`, and separately always added the count -> this test failed
  it('undo into a newer row names nobody once it stands for two people, and does not recount seen news', async () => {
    await send(ApplicationReceivedV1, await arrival(falcon, SARA));
    const id = (await listed(LAYLA))[0]?.id ?? '';
    await as(LAYLA, (ctx) => feed.clear(ctx, id));
    await send(ApplicationReceivedV1, await arrival());
    await as(LAYLA, (ctx) => feed.undoClear(ctx, id));
    const [joined] = await listed(LAYLA);
    expect(joined).toMatchObject({ count: 2, candidateId: null });
    await as(LAYLA, async (ctx) => {
      await feed.markAllSeen(ctx);
      await feed.clear(ctx, joined?.id ?? '');
    });
    await forgetArrivals();
    await send(ApplicationReceivedV1, await arrival(falcon, SARA));
    await as(LAYLA, (ctx) => feed.undoClear(ctx, joined?.id ?? ''));
    expect(await listed(LAYLA)).toMatchObject([{ count: 1, candidateId: SARA }]);
  });

  // SAFETY: mutation check: dropped `waiting` from `openWaiting` -> this test failed
  it('counting reads nothing else when no open row waits', async () => {
    await send(ApplicationReceivedV1, await arrival());
    const requestId = await answer();
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${requestId}`);
    await as(LAYLA, (ctx) => feed.count(ctx));
    // One open "good to know" row and one closed row: the one read of waiting rows, with no job grant or module read.
    await as(LAYLA, async (ctx) => expect(await statements(() => feed.count(ctx))).toBe(1));
  });

  // SAFETY: mutation check: stored without `once` in the sweep -> this test failed
  it('two sweeps at once tell an interviewer once', async () => {
    await interview(LINA, clock);
    clock = new Date(clock.getTime() + 3_600_000);
    // Both pass "not told yet" before either writes, as two worker revisions would.
    let arrived = 0;
    const both = Promise.withResolvers<void>();
    const run = () =>
      createScorecardDueSweep({
        db: app,
        reads: {
          recruiters: recruitersAsSystem,
          job: readJobAsSystem,
          canSee: async (...args) => {
            if (++arrived === 2) both.resolve();
            await both.promise;
            return canSeeJobAsSystem(...args);
          },
        },
        due: readDueScorecardsAsSystem,
        workspaceIds: async () => [ws],
        now,
      })();
    await Promise.all([run(), run()]);
    expect(await told('scorecard_due')).toEqual([[LINA, 'needs_you', 1, falcon]]);
  });

  // SAFETY: mutation check: dropped `canSee` from `recipientsOf` -> this test failed
  it('a hiring owner named on a job without its grant is told nothing', async () => {
    await admin.execute(sql`update jobs.job set hiring_owner_user_id = ${HUDA} where id = ${elsewhere}`);
    try {
      await send(RubricSubmittedV1, { jobId: elsewhere, rubricVersionId: randomUUID() });
      expect(await rows('guide_to_approve')).toEqual([]);
    } finally {
      await admin.execute(sql`update jobs.job set hiring_owner_user_id = null where id = ${elsewhere}`);
    }
  });
});

// AIV-P2-182, AIV-P2-183: each member's choices, and the email for what they have not seen. The member emails of the
// app go through `queueMemberEmail`; the worker's sweep is wired here as apps/backend/worker wires it.
const KEY = Buffer.alloc(32, 7).toString('base64');
const ORIGIN = 'https://credalent.example';
/** A Gulf wall-clock time; 2026-11-16 is a Monday. */
const gulf = (day: number, time: string) => new Date(`2026-11-${day}T${time}:00+04:00`);

/** The sealed row, opened as the send handler opens it (modules/notifications/src/infrastructure/seal.ts). */
function unseal(sealed: string) {
  const [, iv = '', tag = '', body = ''] = sealed.split('.');
  const key = Buffer.from(
    hkdfSync('sha256', Buffer.from(KEY, 'base64'), Buffer.alloc(0), 'aivera notifications seal v1', 32),
  );
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const text = Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(text) as { to: string; subject: string; text: string };
}

const messages = async () =>
  [
    ...(await admin.execute<{ template: string; caused_by: string; sealed: string; send_after: string | null }>(
      sql`select template, caused_by, sealed, send_after from notifications.message order by id`,
    )),
  ].map((m) => ({ template: m.template, causedBy: m.caused_by, sendAfter: m.send_after, ...unseal(m.sealed) }));

/** One waiting row for a member, as a handler stores it; its id. */
async function waitingFor(
  userId: string,
  subject: 'support_reply' | 'email_not_delivered' | 'proof_answered' | 'interview_booked' | 'data_correction',
  over: { job?: string; kind?: 'act_now'; ref?: string; candidate?: string } = {},
) {
  const ref = over.ref ?? randomUUID();
  await withWorkspace(app, ws, (tx) =>
    storeNotification(
      { tx, workspaceId: ws },
      {
        userIds: [userId],
        subject,
        ...(over.kind && { kind: over.kind }),
        groupKey: `${subject}:${ref}`,
        jobId: over.job ?? null,
        candidateId: over.candidate ?? null,
        refId: ref,
        at: clock,
      },
    ),
  );
  const [row] = await admin.execute<{ id: string }>(
    sql`select id from notifications.notification where ref_id = ${ref} and user_id = ${userId}`,
  );
  return { id: row?.id ?? '', ref };
}

type SweepOver = { outbound?: boolean; summary?: boolean; timeZone?: () => Promise<string> };
const emailSweep = (over: SweepOver = {}) =>
  createNeedsYouSweep({
    db: app,
    outbound: over.outbound ?? true,
    summary: over.summary ?? true,
    origin: ORIGIN,
    synthetic: true,
    encryptionKey: KEY,
    workspaces,
    jobs,
    evidence: createEvidence(workspaces, createAudit(app, now), now),
    interviews: createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, now, {
      applicationStages,
    } as never),
    email: async (_tx, userId) => `${userId}@example.com`,
    workspaceName: workspaceNameAsSystem,
    timeZone: over.timeZone ?? (async () => 'Asia/Dubai'),
    workspaceIds: async () => [ws],
    now,
  })();

const DEFAULTS = { appOff: [], emailOff: ['candidates', 'news'] as const, quiet: true, digest: true };
const choose = (userId: string, over: Record<string, unknown>) =>
  as(userId, (ctx) => feed.saveChoices(ctx, { ...DEFAULTS, emailOff: [...DEFAULTS.emailOff], ...over }));
const chosen = (userId: string) => as(userId, (ctx) => feed.choices(ctx));

/** The choice rows a transaction of `workspaceId` reads with no filter. */
const choiceRows = (workspaceId: string) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute(sql`select 1 from notifications.choice`))]);

const emails = (summary = true) =>
  createNotifications({
    summary,
    encryptionKey: KEY,
    origin: ORIGIN,
    synthetic: true,
    now,
    timeZone: async () => 'Asia/Dubai',
  });
const answerEmail = (requestId: string) => ({
  template: 'evidence-request-answered' as const,
  to: 'layla.haddad@example.com',
  causedBy: requestId,
  jobId: falcon,
  sender: { name: 'Layla Haddad', shortName: 'Layla', email: 'layla.haddad@example.com', workspace: 'Gulf Talent' },
  data: { jobTitle: 'Staff Backend Engineer', link: `${ORIGIN}/app/jobs/${falcon}` },
});
const GUIDE = [60, 40].map((weightPercent, i) => ({
  name: `Competency ${i + 1}`,
  evidenceExpected: 'A repository',
  weightPercent,
  levelNeeded: 4,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
}));
const COMPETENCIES = [{ name: 'Retrieval and evaluation', weightPercent: 100, levelNeeded: 3 }];
const booked = (causedBy: string) => ({
  jobId: falcon,
  template: 'interview-scheduled' as const,
  to: 'lina.interviewer@example.com',
  causedBy,
  sender: { name: 'Layla Haddad', shortName: 'Layla', email: 'layla.haddad@example.com', workspace: 'Gulf Talent' },
  data: {
    interviewId: randomUUID(),
    jobTitle: 'Staff Backend Engineer',
    round: 1,
    roundName: null,
    scheduledAt: gulf(20, '11:00'),
    bookedAt: clock,
    link: `${ORIGIN}/app/interviews`,
    sequence: 0,
  },
});
const queueFor = (causedBy: string, latest?: Date) =>
  withWorkspace(app, ws, (tx) =>
    emails().queueMemberEmail({ tx, workspaceId: ws }, LINA, { ...booked(causedBy), ...(latest && { latest }) }),
  );

/** The answer's own email, queued as the portal does, then the event the worker makes a row of. */
async function answeredWithItsEmail(summary: boolean) {
  const candidate = randomUUID();
  const requestId = await request({ candidate });
  await withWorkspace(app, ws, (tx) =>
    emails(summary).queueMemberEmail({ tx, workspaceId: ws }, LAYLA, answerEmail(requestId)),
  );
  await send(EvidenceRequestAnsweredV1, { requestId, candidateId: candidate, jobId: falcon });
}
const needsYou = async () => (await messages()).filter((m) => m.template === 'needs-you');

/** Hands the queued email to the worker's send handler, as the queue would. */
async function deliverEmail(messageId: string) {
  const sent: string[] = [];
  const handler = createEmailHandler({
    encryptionKey: KEY,
    recheck: recheckReads,
    now,
    acs: {
      endpoint: 'https://acs-aivera-dev.communication.azure.com',
      senderAddress: 'DoNotReply@credalent.example',
      token: async () => 'test-token',
      fetch: async () => {
        sent.push(messageId);
        return Response.json({ id: `acs-${messageId}`, status: 'Running' }, { status: 202 });
      },
    },
  });
  const consumer = createConsumer({ db: app, queue: 'notifications', handlers: [handler as Handler<unknown>], now });
  await consumer.handle({
    body: newEnvelope(EmailQueuedV1, { workspaceId: ws, payload: { messageId }, occurredAt: clock }),
    deliveryCount: 1,
    complete: async () => {},
    abandon: async () => {},
    deadLetter: async () => {},
  });
  return sent.length;
}
const heldFor = async (userId: string) => {
  clock = gulf(17, '20:00');
  const causedBy = randomUUID();
  await withWorkspace(app, ws, (tx) => emails().queueMemberEmail({ tx, workspaceId: ws }, userId, booked(causedBy)));
  clock = gulf(18, '09:00');
  const [row] = await admin.execute<{ id: string }>(
    sql`select id from notifications.message where caused_by = ${causedBy}`,
  );
  return row?.id ?? '';
};
const statusOf = async (id: string) =>
  (await admin.execute<{ status: string }>(sql`select status from notifications.message where id = ${id}`))[0]?.status;

describe('Feature: Choose how Credalent tells me (AIV-P2-182)', () => {
  it('a choice is the member’s own: saved once however often, and a colleague’s is unchanged', async () => {
    expect(await chosen(LAYLA)).toEqual(DEFAULTS);
    await choose(LAYLA, { emailOff: ['candidates', 'news', 'interviews'] });
    await choose(LAYLA, { emailOff: ['candidates', 'news', 'interviews'] });
    expect((await chosen(LAYLA)).emailOff).toEqual(['candidates', 'news', 'interviews']);
    expect(await chosen(AYESHA)).toEqual(DEFAULTS);
    expect([...(await admin.execute(sql`select user_id from notifications.choice`))]).toEqual([{ user_id: LAYLA }]);
  });

  it('a read inside another workspace with no filter returns no choice (RLS)', async () => {
    await choose(LAYLA, { quiet: false });
    expect(await choiceRows(ws)).toHaveLength(1);
    expect(await choiceRows(other)).toHaveLength(0);
  });

  it('the database refuses turning "Sign-in and security" off', async () => {
    for (const column of ['app_off', 'email_off'])
      await expect(
        admin.execute(sql`insert into notifications.choice (workspace_id, user_id, app_off, email_off, quiet, digest,
          updated_at) values (${ws}, ${LAYLA}, ${column === 'app_off' ? sql`'{security}'` : sql`'{}'`},
          ${column === 'email_off' ? sql`'{security}'` : sql`'{}'`}, true, true, now())`),
      ).rejects.toThrow();
  });

  it('a subject turned off in the app is not shown or counted, and nothing else changes', async () => {
    await send(ApplicationReceivedV1, await arrival());
    await waitingFor(LAYLA, 'support_reply');
    await choose(LAYLA, { appOff: ['candidates', 'support'] });
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(0);
    expect((await as(LAYLA, (ctx) => feed.list(ctx))).rows).toEqual([]);
    expect(await told('cv_received')).toHaveLength(2);
    expect((await as(AYESHA, (ctx) => feed.list(ctx))).total).toBe(1);
  });
});

describe('Feature: Email what needs me when I have not seen it (AIV-P2-183)', () => {
  it('unseen by the morning: one email at 09:00 with one button to the exact place, and only once', async () => {
    clock = gulf(17, '15:00');
    const { id, ref } = await waitingFor(LAYLA, 'support_reply');
    clock = gulf(18, '08:59');
    expect(await emailSweep()).toEqual({ queued: 0, failed: 0 });
    clock = gulf(18, '09:00');
    expect(await emailSweep()).toEqual({ queued: 1, failed: 0 });
    expect(await emailSweep()).toEqual({ queued: 0, failed: 0 });
    const [email, ...more] = await messages();
    expect(more).toEqual([]);
    expect(email).toMatchObject({
      template: 'needs-you',
      causedBy: (await admin.execute(sql`select telling_id from notifications.notification where id = ${id}`))[0]?.[
        'telling_id'
      ],
      to: `${LAYLA}@example.com`,
      subject: 'Support replied to you',
    });
    expect(email?.text).toContain(`${ORIGIN}/app/help/${ref}`);
  });

  it("a candidate's correction request emails the admin, naming nobody (AIV-P5-061)", async () => {
    clock = gulf(17, '15:00');
    await waitingFor(AYESHA, 'data_correction');
    clock = gulf(18, '09:00');
    expect(await emailSweep()).toEqual({ queued: 1, failed: 0 });
    const [email] = await messages();
    expect(email).toMatchObject({ template: 'needs-you', to: `${AYESHA}@example.com` });
    expect(email?.text).toContain('A candidate’s correction request is waiting');
    expect(email?.text).toContain(`${ORIGIN}/app/settings/data-requests`);
  });

  it('seen, cleared or done elsewhere before 09:00: no email', async () => {
    const seen = await waitingFor(LAYLA, 'support_reply');
    const cleared = await waitingFor(LAYLA, 'support_reply');
    // Her evidence request is closed: nothing waits on the proof.
    await request({ candidate: SARA, status: 'closed' });
    await waitingFor(LAYLA, 'proof_answered', { job: falcon, candidate: SARA });
    await as(LAYLA, (ctx) => feed.markSeen(ctx, seen.id));
    await as(LAYLA, (ctx) => feed.clear(ctx, cleared.id));
    clock = gulf(17, '09:00');
    expect(await emailSweep()).toEqual({ queued: 0, failed: 0 });
    expect(await messages()).toEqual([]);
  });

  it('an "act now" one is queued at once on a Saturday night', async () => {
    clock = gulf(21, '22:00');
    await waitingFor(LAYLA, 'support_reply', { kind: 'act_now' });
    expect((await emailSweep()).queued).toBe(1);
    expect((await messages())[0]?.sendAfter).toBeNull();
  });

  it('one summary a work day lists what waits, with no candidate id, name or score', async () => {
    await request({ candidate: SARA, status: 'sent', bounced: true });
    await waitingFor(LAYLA, 'email_not_delivered', { job: falcon, candidate: SARA });
    await waitingFor(LAYLA, 'support_reply');
    clock = gulf(17, '09:00');
    expect((await emailSweep()).queued).toBe(1);
    // Stored after this morning's summary: tomorrow's.
    clock = gulf(17, '10:00');
    await waitingFor(LAYLA, 'support_reply');
    clock = gulf(17, '11:00');
    expect((await emailSweep()).queued).toBe(0);
    clock = gulf(18, '09:00');
    expect((await emailSweep()).queued).toBe(1);
    const [first] = await messages();
    expect(first?.text).toContain('- An email may not have arrived');
    expect(first?.text).toContain('- Support replied to you');
    expect(first?.text).toContain(`${ORIGIN}/app/notifications`);
    expect(`${first?.subject}${first?.text}`).not.toMatch(new RegExp(`${SARA}|Sara`));
  });

  // SAFETY: mutation check: `!!r.ownEmailAt ||` removed from emailsDue, then `ownEmailed` left out of `record` -> this
  // test failed
  it('never twice: what its own email told is not told again, with the summary on, off, or switched on later', async () => {
    clock = gulf(17, '11:00');
    await choose(LAYLA, { digest: false });
    await answeredWithItsEmail(true);
    await choose(LAYLA, { digest: true });
    clock = gulf(18, '09:00');
    expect((await emailSweep()).queued).toBe(0);
    // The day the setting is switched on: sent alone while it was off, whatever the member chose.
    await admin.execute(sql`delete from notifications.notification`);
    await choose(LAYLA, { digest: true });
    await answeredWithItsEmail(false);
    clock = gulf(19, '09:00');
    expect((await emailSweep()).queued).toBe(0);
  });

  it('switching the summary off does not tell again what it told', async () => {
    clock = gulf(17, '11:00');
    await answer();
    clock = gulf(18, '09:00');
    expect((await emailSweep()).queued).toBe(1);
    await choose(LAYLA, { digest: false });
    expect((await emailSweep()).queued).toBe(0);
  });

  it('turning the summary off and on marks nothing told that was not', async () => {
    clock = gulf(17, '11:00');
    await answer();
    await choose(LAYLA, { digest: false });
    await choose(LAYLA, { digest: true });
    clock = gulf(18, '09:00');
    expect((await emailSweep()).queued).toBe(1);
  });

  // SAFETY: mutation check: `untold` replaced by `isNull(emailedAt)` in unsentMembers and markEmailed, `causedBy:
  // first.id` restored -> this test failed
  it('two answers on one job, two mornings: two emails', async () => {
    clock = gulf(17, '11:00');
    await answer();
    clock = gulf(18, '09:00');
    expect((await emailSweep()).queued).toBe(1);
    clock = gulf(18, '11:00');
    await answer();
    clock = gulf(19, '09:00');
    expect(await emailSweep()).toEqual({ queued: 1, failed: 0 });
    expect(await emailSweep()).toEqual({ queued: 0, failed: 0 });
    expect(await needsYou()).toHaveLength(2);
    expect(await rows('proof_answered')).toHaveLength(1);
  });

  it('an overdue scorecard reminder that was queued speaks for its row', async () => {
    const causedBy = randomUUID();
    const interviewId = randomUUID();
    await queueFor(causedBy);
    await withWorkspace(app, ws, (tx) =>
      storeNotification(
        { tx, workspaceId: ws },
        { userIds: [LINA], subject: 'scorecard_due', groupKey: 'due', jobId: falcon, refId: interviewId, at: clock },
      ),
    );
    await choose(LINA, { digest: false });
    await withWorkspace(app, ws, (tx) =>
      createReminderQueue({ encryptionKey: KEY, now }).queueReminder(
        { tx, workspaceId: ws },
        { causedBy, last: false, template: 'interview-scheduled', userId: LINA, jobId: falcon, refId: interviewId },
      ),
    );
    expect([
      ...(await admin.execute(sql`select own_email_at is not null as told from notifications.notification`)),
    ]).toEqual([{ told: true }]);
  });

  // SAFETY: mutation check: dropped the unique index `message_needs_you_key` -> this test failed
  it('two worker revisions sweeping at once queue one email', async () => {
    await waitingFor(LAYLA, 'support_reply');
    clock = gulf(17, '09:00');
    const both = Promise.withResolvers<void>();
    let arrived = 0;
    // Neither goes on until both have read the row as unsent.
    const timeZone = async () => {
      if (++arrived === 2) both.resolve();
      await both.promise;
      return 'Asia/Dubai';
    };
    const swept = await Promise.all([emailSweep({ timeZone }), emailSweep({ timeZone })]);
    expect(swept.map((s) => s.queued + s.failed).toSorted()).toEqual([0, 1]);
    expect(await messages()).toHaveLength(1);
  });

  it('with OUTBOUND off nothing is queued, and the bell is unaffected', async () => {
    await waitingFor(LAYLA, 'support_reply');
    clock = gulf(17, '09:00');
    expect(await emailSweep({ outbound: false })).toEqual({ queued: 0, failed: 0 });
    expect(await messages()).toEqual([]);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(1);
  });

  it('a candidate’s own rows are never swept into a member’s email', async () => {
    // The same id as a member on purpose: a candidate account's rows live in their own table and are never read here.
    await admin.execute(sql`insert into notifications.candidate_notification (id, account_id, key, subject, kind,
      version, updated_at) values (${randomUUID()}, ${LAYLA}, 'answer:x', 'answer', 'act_now', '', now())`);
    clock = gulf(17, '09:00');
    try {
      expect(await emailSweep()).toEqual({ queued: 0, failed: 0 });
      expect(await messages()).toEqual([]);
    } finally {
      await admin.execute(sql`delete from notifications.candidate_notification`);
    }
  });

  it('email off for the subject: nothing is queued, and the bell is unaffected', async () => {
    await choose(LAYLA, { emailOff: ['support'] });
    await waitingFor(LAYLA, 'support_reply');
    clock = gulf(17, '09:00');
    expect((await emailSweep()).queued).toBe(0);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(1);
  });

  it('a member whose job grant was removed, or who left, is emailed nothing', async () => {
    await waitingFor(HUDA, 'support_reply', { job: falcon });
    await waitingFor(LINA, 'support_reply', { job: falcon });
    await admin.execute(sql`delete from workspaces.job_grant where user_id = ${HUDA}`);
    await admin.execute(sql`update workspaces.member set status = 'removed' where user_id = ${LINA}`);
    clock = gulf(17, '09:00');
    try {
      expect(await emailSweep()).toEqual({ queued: 0, failed: 0 });
      expect(await messages()).toEqual([]);
    } finally {
      await admin.execute(sql`update workspaces.member set status = 'active' where user_id = ${LINA}`);
      await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, client_id, granted_by)
        values (${randomUUID()}, ${ws}, ${HUDA}, ${client}, ${AYESHA})`);
    }
  });

  // SAFETY: mutation check: `if (!when) return false` removed -> "a member email follows their choices" failed
  it('a member email follows their choices: held in quiet time, never past the interview, none when off', async () => {
    clock = gulf(17, '20:00');
    expect(await queueFor(randomUUID())).toBe(true);
    expect(await queueFor(randomUUID(), gulf(18, '07:00'))).toBe(true);
    expect((await messages()).map((m) => m.sendAfter && new Date(m.sendAfter))).toEqual([gulf(18, '09:00'), null]);
    await choose(LINA, { emailOff: ['interviews'] });
    expect(await queueFor(randomUUID())).toBe(false);
    expect(await messages()).toHaveLength(2);
  });

  it('an overdue scorecard reminder is left to the summary, and goes alone without it', async () => {
    const causedBy = randomUUID();
    await queueFor(causedBy);
    const remind = () =>
      withWorkspace(app, ws, (tx) =>
        createReminderQueue({ encryptionKey: KEY, now, summary: true }).queueReminder(
          { tx, workspaceId: ws },
          { causedBy, last: false, template: 'interview-scheduled', userId: LINA },
        ),
      );
    expect(await remind()).toBeNull();
    await choose(LINA, { digest: false });
    expect(await remind()).toEqual({ messageId: expect.any(String) });
  });
});

describe('Feature: A member email goes as they chose, checked again when it goes (AIV-P2-182)', () => {
  // SAFETY: mutation check: `inForce` made to return the choices unchanged -> this test failed
  it('without NEEDS_YOU_SUMMARY, the default choices still queue all four emails, and no summary goes', async () => {
    clock = gulf(17, '11:00');
    const jobId = falcon;
    const sender = booked(randomUUID()).sender;
    const link = `${ORIGIN}/app/jobs/${jobId}`;
    const queue = <T extends MemberTemplate>(input: QueueEmailInput<T> & { jobId: string }) =>
      withWorkspace(app, ws, (tx) => emails(false).queueMemberEmail({ tx, workspaceId: ws }, LAYLA, input));
    const common = () => ({ to: 'layla.haddad@example.com', causedBy: randomUUID(), jobId, sender });
    expect(await queue(answerEmail(randomUUID()))).toBe(true);
    const title = 'Staff Backend Engineer';
    expect(
      await queue({
        ...common(),
        template: 'rubric-approval',
        data: { jobTitle: title, version: 1, competencies: COMPETENCIES, changes: null, link },
      }),
    ).toBe(true);
    expect(
      await queue({
        ...common(),
        template: 'rubric-approved',
        data: { jobTitle: title, version: 1, approvedAt: clock, link },
      }),
    ).toBe(true);
    const causedBy = randomUUID();
    await queueFor(causedBy);
    expect(
      await withWorkspace(app, ws, (tx) =>
        createReminderQueue({ encryptionKey: KEY, now }).queueReminder(
          { tx, workspaceId: ws },
          { causedBy, last: false, template: 'interview-scheduled', userId: LINA, jobId },
        ),
      ),
    ).not.toBeNull();
    await answer();
    clock = gulf(18, '09:00');
    await emailSweep({ summary: false });
    expect((await messages()).filter((m) => m.text.includes(`${ORIGIN}/app/notifications`))).toEqual([]);
  });

  // SAFETY: mutation check: `memberStillWants` removed from the send handler -> this test failed
  it('a held email is not sent to someone who left, lost the job or turned its subject off', async () => {
    const kept = await heldFor(LINA);
    expect(await deliverEmail(kept)).toBe(1);
    const changes = [
      [
        () => admin.execute(sql`update workspaces.member set status = 'removed' where user_id = ${LINA}`),
        () => admin.execute(sql`update workspaces.member set status = 'active' where user_id = ${LINA}`),
      ],
      [
        () => admin.execute(sql`delete from workspaces.job_grant where user_id = ${LINA}`),
        () =>
          admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
          values (${randomUUID()}, ${ws}, ${LINA}, ${falcon}, ${AYESHA})`),
      ],
      [() => choose(LINA, { emailOff: ['interviews'] }), () => admin.execute(sql`delete from notifications.choice`)],
    ] as const;
    for (const [change, undo] of changes) {
      const id = await heldFor(LINA);
      await change();
      try {
        expect(await deliverEmail(id), String(change)).toBe(0);
        expect(await statusOf(id)).toBe('cancelled');
      } finally {
        await undo();
      }
    }
  });

  // SAFETY: mutation check: `- SOON_MS` removed -> this test failed
  it('is sent at once where the interview starts before, or soon after, the hold ends', async () => {
    clock = gulf(17, '20:00');
    await queueFor(randomUUID(), gulf(18, '12:00'));
    await queueFor(randomUUID(), gulf(18, '14:00'));
    expect((await messages()).map((m) => m.sendAfter && new Date(m.sendAfter))).toEqual([null, gulf(18, '09:00')]);
  });

  // SAFETY: mutation check: `&& !row.memberId` removed from the returned-email handler -> this test failed
  it('a member email that bounces tells no recruiter, though it names its job', async () => {
    clock = gulf(17, '11:00');
    await queueFor(randomUUID());
    const [row] = await admin.execute<{ id: string; caused_by: string }>(
      sql`select id, caused_by from notifications.message`,
    );
    await send(EmailNotDeliveredV1, {
      messageId: row?.id ?? '',
      causedBy: row?.caused_by ?? '',
      template: 'interview-scheduled',
      status: 'bounced',
    });
    expect(await rows('candidate_email_not_delivered')).toEqual([]);
  });

  // SAFETY: mutation check: `gte(message.createdAt, cause.occurredAt)` removed from `record` -> this test failed
  it('a guide sent again after a return is not marked as told by the first send’s email', async () => {
    clock = gulf(17, '11:00');
    const version = await as(LAYLA, (ctx) =>
      jobs.saveRubric(ctx, falcon, { successStatement: 'Ships.', competencies: GUIDE }),
    );
    /** Sends the guide as the web action does: the event and then the approval email, in one go. */
    const sendGuide = async (summary: boolean) => {
      await as(LAYLA, (ctx) => jobs.submitRubric(ctx, version.id));
      const queued = await withWorkspace(app, ws, (tx) =>
        emails(summary).queueMemberEmail({ tx, workspaceId: ws }, HUDA, {
          template: 'rubric-approval',
          to: 'huda.client@example.com',
          causedBy: version.id,
          jobId: falcon,
          sender: booked(randomUUID()).sender,
          data: {
            jobTitle: 'Staff Backend Engineer',
            version: version.version,
            competencies: COMPETENCIES,
            changes: null,
            link: `${ORIGIN}/app/jobs/${falcon}`,
          },
        }),
      );
      await send(RubricSubmittedV1, { jobId: falcon, rubricVersionId: version.id });
      return queued;
    };
    expect(await sendGuide(false)).toBe(true);
    await as(HUDA, (ctx) => jobs.returnRubric(ctx, version.id, 'Synthetic: one more.'));
    clock = gulf(17, '15:00');
    expect(await sendGuide(true)).toBe(false);
    clock = gulf(18, '09:00');
    expect((await emailSweep()).queued).toBe(1);
    expect((await messages()).filter((m) => m.template === 'needs-you').map((m) => m.to)).toEqual([
      `${HUDA}@example.com`,
    ]);
  });

  // SAFETY: mutation check: `if (gone && !template)` made `if (gone)` in cancelQueued -> this test failed
  it('a held email is taken back though an earlier one for the same cause went', async () => {
    clock = gulf(17, '20:00');
    const causedBy = randomUUID();
    await queueFor(causedBy);
    await admin.execute(sql`update notifications.message set status = 'sent'`);
    await queueFor(causedBy);
    const taken = await withWorkspace(app, ws, (tx) =>
      emails().cancelQueued({ tx, workspaceId: ws }, causedBy, 'interview-scheduled'),
    );
    expect(taken).toBe(false);
    expect(
      [...(await admin.execute<{ status: string }>(sql`select status from notifications.message order by status`))].map(
        (r) => r.status,
      ),
    ).toEqual(['cancelled', 'sent']);
  });

  // SAFETY: mutation check: `requestWaits` check removed, then the `seen` read removed -> this test failed each time
  it('a held "a proof is in" email is not sent once the proof was reviewed or read of', async () => {
    const held = async () => {
      clock = gulf(17, '20:00');
      await admin.execute(sql`delete from notifications.notification`);
      const candidate = randomUUID();
      const requestId = await request({ candidate });
      await withWorkspace(app, ws, (tx) =>
        emails(false).queueMemberEmail({ tx, workspaceId: ws }, LAYLA, answerEmail(requestId)),
      );
      await send(EvidenceRequestAnsweredV1, { requestId, candidateId: candidate, jobId: falcon });
      const [row] = await admin.execute<{ id: string }>(
        sql`select id from notifications.message where caused_by = ${requestId}`,
      );
      return { requestId, id: row?.id ?? '' };
    };
    const morning = gulf(18, '09:00');

    const waiting = await held();
    clock = morning;
    expect(await deliverEmail(waiting.id)).toBe(1);

    const reviewed = await held();
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${reviewed.requestId}`);
    clock = morning;
    expect(await deliverEmail(reviewed.id)).toBe(0);

    const read = await held();
    const [row] = await admin.execute<{ id: string }>(sql`select id from notifications.notification
      where user_id = ${LAYLA} and subject = 'proof_answered'`);
    await as(LAYLA, (ctx) => feed.markSeen(ctx, row?.id ?? ''));
    clock = morning;
    expect(await deliverEmail(read.id)).toBe(0);
  });

  // SAFETY: mutation check: `isNull(notification.clearedAt)` removed from the seen check -> this test failed
  it('a proof email still goes when what was read and cleared was about an earlier answer', async () => {
    clock = gulf(17, '20:00');
    await answer();
    const candidate = randomUUID();
    const requestId = await request({ candidate });
    await withWorkspace(app, ws, (tx) =>
      emails(false).queueMemberEmail({ tx, workspaceId: ws }, LAYLA, answerEmail(requestId)),
    );
    // Read and cleared before the second answer's event is relayed: it starts a row of its own.
    const [row] = await admin.execute<{ id: string }>(sql`select id from notifications.notification
      where user_id = ${LAYLA} and subject = 'proof_answered'`);
    await as(LAYLA, (ctx) => feed.markSeen(ctx, row?.id ?? ''));
    await as(LAYLA, (ctx) => feed.clear(ctx, row?.id ?? ''));
    await send(EvidenceRequestAnsweredV1, { requestId, candidateId: candidate, jobId: falcon });
    const [queued] = await admin.execute<{ id: string }>(
      sql`select id from notifications.message where caused_by = ${requestId}`,
    );
    clock = gulf(18, '09:00');
    expect(await deliverEmail(queued?.id ?? '')).toBe(1);
  });
});

/** The job's newest RubricSubmitted.v1 as the relay would hand it to the worker. */
async function relay(jobId: string) {
  const [event] = await admin.execute<{ payload: { jobId: string; rubricVersionId: string }; at: string }>(
    sql`select payload, occurred_at as at from jobs.outbox where type = ${RubricSubmittedV1.type}
      and payload->>'jobId' = ${jobId} order by occurred_at desc limit 1`,
  );
  if (!event) return;
  const envelope = newEnvelope(RubricSubmittedV1, {
    workspaceId: ws,
    payload: event.payload,
    occurredAt: new Date(event.at),
  });
  expect(await deliver(envelope)).toEqual(['complete']);
}

/** A job of its own with a guide waiting, its first owner (if any) already told. */
async function waitingGuide(owner: string | null) {
  const { id: jobId } = await as(AYESHA, (ctx) =>
    jobs.createJob(ctx, {
      title: `Platform Engineer ${randomUUID().slice(0, 8)}`,
      jobType: 'software_engineering',
      description: 'Synthetic.',
      synthetic: true,
    }),
  );
  if (owner) {
    await admin.execute(
      sql`update jobs.job set client_id = ${client}, hiring_owner_user_id = ${owner} where id = ${jobId}`,
    );
  }
  const version = await as(LAYLA, (ctx) =>
    jobs.saveRubric(ctx, jobId, { successStatement: 'Ships.', competencies: GUIDE }),
  );
  await as(LAYLA, (ctx) => jobs.submitRubric(ctx, version.id));
  if (owner) await relay(jobId);
  await admin.execute(sql`delete from jobs.outbox`);
  return { jobId, version };
}

describe('Feature: A new hiring owner is told a guide waits (AIV-P2-179)', () => {
  const NOUR = '0190d4a2-0000-7000-8000-0000000017a5';

  beforeAll(async () => {
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${ws}, ${NOUR}, 'hiring_owner', 'active')`);
  });

  /** The approval email the web app queues in the same transaction. */
  const ownEmail = (ctx: WorkspaceContext, summary: boolean, jobId: string, versionId: string) =>
    emails(summary).queueMemberEmail({ tx: ctx.tx, workspaceId: ws }, NOUR, {
      template: 'rubric-approval',
      to: `${NOUR}@example.com`,
      causedBy: versionId,
      jobId,
      sender: booked(randomUUID()).sender,
      data: {
        jobTitle: 'Platform Engineer',
        version: 1,
        competencies: COMPETENCIES,
        changes: null,
        link: `${ORIGIN}/app/jobs/${jobId}`,
      },
    });
  async function toldOnce(summary: boolean) {
    expect(await as(NOUR, (ctx) => feed.count(ctx))).toBe(1);
    clock = gulf(18, '09:00');
    await emailSweep({ summary });
    const got = (await messages()).filter((m) => m.to === `${NOUR}@example.com`);
    expect(got.map((m) => m.template)).toEqual([summary ? 'needs-you' : 'rubric-approval']);
  }

  // SAFETY: mutation check: `tellGuideWaits` removed from changeHiringOwner -> this test failed
  it.each([true, false])('on an admin’s change of owner (summary %s): one bell row and one email', async (summary) => {
    clock = gulf(17, '11:00');
    const { jobId, version } = await waitingGuide(HUDA);
    expect(await as(HUDA, (ctx) => feed.count(ctx))).toBe(1);
    clock = gulf(17, '11:05');
    await as(AYESHA, (ctx) =>
      jobs.changeHiringOwner(ctx, jobId, NOUR, {
        alongside: async () => void (await ownEmail(ctx, summary, jobId, version.id)),
      }),
    );
    await relay(jobId);
    // The owner before her is no longer asked.
    expect(await as(HUDA, (ctx) => feed.count(ctx))).toBe(0);
    await toldOnce(summary);
  });

  // SAFETY: mutation check: `tellGuideWaits` removed from assignInvitedOwner -> this test failed
  it.each([true, false])('on an accepted invitation (summary %s): one bell row and one email', async (summary) => {
    clock = gulf(17, '11:00');
    const { jobId, version } = await waitingGuide(null);
    await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
      values (${randomUUID()}, ${ws}, ${NOUR}, ${jobId}, ${AYESHA})`);
    clock = gulf(17, '11:05');
    await as(NOUR, async (ctx) => {
      expect(await jobs.assignInvitedOwner(ctx, jobId, { invitationId: randomUUID(), invitedBy: AYESHA })).toBe(true);
      await ownEmail(ctx, summary, jobId, version.id);
    });
    await relay(jobId);
    await toldOnce(summary);
  });
});

// AIV-P2-190 to AIV-P2-192: the operator's messages and rules, the fan-out as the worker wires it.
const PIA = '0190d4a2-0000-7000-8000-0000000017f1'; // operator

const message = (over: Partial<ComposeInput> = {}): ComposeInput => ({
  roles: ['admin', 'recruiter', 'hiring_owner'],
  scope: 'all',
  problemId: null,
  workspaceIds: [],
  service: true,
  kind: 'good_to_know',
  title: 'Interviews move to a new page',
  body: 'Your interviews are on the Interviews page from Sunday.',
  button: 'Open interviews',
  target: 'interviews',
  at: null,
  ...over,
});

const messageReads = () => ({
  workspaceIds: async () => [ws, other].toSorted(),
  inWorkspace: <T>(workspaceId: string, work: Parameters<typeof withWorkspace<T>>[2]) =>
    withWorkspace(app, workspaceId, work),
  members: membersByRoleAsSystem,
  problemWorkspaces: async () => [other],
});
const operator = () => createMessageConsole({ db: app, audit: createAudit(app, now), reads: messageReads(), now });
const fanOut = (reads = messageReads()) => createMessageSweep({ db: app, reads, now })();
const told2 = async () =>
  [
    ...(await admin.execute<{ workspace_id: string; user_id: string }>(
      sql`select workspace_id, user_id from notifications.notification where subject = 'operator_message'`,
    )),
  ].length;
const recipientCount = async () =>
  [...(await admin.execute(sql`select 1 from notifications.broadcast_recipient`))].length;

/** Waits until another connection is queued behind a row lock. */
async function blocked() {
  for (let tries = 0; tries < 200; tries++) {
    const [row] = await admin.execute<{ n: number }>(sql`select count(*)::int as n from pg_locks where not granted`);
    if (row?.n) return;
    await admin.execute(sql`select pg_sleep(0.05)`);
  }
  throw new Error('nothing waits for the lock');
}

/** A message already going to `roles`, as no page can write one yet. */
const startedFor = (roles: string) =>
  admin.execute<{ id: string }>(sql`insert into notifications.broadcast (id, title, body, button, target, kind, roles,
      scope, workspace_ids, service, send_at, created_by, created_at, started_at, expected_count)
    values (gen_random_uuid(), 'News', 'Synthetic.', 'Open', 'notifications', 'good_to_know', ${roles}::text[], 'all',
      '{}', true, ${clock.toISOString()}, ${PIA}, ${clock.toISOString()}, ${clock.toISOString()}, 0)
    returning id`);

/** A stored message's facts for the 500 limit (AIV-P2-226). */
const limitRow = async (id: string) => {
  const b = await operator().messages.get(id);
  return b && { title: b.title, expected: b.expectedCount, agreed: b.secondPersonAgreed, held: b.heldAt !== null };
};
const user6 = (i: number) => `0190d4a2-0000-7000-8000-6${String(i).padStart(11, '0')}`;
const crowd = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: user6(i), role: 'recruiter' as const }));
const readsOf = (n: number) => ({ ...messageReads(), members: (async () => crowd(n)) as never });
const consoleOf = (n: number) =>
  createMessageConsole({ db: app, audit: createAudit(app, now), reads: readsOf(n), now });
const agreedBySecond = async () => {};
const unusable = async () => {
  throw new Error('Synthetic: request not usable');
};

describe('operator messages', () => {
  // Earlier tests add people to the first workspace, so how many there are is read, not assumed. Ayesha made both
  // workspaces; a message for admins reaches a workspace's owner too (AIV-P2-206, ADR-029 point 9).
  let people = 0;
  beforeEach(async () => {
    const [n] = await admin.execute<{ people: number }>(sql`select count(distinct user_id)::int as people
      from workspaces.member
      where status = 'active' and role in ('owner', 'admin', 'recruiter', 'hiring_owner')
        and workspace_id in (${ws}, ${other})`);
    people = n?.people ?? 0;
    await admin.execute(sql`delete from notifications.broadcast_recipient`);
    await admin.execute(sql`delete from notifications.broadcast`);
    await admin.execute(sql`delete from notifications.rule`);
    await admin.execute(sql`delete from notifications.wording`);
  });

  // AIV-P2-245. SAFETY: mutation check: made the list's `company` filter undefined -> this test failed
  it('a company’s messages: to everyone, to it by name, and a known problem’s once it was told', async () => {
    const create = (title: string, over: Parameters<typeof message>[0]) =>
      operator().messages.create(PIA, message({ title, ...over }));
    await create('To all', {});
    await create('To Ws', { scope: 'chosen', workspaceIds: [ws] });
    await create('To Other', { scope: 'chosen', workspaceIds: [other] });
    await create('Problem', { scope: 'problem', problemId: '0190d4a2-0000-7000-8000-00000000c001' });
    const titles = async (workspaceId: string) =>
      (await operator().messages.list({ workspaceId })).rows.map((r) => r.title).toSorted();
    expect(await titles(ws)).toEqual(['To Ws', 'To all']);
    // The problem hit the other company only: it is sent to it once delivered.
    expect(await titles(other)).toEqual(['To Other', 'To all']);
    await fanOut();
    expect(await titles(other)).toEqual(['Problem', 'To Other', 'To all']);
    expect(await titles(ws)).toEqual(['To Ws', 'To all']);
    expect((await operator().messages.list({ workspaceId: ws })).total).toBe(2);
    await expect(operator().messages.list({ workspaceId: 'ws' })).rejects.toThrow();
  });

  // SAFETY: mutation check: told every member instead of the ids the recipient insert returns -> this test failed
  it('tells each person once, of two workspaces too, after a crash halfway and a retry', async () => {
    const id = await operator().messages.create(PIA, message());
    const reads = messageReads();
    // The second workspace's work is done and then the worker dies before it commits.
    const crashing = {
      ...reads,
      inWorkspace: <T>(workspaceId: string, work: Parameters<typeof withWorkspace<T>>[2]) =>
        reads.inWorkspace(workspaceId, async (tx) => {
          const result = await work(tx);
          if (workspaceId === other && (await tx.execute(sql`select 1`))) throw new Error('Synthetic crash');
          return result;
        }),
    };
    const counted = await operator().messages.get(id);
    expect(counted?.expectedCount).toBe(people);
    expect(await fanOut(crashing)).toEqual({ sent: 0, failed: 1 });
    expect(await fanOut()).toEqual({ sent: 1, failed: 0 });
    expect(await fanOut()).toEqual({ sent: 0, failed: 0 });
    expect(await told2()).toBe(people);
    expect(await recipientCount()).toBe(people);
    expect((await operator().messages.get(id))?.sentCount).toBe(people);
    // Who was told goes with the notifications' own retention.
    await createNotificationPurge({
      db: app,
      workspaceIds: async () => [],
      now: () => new Date(clock.getTime() + 89 * 86_400_000),
    })();
    expect(await recipientCount()).toBe(people);
    await createNotificationPurge({
      db: app,
      workspaceIds: async () => [],
      now: () => new Date(clock.getTime() + 91 * 86_400_000),
    })();
    expect(await recipientCount()).toBe(0);
    expect(
      (await as(AYESHA, (ctx) => feed.list(ctx))).total + (await as(AYESHA, (ctx) => feed.list(ctx), other)).total,
    ).toBeGreaterThan(0);
    const { rows: shown } = await as(LAYLA, (ctx) => feed.list(ctx));
    expect(shown.map((r) => r.message?.title)).toEqual(['Interviews move to a new page']);
    // Roles, scope and numbers in the audit log, never the words.
    const [audited] = await admin.execute<{ after: Record<string, unknown> }>(
      sql`select after from audit.platform_entry where action = 'news.created' and subject_id = ${id}`,
    );
    expect(audited?.after).toMatchObject({
      audienceRoles: 'admin recruiter hiring_owner',
      audienceScope: 'all',
      serviceNews: true,
    });
    expect(JSON.stringify(audited)).not.toContain('Interviews move');
  });

  it('a failing workspace holds back neither the other workspaces nor the other messages', async () => {
    const first = await operator().messages.create(PIA, message());
    const reads = messageReads();
    const failing = {
      ...reads,
      members: (async (tx, workspaceId, roles) => {
        if (workspaceId === ws) throw new Error('Synthetic failure');
        return reads.members(tx, workspaceId, roles);
      }) as typeof reads.members,
    };
    // Counting for the limit fails too, for the first message only.
    expect(await fanOut(failing)).toEqual({ sent: 0, failed: 1 });
    const second = await operator().messages.create(PIA, message({ title: 'Second' }));
    let calls = 0;
    expect(
      await fanOut({
        ...reads,
        members: (async (tx, workspaceId, roles) => {
          if (workspaceId === ws && ++calls === 1) throw new Error('Synthetic failure');
          return reads.members(tx, workspaceId, roles);
        }) as typeof reads.members,
      }),
    ).toEqual({ sent: 1, failed: 1 });
    expect((await operator().messages.get(first))?.sentCount).toBeGreaterThan(0);
    expect(second).not.toBe(first);
  });

  // SAFETY: mutation check: returned false from heldBack -> this test failed
  it('a planned send that has grown past 500 is held, and says so', async () => {
    const at = { day: '2026-11-16', time: '12:00' };
    const id = await operator().messages.create(PIA, message({ at }));
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      select ${ws}, ('0190d4a2-0000-7000-8000-5' || lpad(n::text, 11, '0'))::uuid, 'recruiter', 'active'
      from generate_series(1, 501) as n`);
    try {
      clock = new Date('2026-11-16T08:00:00.000Z');
      expect(await fanOut()).toEqual({ sent: 0, failed: 0 });
      expect(await told2()).toBe(0);
      const { rows: planned } = await operator().messages.list({ filter: 'planned' });
      expect(planned.map((b) => [b.id, b.heldAt !== null])).toEqual([[id, true]]);
      await operator().messages.change(PIA, id, message({ roles: ['admin'] }));
      expect((await operator().messages.get(id))?.heldAt).toBeNull();
    } finally {
      await admin.execute(sql`delete from workspaces.member
        where user_id::text like '0190d4a2-0000-7000-8000-5%'`);
      clock = new Date('2026-11-16T06:00:00.000Z');
    }
  });

  // SAFETY: mutation check: removed the hold in deliver -> this test failed
  it('a workspace the count could not read cannot take it past 500', async () => {
    const id = await operator().messages.create(PIA, message({ roles: ['recruiter'] }));
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      select ${ws}, ('0190d4a2-0000-7000-8000-5' || lpad(n::text, 11, '0'))::uuid, 'recruiter', 'active'
      from generate_series(1, 501) as n`);
    try {
      const reads = messageReads();
      let calls = 0;
      const flaky = {
        ...reads,
        members: (async (tx, workspaceId, roles) => {
          if (workspaceId === ws && ++calls === 1) throw new Error('Synthetic failure');
          return reads.members(tx, workspaceId, roles);
        }) as typeof reads.members,
      };
      expect(await fanOut(flaky)).toEqual({ sent: 0, failed: 0 });
      expect(await told2()).toBe(0);
      const { rows: all, held } = await operator().messages.list();
      expect([held, all.map((b) => [b.id, b.heldAt !== null, b.finishedAt])]).toEqual([true, [[id, true, null]]]);
    } finally {
      await admin.execute(sql`delete from workspaces.member where user_id::text like '0190d4a2-0000-7000-8000-5%'`);
    }
  });

  // SAFETY: mutation check: removed the `sentCount > 0` refusal in change -> this test failed
  it('a message held part way cannot be changed, and is listed among the sent', async () => {
    const id = await operator().messages.create(PIA, message());
    await admin.execute(sql`update notifications.broadcast set held_at = ${clock.toISOString()}, sent_count = 2
      where id = ${id}`);
    await expect(operator().messages.change(PIA, id, message({ title: 'Other words' }))).rejects.toThrow('not_planned');
    expect((await operator().messages.get(id))?.title).toBe('Interviews move to a new page');
    const planned = await operator().messages.list({ filter: 'planned' });
    const sent = await operator().messages.list({ filter: 'sent' });
    expect([planned.total, sent.total, sent.stopped, sent.held]).toEqual([0, 1, true, false]);
  });

  // SAFETY: mutation check: removed the delivered-workspace return in deliver -> this test failed
  it('a retry tells no later joiner of a workspace already told', async () => {
    const id = await operator().messages.create(PIA, message());
    const reads = messageReads();
    await fanOut({
      ...reads,
      members: (async (tx, workspaceId, roles) => {
        if (workspaceId === other) throw new Error('Synthetic failure');
        return reads.members(tx, workspaceId, roles);
      }) as typeof reads.members,
    });
    const joiner = '0190d4a2-0000-7000-8000-0000000017a8';
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${ws}, ${joiner}, 'recruiter', 'active')`);
    try {
      expect(await fanOut()).toEqual({ sent: 1, failed: 0 });
      expect((await operator().messages.get(id))?.sentCount).toBe(people);
    } finally {
      await admin.execute(sql`delete from workspaces.member where user_id = ${joiner}`);
    }
  });

  // SAFETY: mutation check: removed the give-up update -> this test failed
  it('a message unfinished for 90 days is given up, never sent again, and only then forgets who was told', async () => {
    const id = await operator().messages.create(PIA, message());
    const reads = messageReads();
    const failing = {
      ...reads,
      members: (async (tx, workspaceId, roles) => {
        if (workspaceId === other) throw new Error('Synthetic failure');
        return reads.members(tx, workspaceId, roles);
      }) as typeof reads.members,
    };
    await fanOut(failing);
    const later = new Date(clock.getTime() + 91 * 86_400_000);
    const purge = () => createNotificationPurge({ db: app, workspaceIds: async () => [], now: () => later })();
    // Still going: who it has told is kept.
    await purge();
    expect(await recipientCount()).toBeGreaterThan(0);
    const start = clock;
    clock = later;
    try {
      expect(await fanOut()).toEqual({ sent: 0, failed: 0 });
      const found = await operator().messages.get(id);
      expect(found && messageStatus(found, clock)).toBe('gave_up');
      await purge();
      expect(await recipientCount()).toBe(0);
    } finally {
      clock = start;
    }
  });

  // SAFETY: mutation check: removed the `sendAt <= now` condition of the claim -> this test failed
  it('a message moved to later while the worker takes it stays planned', async () => {
    const id = await operator().messages.create(PIA, message());
    const holder = createDb(container.getConnectionUri(), { max: 1 });
    let swept: ReturnType<typeof fanOut> | undefined;
    try {
      await holder.transaction(async (tx) => {
        await tx.execute(sql`update notifications.broadcast set send_at = '2026-11-16T12:00:00Z' where id = ${id}`);
        swept = fanOut();
        await blocked();
      });
      expect(await swept).toEqual({ sent: 0, failed: 0 });
    } finally {
      await holder.$client.end();
    }
    expect(await told2()).toBe(0);
    expect((await operator().messages.list({ filter: 'planned' })).rows.map((b) => b.startedAt)).toEqual([null]);
  });

  // SAFETY: mutation check: removed the `not_planned` refusal in change -> this test failed
  it('a planned message can be changed until it goes, and only the new words are sent', async () => {
    const at = { day: '2026-11-16', time: '12:00' };
    const id = await operator().messages.create(PIA, message({ at }));
    expect(await fanOut()).toEqual({ sent: 0, failed: 0 });
    await operator().messages.change(PIA, id, message({ at, title: 'New words' }));
    clock = new Date('2026-11-16T08:00:00.000Z');
    await expect(operator().messages.change(PIA, id, message({ at }))).rejects.toThrow(BroadcastError);
    await fanOut();
    await expect(operator().messages.change(PIA, id, message())).rejects.toThrow('not_planned');
    const { rows: shown } = await as(LAYLA, (ctx) => feed.list(ctx));
    expect(shown.map((r) => r.message?.title)).toEqual(['New words']);
  });

  // SAFETY: mutation check: removed the `endedAt` return in deliver -> this test failed
  it('ending a message stops the rest of the fan-out and takes away what nobody has read', async () => {
    // Someone only the second workspace holds.
    const only = '0190d4a2-0000-7000-8000-0000000017a9';
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${other}, ${only}, 'recruiter', 'active')`);
    const id = await operator().messages.create(PIA, message({ kind: 'act_now' }));
    const reads = messageReads();
    let workspacesDone = 0;
    await fanOut({
      ...reads,
      inWorkspace: async (workspaceId, work) => {
        const result = await reads.inWorkspace(workspaceId, work);
        // The first workspace to be told, not the count before it.
        if ((await recipientCount()) && ++workspacesDone === 1) await operator().messages.end(PIA, id);
        return result;
      },
    });
    // Only the first workspace of the two was told.
    const reached = await admin.execute(
      sql`select distinct workspace_id from notifications.notification where subject = 'operator_message'`,
    );
    expect([...reached]).toHaveLength(1);
    expect((await as(AYESHA, (ctx) => feed.list(ctx))).rows).toEqual([]);
    expect(await as(AYESHA, (ctx) => feed.banner(ctx))).toBeNull();
    await operator().messages.end(PIA, id);
    const ended = [
      ...(await admin.execute(sql`select 1 from audit.platform_entry where action = 'news.ended'
      and subject_id = ${id}`)),
    ];
    expect(ended).toHaveLength(1);
    await admin.execute(sql`delete from workspaces.member where user_id = ${only}`);
  });

  it('counts who saw and pressed it once each, and shows "act now" as a banner until then', async () => {
    const id = await operator().messages.create(PIA, message({ kind: 'act_now' }));
    await fanOut();
    const banner = await as(LAYLA, (ctx) => feed.banner(ctx));
    expect(banner?.message?.button).toBe('Open interviews');
    await as(LAYLA, (ctx) => feed.markSeen(ctx, banner?.id ?? ''));
    await as(LAYLA, (ctx) => feed.markSeen(ctx, banner?.id ?? ''));
    const huda = await as(HUDA, (ctx) => feed.banner(ctx));
    await as(HUDA, (ctx) => feed.markSeen(ctx, huda?.id ?? '', { dismissed: true }));
    expect(await as(LAYLA, (ctx) => feed.banner(ctx))).toBeNull();
    expect(await operator().messages.get(id)).toMatchObject({
      sentCount: people,
      seenCount: 2,
      pressedCount: 1,
    });
    // Under five people: its figures are in no total, so they cannot be worked out from it.
    expect(await operator().messages.week()).toEqual({ messages: 1, sent: people, counted: 0, seen: 0, pressed: 0 });
    await admin.execute(sql`update notifications.broadcast set sent_count = 5 where id = ${id}`);
    expect(await operator().messages.week()).toMatchObject({ counted: 5, seen: 2, pressed: 1 });
    expect((await operator().messages.list({ filter: 'live' })).total).toBe(1);
    // Counts only: no member's id leaves through the console's reads (ADR-028).
    expect(JSON.stringify(await operator().messages.list())).not.toContain(LAYLA);
  });

  it('emails an unseen "act now" message once, under its own title, and a test goes to the operator only', async () => {
    clock = gulf(17, '11:00');
    await operator().messages.create(PIA, message({ kind: 'act_now' }));
    await fanOut();
    await emailSweep({ summary: false });
    await emailSweep({ summary: false });
    const mine = (await messages()).filter((m) => m.to === `${LAYLA}@example.com`);
    expect(mine.map((m) => [m.template, m.subject])).toEqual([['needs-you', 'Interviews move to a new page']]);
    await admin.execute(sql`delete from notifications.message`);
    await emails().queueTestMessage(app, {
      to: 'pia.platform@example.com',
      data: {
        what: ['operator_message'],
        messages: [{ title: 'A test', body: 'Synthetic.' }],
        link: `${ORIGIN}/app`,
      },
    });
    expect((await messages()).map((m) => [m.to, m.subject])).toEqual([['pia.platform@example.com', 'A test']]);
  });

  // SAFETY: mutation check: removed the candidate refusal in assertAudience -> this test failed
  it('refuses nobody, a past time, candidates and a page a chosen role cannot open, writing nothing', async () => {
    const refused = (input: ComposeInput, code: string) =>
      expect(operator().messages.create(PIA, input)).rejects.toThrow(code);
    await refused(message({ roles: [] }), 'no_audience');
    await refused(message({ at: { day: '2026-11-15', time: '09:00' } }), 'past_time');
    await refused(message({ roles: ['candidate', 'admin'] }), 'candidates_unavailable');
    await refused(message({ roles: ['hiring_owner'], target: 'settings' }), 'bad_target');
    expect((await operator().messages.list()).total).toBe(0);
  });

  it('refuses more than 500 people, counted once each', async () => {
    const many = Array.from({ length: 501 }, () => ({ userId: randomUUID() }));
    const crowded = createMessageConsole({
      db: app,
      audit: createAudit(app, now),
      reads: { ...messageReads(), members: (async () => many) as never },
      now,
    });
    await expect(crowded.messages.create(PIA, message())).rejects.toThrow('needs_second_person');
    // The same 500 in both workspaces are 500 people.
    many.pop();
    await crowded.messages.create(PIA, message());
  });

  // AIV-P2-226: more than 500 people only when a second person agreed; the agreement itself (who, once, 24 hours) is
  // proven with the approvals contract in ops-second-person.test.ts. Here `agreed` stands for it.
  describe('more than 500 people (AIV-P2-226)', () => {
    const at = { day: '2026-11-16', time: '12:00' };

    // SAFETY: mutation check: removed `&& !agreed` handling by passing `false` to assertSendable in `checked` -> this test failed (the agreed create was refused); removed the refusal in assertSendable -> "refuses more than 500 people, counted once each" and this test failed
    it('Scenario: The module refuses a send with no agreement, and stores an agreed one as agreed', async () => {
      await expect(consoleOf(501).messages.create(PIA, message())).rejects.toThrow('needs_second_person');
      expect((await operator().messages.list()).total).toBe(0);
      const id = await consoleOf(501).messages.create(PIA, message(), agreedBySecond);
      expect(await limitRow(id)).toMatchObject({ expected: 501, agreed: true });
      // 500 needs nobody, and is not marked.
      const small = await consoleOf(500).messages.create(PIA, message({ title: 'Small' }));
      expect(await limitRow(small)).toMatchObject({ expected: 500, agreed: false });
    });

    // SAFETY: mutation check: ran `agreed` after the transaction instead of first in it (create and change) -> this test failed (the message was stored, then changed)
    it('an agreement that cannot be used stores nothing: it runs in the transaction of the send, before its writes', async () => {
      await expect(consoleOf(620).messages.create(PIA, message(), unusable)).rejects.toThrow('Synthetic');
      expect((await operator().messages.list()).total).toBe(0);
      const id = await operator().messages.create(PIA, message({ at }));
      await expect(
        consoleOf(620).messages.change(PIA, id, message({ at, title: 'Other words' }), unusable),
      ).rejects.toThrow('Synthetic');
      expect((await limitRow(id))?.title).toBe('Interviews move to a new page');
    });

    // SAFETY: mutation check: dropped the constraint broadcast_over_limit_agreed in the test -> this test failed
    it('Scenario: the database refuses a stored message to 501 people that is not marked as agreed', async () => {
      const storeRow = (expected: number, isAgreed: boolean) =>
        app.execute(sql`insert into notifications.broadcast (id, title, body, button, target, kind, roles, scope,
            workspace_ids, service, send_at, created_by, created_at, expected_count, second_person_agreed)
          values (gen_random_uuid(), 'News', 'Synthetic.', 'Open', 'notifications', 'good_to_know', '{admin}', 'all',
            '{}', true, ${clock.toISOString()}, ${PIA}, ${clock.toISOString()}, ${expected}, ${isAgreed})`);
      await expect(storeRow(501, false)).rejects.toThrow(/broadcast_over_limit_agreed/);
      await storeRow(500, false);
      await storeRow(501, true);
      const [id] = await admin.execute<{ id: string }>(
        sql`select id from notifications.broadcast where expected_count = 501`,
      );
      await expect(
        app.execute(sql`update notifications.broadcast set second_person_agreed = false where id = ${id?.id}`),
      ).rejects.toThrow(/broadcast_over_limit_agreed/);
    });

    // SAFETY: mutation check: removed `b.secondPersonAgreed ||` from heldBack -> this test failed (held, nobody told)
    // SAFETY: mutation check: removed `!b.secondPersonAgreed &&` from deliver's hold -> this test failed (held in the first workspace)
    it('Scenario: The worker sends an agreed message in full: 620 agreed, 635 when its time comes, each told once', async () => {
      const id = await consoleOf(620).messages.create(PIA, message({ at }), agreedBySecond);
      clock = new Date('2026-11-16T08:00:00.000Z');
      expect(await fanOut(readsOf(635))).toEqual({ sent: 1, failed: 0 });
      expect(await fanOut(readsOf(635))).toEqual({ sent: 0, failed: 0 });
      expect([await told2(), await recipientCount()]).toEqual([635, 635]);
      const sent = await operator().messages.get(id);
      expect([sent?.sentCount, sent?.heldAt, sent?.finishedAt !== null]).toEqual([635, null, true]);
    });

    it('Scenario: A message nobody agreed to is still held: 480 sent alone, 510 at its time, nobody told', async () => {
      const id = await consoleOf(480).messages.create(PIA, message({ at }));
      clock = new Date('2026-11-16T08:00:00.000Z');
      expect(await fanOut(readsOf(510))).toEqual({ sent: 0, failed: 0 });
      expect(await told2()).toBe(0);
      expect(await limitRow(id)).toMatchObject({ agreed: false, held: true });
      // Sent again as it is, it needs the second person: alone it is refused and stays held.
      await expect(consoleOf(510).messages.change(PIA, id, message())).rejects.toThrow('needs_second_person');
      expect(await limitRow(id)).toMatchObject({ held: true });
      await consoleOf(510).messages.change(PIA, id, message(), agreedBySecond);
      expect(await limitRow(id)).toMatchObject({ expected: 510, agreed: true, held: false });
      expect(await fanOut(readsOf(510))).toEqual({ sent: 1, failed: 0 });
      expect(await told2()).toBe(510);
    });

    // SAFETY: mutation check: stored `secondPersonAgreed: expectedCount > SECOND_PERSON_OVER` in `checked` -> this test failed (not marked agreed at 498, then held at 503 with nobody told)
    it('an agreed message that was under 500 when it was agreed still goes in full: 505 asked, 498 agreed, 503 at its time', async () => {
      // The request was asked at 505 people (the console's count); by the agreement three have left.
      const id = await consoleOf(498).messages.create(PIA, message({ at }), agreedBySecond);
      expect(await limitRow(id)).toMatchObject({ expected: 498, agreed: true });
      clock = new Date('2026-11-16T08:00:00.000Z');
      expect(await fanOut(readsOf(503))).toEqual({ sent: 1, failed: 0 });
      expect([await told2(), (await limitRow(id))?.held]).toEqual([503, false]);
      // One person sending 498 alone is not marked, and is held when it has grown to 503.
      clock = new Date('2026-11-16T06:00:00.000Z');
      const alone = await consoleOf(498).messages.create(PIA, message({ at, title: 'Sent alone' }));
      expect(await limitRow(alone)).toMatchObject({ expected: 498, agreed: false });
      clock = new Date('2026-11-16T08:00:00.000Z');
      expect(await fanOut(readsOf(503))).toEqual({ sent: 0, failed: 0 });
      expect((await limitRow(alone))?.held).toBe(true);
    });

    // SAFETY: mutation check: `change` kept the stored `secondPersonAgreed` (left it out of the update) -> this test failed (still marked agreed after the smaller change, and sent in full past 500)
    it('Scenario: Changing an agreed message needs a new agreement, and a change never keeps an old one', async () => {
      const id = await consoleOf(620).messages.create(PIA, message({ at }), agreedBySecond);
      // Still for more than 500: refused alone, and the planned message keeps the words that were agreed.
      await expect(consoleOf(620).messages.change(PIA, id, message({ at, title: 'Other words' }))).rejects.toThrow(
        'needs_second_person',
      );
      expect(await limitRow(id)).toMatchObject({ title: 'Interviews move to a new page', expected: 620, agreed: true });
      // Changed to 500 or fewer by one person: the agreement is gone with the audience it was for.
      await consoleOf(300).messages.change(PIA, id, message({ at, title: 'For fewer' }));
      expect(await limitRow(id)).toMatchObject({ title: 'For fewer', expected: 300, agreed: false });
      clock = new Date('2026-11-16T08:00:00.000Z');
      expect(await fanOut(readsOf(620))).toEqual({ sent: 0, failed: 0 });
      expect([await told2(), (await limitRow(id))?.held]).toEqual([0, true]);
    });
  });

  // Who is stored as candidate is decided at compose (rolesReached, proven in the module); no page offers it yet.
  it('a candidate is listed a message to candidates and no other', async () => {
    const [theirs] = await startedFor('{candidate}');
    await startedFor('{admin}');
    const forCandidates = await app.transaction((tx) => candidateMessages(tx, clock));
    expect(forCandidates.map((m) => m.id)).toEqual([theirs?.id]);
  });

  it('"act now" comes through for a member who turned news off', async () => {
    await choose(LAYLA, { appOff: ['news'] });
    await operator().messages.create(PIA, message({ kind: 'act_now' }));
    await operator().messages.create(PIA, message({ title: 'Only news' }));
    await fanOut();
    // SAFETY: mutation check: removed `actNow` from the list's filter -> this test failed
    const { rows: shown } = await as(LAYLA, (ctx) => feed.list(ctx));
    expect(shown.map((r) => r.message?.title)).toEqual(['Interviews move to a new page']);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(1);
    expect((await as(LAYLA, (ctx) => feed.banner(ctx)))?.message?.title).toBe('Interviews move to a new page');
    await admin.execute(sql`delete from notifications.choice`);
  });
});

const ruleChanges = async () =>
  [...(await admin.execute(sql`select 1 from audit.platform_entry where action = 'notification_rule.changed'`))].length;

const queueForLina = <T extends MemberTemplate>(input: QueueEmailInput<T> & { jobId: string }) =>
  withWorkspace(app, ws, (tx) => emails(false).queueMemberEmail({ tx, workspaceId: ws }, LINA, input));

const queueAnswer = () =>
  withWorkspace(app, ws, (tx) => emails().queueMemberEmail({ tx, workspaceId: ws }, LAYLA, answerEmail(randomUUID())));

describe('automatic rules', () => {
  beforeEach(async () => {
    await admin.execute(sql`delete from notifications.rule`);
    await admin.execute(sql`delete from notifications.wording`);
  });
  // SAFETY: mutation check: removed the `!enabled` return in addNotification -> this test failed
  it('turned off, a rule stores nothing new and keeps what is there; saving it twice is audited once', async () => {
    await send(ApplicationReceivedV1, await arrival());
    const before = await ruleChanges();
    await operator().rules.change(PIA, { rule: 'cv_received', enabled: false });
    await operator().rules.change(PIA, { rule: 'cv_received', enabled: false });
    expect(await ruleChanges()).toBe(before + 1);
    await forgetArrivals();
    await send(ApplicationReceivedV1, await arrival(elsewhere));
    expect((await told('cv_received')).map((r) => r[3])).toEqual([falcon, falcon]);
  });

  // SAFETY: mutation check: removed the `locked` refusal -> this test failed
  it('refuses to turn off a locked rule, and words with a placeholder outside the list', async () => {
    await expect(operator().rules.change(PIA, { rule: 'support_access', enabled: false })).rejects.toThrow(RuleError);
    await expect(operator().rules.change(PIA, { rule: 'cv_received', words: '{candidate} sent a CV' })).rejects.toThrow(
      'placeholder',
    );
    for (const rule of ['support_reply', 'email_returned'] as const)
      await expect(operator().rules.change(PIA, { rule, enabled: false })).rejects.toThrow(RuleError);
    expect((await operator().rules.list()).every((r) => r.enabled && r.words === null)).toBe(true);
  });

  // SAFETY: mutation check: removed the `!enabled` return in queueMemberEmail -> this test failed
  it('turned off, a rule queues no email of its own, and other emails still go', async () => {
    await operator().rules.change(PIA, { rule: 'guide_to_approve', enabled: false });
    expect(
      await queueForLina({
        ...booked(randomUUID()),
        template: 'rubric-approval',
        data: {
          jobTitle: 'Platform Engineer',
          version: 1,
          competencies: COMPETENCIES,
          changes: null,
          link: `${ORIGIN}/app/jobs/${falcon}`,
        },
      }),
    ).toBe(false);
    expect(await queueForLina(booked(randomUUID()))).toBe(true);
  });

  // SAFETY: mutation check: removed the line that turns `digest` off -> this test failed
  it('with "a candidate sends evidence" off, its email still goes', async () => {
    await admin.execute(sql`delete from notifications.choice`);
    expect(await queueAnswer()).toBe(false);
    await operator().rules.change(PIA, { rule: 'proof_answered', enabled: false });
    expect(await queueAnswer()).toBe(true);
  });

  // SAFETY: mutation check: read from `earliest` whatever `enabledAt` says -> this test failed
  it('a scorecard rule turned on again sends no backlog', async () => {
    await admin.execute(sql`delete from notifications.notification`);
    await admin.execute(sql`delete from interviews.interview`);
    await operator().rules.change(PIA, { rule: 'scorecard_due', enabled: false });
    await interview(LINA, clock);
    clock = new Date(clock.getTime() + 3_600_000);
    await operator().rules.change(PIA, { rule: 'scorecard_due', enabled: true });
    await sweep();
    expect(await told('scorecard_due')).toEqual([]);
    const causedBy = randomUUID();
    await queueFor(causedBy);
    const remind = (dueAt: Date) =>
      withWorkspace(app, ws, (tx) =>
        createReminderQueue({ encryptionKey: KEY, now }).queueReminder(
          { tx, workspaceId: ws },
          { causedBy, last: false, template: 'interview-scheduled', userId: LINA, dueAt },
        ),
      );
    expect(await remind(new Date(clock.getTime() - 2 * 3_600_000))).toBeNull();
    expect(await remind(new Date(clock.getTime() + 60_000))).toEqual({ messageId: expect.any(String) });
    await interview(LINA, new Date(clock.getTime() + 60_000));
    clock = new Date(clock.getTime() + 3_600_000);
    await sweep();
    expect(await told('scorecard_due')).toEqual([[LINA, 'needs_you', 1, falcon]]);
    clock = new Date('2026-11-16T06:00:00.000Z');
  });

  it('new words are used for what is stored from then on, on a row already open too', async () => {
    await send(ApplicationReceivedV1, await arrival());
    await operator().rules.change(PIA, { rule: 'cv_received', words: '{count} CVs for {job}' });
    await forgetArrivals();
    await send(ApplicationReceivedV1, await arrival(elsewhere));
    const { rows: shown } = await as(LAYLA, (ctx) => feed.list(ctx));
    expect(shown.map((r) => [r.jobId, r.words ?? null]).toSorted()).toEqual(
      [
        [elsewhere, '{count} CVs for {job}'],
        [falcon, null],
      ].toSorted(),
    );
    // SAFETY: mutation check: `wordingId` left out of the upsert -> this test failed
    await operator().rules.change(PIA, { rule: 'cv_received', words: 'Now {count} for {job}' });
    await send(ApplicationReceivedV1, await arrival(elsewhere));
    const { rows: again } = await as(LAYLA, (ctx) => feed.list(ctx));
    expect(again.find((r) => r.jobId === elsewhere)?.words).toBe('Now {count} for {job}');
    const [audited] = await admin.execute<{ after: Record<string, unknown> }>(
      sql`select after from audit.platform_entry where action = 'notification_rule.changed' and after->>'ruleKey' = 'cv_received' and (after->>'ruleReworded')::boolean limit 1`,
    );
    expect(audited?.after).toMatchObject({ ruleKey: 'cv_received', ruleReworded: true });
  });
});
