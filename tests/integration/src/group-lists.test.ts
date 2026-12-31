import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, migrateModules, MODULES, newEnvelope, withWorkspace, type Db } from '@credalent/db';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import { EvidenceRequestAnsweredV1 } from '@credalent/evidence';
import { createEvidence, createEvidenceRecords, readRequestAsSystem } from '@credalent/evidence/composition';
import type { InsightsContract } from '@credalent/insights';
import { createInsights, readModelWriter } from '@credalent/insights/composition';
import { ApplicationReceivedV1, type IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  applicationStages,
  createCandidateJobResolver,
  createIntake,
  createPeopleInReach,
  findApplication,
  readApplicationSourceAsSystem,
} from '@credalent/intake/composition';
import { InterviewScheduledV1 } from '@credalent/interviews';
import { createInterviews, readInterviewAsSystem, readTimeOfferAsSystem } from '@credalent/interviews/composition';
import { assertJobOpen, RubricApprovedV1, RubricSubmittedV1, type JobsContract } from '@credalent/jobs';
import {
  createApprovedRubricReads,
  createJobs,
  readJobAsSystem,
  readRubricApproverAsSystem,
} from '@credalent/jobs/composition';
import { EmailQueuedV1, type NotificationFeed } from '@credalent/notifications';
import {
  createEmailHandler,
  createInboxHandlers,
  createNotificationFeed,
  createNotifications,
} from '@credalent/notifications/composition';
import {
  ForbiddenError,
  type AssignableRole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { canSeeJobAsSystem, createWorkspaces, recruitersAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { receiveConfirmed } from './confirmedBatch.ts';
import { recheckReads } from './recheckReads.ts';

// AIV-P2-220 (ADR-029 point 11) against real PostgreSQL, connected as the non-owner aivera_app role: the places that
// gather job and candidate data follow a recruiter's group. Insights' figures, who a notification and its email reach,
// the feed after a job leaves her reach, and the names an export reads. Synthetic cast only (personas.md).
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [OMAR, LAYLA, RANA] = [user(1), user(2), user(3)];
const NOW = new Date('2026-12-28T06:00:00Z');
const KEY = Buffer.alloc(32, 7).toString('base64');
const ORIGIN = 'https://credalent.example';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let insights: InsightsContract;
let feed: NotificationFeed;
let approved: (jobId: string) => Promise<void>;

/** Gulf Talent Partners, an agency: Layla in "Falcon Pay desk", Rana in no group, Omar the admin. */
let gulf: string;
/** Falcon Pay's two jobs and Dune Logistics' one. */
let f1: string;
let f2: string;
let d1: string;
/** Tarek applied to both clients' jobs, Sami to Falcon Pay's only, Mariam to Dune Logistics' only. */
let tarek: string;
let sami: string;
let mariam: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, gulf, fn);
const addMember = (userId: string, role: AssignableRole) =>
  withWorkspace(app, gulf, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${gulf}, ${userId}, ${role}, 'active')`,
    ),
  );
const apply = (jobId: string, name: string) =>
  as(OMAR, (ctx) =>
    receiveConfirmed(intake, ctx, {
      jobId,
      person: {
        displayName: name,
        identifiers: [{ type: 'email' as const, value: `${name.toLowerCase().replace(' ', '.')}@example.com` }],
        synthetic: true,
      },
      source: 'email' as const,
    }),
  ).then((a) => a.personId);
const toldOf = async (jobId: string) =>
  [
    ...(await admin.execute<{ user_id: string }>(
      sql`select user_id from notifications.notification where job_id = ${jobId} order by user_id`,
    )),
  ].map((r) => r.user_id);
const emails = () =>
  createNotifications({
    encryptionKey: KEY,
    origin: ORIGIN,
    synthetic: true,
    now: () => NOW,
    timeZone: async () => 'Asia/Dubai',
  });
/** "A client sent decisions" to Layla, queued as the client's page queues it: with the member and the job. */
async function clientResponded(jobId: string) {
  const { messageId } = await withWorkspace(app, gulf, (tx) =>
    emails().queueEmail(
      { tx, workspaceId: gulf },
      {
        template: 'client-responded',
        to: 'layla.haddad@example.com',
        causedBy: randomUUID(),
        memberId: LAYLA,
        jobId,
        sender: { name: 'Falcon Pay', shortName: 'Falcon Pay', email: 'huda.client@example.com', workspace: 'Gulf' },
        data: { jobTitle: 'Falcon engineer', client: 'Falcon Pay', link: `${ORIGIN}/app/jobs/${jobId}` },
      },
    ),
  );
  return messageId;
}
/** Hands the queued email to the worker's send handler, as the queue would; how many left. */
async function deliverEmail(messageId: string) {
  let sent = 0;
  const handler = createEmailHandler({
    encryptionKey: KEY,
    recheck: recheckReads,
    now: () => NOW,
    acs: {
      endpoint: 'https://acs-aivera-dev.communication.azure.com',
      senderAddress: 'DoNotReply@credalent.example',
      token: async () => 'test-token',
      fetch: async () => {
        sent++;
        return Response.json({ id: `acs-${messageId}`, status: 'Running' }, { status: 202 });
      },
    },
  });
  const consumer = createConsumer({
    db: app,
    queue: 'notifications',
    handlers: [handler as Handler<unknown>],
    now: () => NOW,
  });
  await consumer.handle({
    body: newEnvelope(EmailQueuedV1, { workspaceId: gulf, payload: { messageId }, occurredAt: NOW }),
    deliveryCount: 1,
    complete: async () => {},
    abandon: async () => {},
    deadLetter: async () => {},
  });
  return sent;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(
    app,
    audit,
    () => NOW,
    async (ctx, jobId) => assertJobOpen(await jobs.getJob(ctx, jobId)),
    async (ctx) => (await jobs.listJobs(ctx)).map((job) => ({ jobId: job.id, clientId: job.clientId })),
  );
  jobs = createJobs(workspaces, audit, () => NOW);
  const candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
    candidateJob: createCandidateJobResolver(jobs),
    peopleInReach: createPeopleInReach(workspaces),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW);
  insights = createInsights(workspaces, audit, undefined, () => NOW);
  feed = createNotificationFeed({
    workspaces,
    jobs,
    evidence: createEvidence(workspaces, audit, () => NOW),
    interviews: createInterviews(
      workspaces,
      jobs,
      createApprovedRubricReads().approvedRubric,
      findApplication,
      () => NOW,
      {
        applicationStages,
      },
    ),
    now: () => NOW,
  });
  // The worker's notification handlers on the real consumer, wired as apps/backend/worker/src/main.ts wires them.
  const consumer = createConsumer({
    db: app,
    queue: 'jobs',
    handlers: createInboxHandlers({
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
        // These jobs hold people already; what is tested is who may be told (hasCvs: notification-inbox.test.ts).
        hasCvs: async () => false,
        arrival: readApplicationSourceAsSystem,
        interview: readInterviewAsSystem,
        timeOffer: readTimeOfferAsSystem,
      },
      now: () => NOW,
    }) as Parameters<typeof createConsumer>[0]['handlers'],
    now: () => NOW,
  });
  approved = async (jobId) => {
    const settled: string[] = [];
    await consumer.handle({
      body: newEnvelope(RubricApprovedV1, {
        workspaceId: gulf,
        payload: { jobId, rubricVersionId: randomUUID(), supersededVersionId: null },
        occurredAt: NOW,
      }),
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    });
    expect(settled).toEqual(['complete']);
  };

  gulf = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: OMAR,
    })
  ).id;
  await addMember(LAYLA, 'recruiter');
  await addMember(RANA, 'recruiter');
  await as(OMAR, (ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
  const falcon = (await as(OMAR, (ctx) => workspaces.addClient(ctx, 'Falcon Pay'))).id;
  const dune = (await as(OMAR, (ctx) => workspaces.addClient(ctx, 'Dune Logistics'))).id;
  const job = (title: string, clientId: string) =>
    as(OMAR, (ctx) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        description: `${title}, a synthetic job.`,
        synthetic: true,
        clientId,
      }),
    ).then((j) => j.id);
  f1 = await job('Falcon engineer', falcon);
  f2 = await job('Falcon analyst', falcon);
  d1 = await job('Dune dispatcher', dune);
  await as(OMAR, (ctx) =>
    workspaces.createGroup(ctx, { name: 'Falcon Pay desk', leaderUserId: LAYLA, clientIds: [falcon] }),
  );
  tarek = await apply(f1, 'Tarek Mansour');
  await apply(d1, 'Tarek Mansour');
  sami = await apply(f1, 'Sami Haddad');
  mariam = await apply(d1, 'Mariam Saleh');

  // The read models as the worker's consumers write them. Dune Logistics: one completed hire after two interviews, and
  // a pack with one person advanced and one declined. Falcon Pay: one interview under way, and a pack with one advanced.
  await withWorkspace(app, gulf, async (tx) => {
    const write = readModelWriter(tx);
    const held = { applicationId: randomUUID(), byHiringOwner: false };
    for (const facts of [held, { ...held, applicationId: randomUUID() }])
      await write.interviewCompleted(gulf, randomUUID(), d1, new Date('2026-12-20T08:00:00Z'), facts);
    await write.hireCompleted({ workspaceId: gulf, applicationId: held.applicationId, jobId: d1, completedAt: NOW });
    await write.interviewScheduled(gulf, randomUUID(), f1, { applicationId: randomUUID(), byHiringOwner: false });
    for (const [jobId, decisions] of [
      [d1, [true, false]],
      [f1, [true]],
    ] as const) {
      const packId = randomUUID();
      await write.packReady({ workspaceId: gulf, packId, jobId, readyAt: new Date('2026-12-22T06:00:00Z') });
      await write.shortlistDecided(
        decisions.map((accepted) => ({
          workspaceId: gulf,
          packId,
          candidateId: randomUUID(),
          jobId,
          accepted,
          held: false,
          hasHiringOwner: true,
          decidedAt: new Date('2026-12-24T06:00:00Z'),
        })),
      );
    }
  });
}, 240_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe("Feature: Lists, figures and notifications respect a recruiter's group (AIV-P2-220)", () => {
  // SAFETY: mutation check: `onJobs` returning undefined always in insights' repository -> this test failed (Layla's
  // North Star read Dune Logistics' hire: observed 2, not "not yet available")
  it("Scenario: Figures say what they cover. Layla's count her group's jobs only, and say so", async () => {
    const layla = await as(LAYLA, (ctx) => insights.getDashboard(ctx));
    expect(layla.groupJobsOnly).toBe(true);
    // No hire on a Falcon Pay job: not yet available, never Dune Logistics' figure and never a 0.
    expect(layla.northStar.actual).toEqual({ basis: 'not_yet_available', value: null });
    expect(layla.northStar.projection).toMatchObject({ basis: 'projection', value: 1 });
    expect(layla.declined).toBe(0);
    const byKey = (d: typeof layla, key: string) => d.supporting.find((m) => m.key === key)?.actual;
    expect(byKey(layla, 'shortlist_acceptance_rate')).toMatchObject({ value: 1, sample: { n: 1, of: 1 } });
    expect(byKey(layla, 'time_to_decision')).toMatchObject({ value: 2, sample: { n: 1 } });
    expect(byKey(layla, 'candidates_interviewed_per_completed_hire')).toEqual({
      basis: 'not_yet_available',
      value: null,
    });
    // My desk's card and one metric alone are the same figures.
    expect((await as(LAYLA, (ctx) => insights.getHires(ctx))).northStar).toEqual(layla.northStar);
    expect(await as(LAYLA, (ctx) => insights.getMetric(ctx, 'interviews_per_completed_hire'))).toEqual(layla.northStar);

    // No group, no change: Rana and Omar read the whole workspace.
    for (const who of [RANA, OMAR]) {
      const all = await as(who, (ctx) => insights.getDashboard(ctx));
      expect(all.groupJobsOnly).toBeUndefined();
      expect(all.northStar.actual).toMatchObject({ basis: 'observed', value: 2, sample: { n: 2, of: 1 } });
      expect(all.declined).toBe(1);
      expect(byKey(all, 'shortlist_acceptance_rate')).toMatchObject({ sample: { n: 2, of: 3 } });
      expect(byKey(all, 'time_to_decision')).toMatchObject({ sample: { n: 2 } });
    }
  });

  it("the baseline is the workspace's: Layla reads it and may not set it", async () => {
    const mine = { metric: 'interviews_per_completed_hire' as const, value: 12, source: 'Synthetic agency report' };
    await expect(as(LAYLA, (ctx) => insights.setBaseline(ctx, mine))).rejects.toBeInstanceOf(ForbiddenError);
    await as(RANA, (ctx) => insights.setBaseline(ctx, mine));
    expect((await as(LAYLA, (ctx) => insights.getHires(ctx))).northStar.baseline).toMatchObject({ value: 12 });
  });

  it('Scenario Outline: Nothing hidden comes back. The inbox reads and an export read name no Dune Logistics job or person', async () => {
    await as(LAYLA, async (ctx) => {
      expect((await jobs.listJobs(ctx)).map((j) => j.id).toSorted()).toEqual([f1, f2].toSorted());
      const fresh = await intake.listNewApplicationsForJobs(ctx, [f1, f2, d1]);
      expect([...fresh.keys()]).not.toContain(d1);
      expect((fresh.get(f1) ?? []).map((a) => a.personId).toSorted()).toEqual([tarek, sami].toSorted());
      // "In N jobs": Tarek is in one job for her, though he is on Dune Logistics' too.
      expect((await intake.listApplicationsOfPeople(ctx, [tarek])).map((a) => a.jobId)).toEqual([f1]);
      // The audit CSV names people through this unauthorised read: row-level security hides who she cannot reach.
      const named = await displayNamesInWorkspace(ctx.tx, gulf, [tarek, sami, mariam]);
      expect(named.map((p) => p.displayName).toSorted()).toEqual(['Sami Haddad', 'Tarek Mansour']);
    });
    const all = await as(RANA, (ctx) => displayNamesInWorkspace(ctx.tx, gulf, [tarek, sami, mariam]));
    expect(all).toHaveLength(3);
  });

  // SAFETY: mutation check: `recipientsOf` giving `recruiters` to every admin and recruiter with no `canSee` -> this
  // test failed (Layla got a row about Dune Logistics' job)
  it('Scenario Outline: Nothing hidden comes back. A notification is stored only for who sees its job', async () => {
    await approved(d1);
    expect(await toldOf(d1)).toEqual([OMAR, RANA]);
    await approved(f2);
    expect(await toldOf(f2)).toEqual([OMAR, LAYLA, RANA]);
    expect((await as(LAYLA, (ctx) => feed.list(ctx))).rows.map((r) => r.jobId)).toEqual([f2]);
  });

  // SAFETY: mutation check: `seeing` returning the job ids unfiltered in the feed -> this test failed (Layla still
  // listed and counted the row about the job taken out of her reach)
  // SAFETY: mutation check: `memberStillWants` checking the member only for the templates in MEMBER_EMAILS -> this
  // test failed (the client's reply about the hidden job was sent to Layla)
  it('Scenario: Older notifications. A job leaves her reach: its rows are no longer returned and no email is sent', async () => {
    const [aboutF1, aboutF2] = [await clientResponded(f1), await clientResponded(f2)];
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(1);
    await as(OMAR, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f2, choice: 'hidden' }));

    expect((await as(LAYLA, (ctx) => feed.list(ctx))).rows).toEqual([]);
    expect(await as(LAYLA, (ctx) => feed.count(ctx))).toBe(0);
    expect((await as(RANA, (ctx) => feed.list(ctx))).rows.map((r) => r.jobId).toSorted()).toEqual([d1, f2].toSorted());
    // The email queued while she still saw the job is checked again when it goes.
    expect(await deliverEmail(aboutF2)).toBe(0);
    expect(await deliverEmail(aboutF1)).toBe(1);
    // And nothing new is stored for her about it.
    await admin.execute(sql`delete from notifications.notification`);
    await approved(f2);
    expect(await toldOf(f2)).toEqual([OMAR, RANA]);
    expect((await as(LAYLA, (ctx) => insights.getDashboard(ctx))).groupJobsOnly).toBe(true);
  });
});
