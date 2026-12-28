import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment, createAssessmentHandlers } from '@credalent/assessment/composition';
import { JOB_TRAIL_ACTIONS, type AuditContract, type JobTrailEntry } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, newEnvelope, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery, limiter } from '@credalent/db/consumer';
import { DecisionsRecordedV1, type DecisionsContract } from '@credalent/decisions';
import { createDecisions, readDecisionsAsSystem } from '@credalent/decisions/composition';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  applicationPeople,
  applicationRecords,
  createApplicationReads,
  createCandidateJobResolver,
  createDecisionStageHandler,
  createIntake,
} from '@credalent/intake/composition';
import { RubricApprovedV1, type JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P2-034 (pilot gate #148): "Every decision is traceable". One role is driven through the real contracts (add job,
// approve rubric, assess, interview score change, decide, hire) and the job's audit trail is read back, oldest first.
// Every rubric approval, score change, decision and hire must name a person, a time and a reason, and nothing may be
// rejected without a person's recorded decision.
// The trail is read through `listForJob`, as the job's CSV export reads it (AIV-P2-133, apps/web features/audit-trail).

// The export's own composition root, for the connector scenario (AIV-P1-745): the app's server modules are these.
const web = vi.hoisted(() => ({}) as Record<'db' | 'workspaces' | 'jobs' | 'assessment', unknown>);
vi.mock('@/server/db', () => ({ getDb: () => web.db }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => web.workspaces,
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => web.jobs }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => web.assessment }));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({ getUser: async (id: string) => ({ id, displayName: 'Ayesha Perera' }) }),
}));
vi.mock('@/server/features', () => ({ featureLock: async () => undefined }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin, creator of the workspace
const ZAID = '0190d4a2-0000-7000-8000-000000002a1d'; // recruiter: approves, assesses, decides, records the hire
const HASSAN = '0190d4a2-0000-7000-8000-0000000ba55a'; // the job's hiring owner
const RAMI = '0190d4a2-0000-7000-8000-00000000fa31'; // interviewer on the job
const INTERVIEW = '0190d4a2-0000-7000-8000-0000000000e1';
const NOW = new Date('2026-11-18T09:30:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let decisions: DecisionsContract;
let intake: IntakeContract;
let w1: string;
let jobId: string;
let sara: string;
let arjun: string;
let layla: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

/** The job's trail as its export reads it (apps/web exportAuditTrail.ts): authorised, then by job and result ids. */
const trailOf = (id: string, userId = ZAID, workspaceId = w1): Promise<JobTrailEntry[]> =>
  as(userId, workspaceId, async (ctx) => {
    const job = await jobs.getJob(ctx, id);
    await workspaces.authorize(ctx, 'audit.export', job ? { jobId: job.id, clientId: job.clientId } : undefined);
    if (!job) return [];
    const resultIds = await assessment.resultIdsForJob(ctx, id);
    return audit.listForJob(workspaceId, { jobId: id, resultIds }, ctx);
  });
const trail = () => trailOf(jobId);

/**
 * The ranking export's authorise-then-audit steps, as exportRanking.ts runs them (AIV-P1-209); null for no job. A copy:
 * the real service's "job id and row count only, written last" is proven in the route's test (route.test.ts).
 */
const exportRanking = (userId: string, id: string, workspaceId = w1) =>
  as(userId, workspaceId, async (ctx) => {
    const job = await jobs.getJob(ctx, id);
    await workspaces.authorize(ctx, 'ranking.export', job ? { jobId: job.id, clientId: job.clientId } : undefined);
    if (!job) return null;
    await audit.record(
      { tx: ctx.tx, workspaceId, actor: { type: 'user', id: userId } },
      { action: 'ranking.exported', subject: { type: 'job', id: job.id }, after: { rows: 3 } },
    );
    return job.id;
  });
/** The export entries stored. */
const exported = () =>
  admin.execute<{ actor_id: string; subject_id: string; after: unknown }>(
    sql`select actor_id, subject_id, after from audit.entry where workspace_id = ${w1} and action = 'ranking.exported'`,
  );
const ofAction = (rows: JobTrailEntry[], ...actions: string[]) => rows.filter((r) => actions.includes(r.action));
const named = (r: JobTrailEntry) => r.actor.type === 'user' && !!r.actor.id && !!r.occurredAt;
const reasoned = (r: JobTrailEntry) => !!r.note?.trim();
/** AIV-P2-134: a system assessment is no person, has a time, and says what caused it. */
const systemAssessment = (r: JobTrailEntry) =>
  r.actor.type === 'system' &&
  !('id' in r.actor) &&
  !!r.occurredAt &&
  ['evidence', 'contradiction', 'rubric'].includes(String(r.after?.['cause']));
/** The rule of the pilot gate: every entry has a reason, and is a person's; a score change may be a system assessment. */
const accepted = (r: JobTrailEntry) =>
  reasoned(r) && (named(r) || (r.action === 'score.changed' && systemAssessment(r)));

const competency = (name: string, weightPercent: number, type: 'mandatory' | 'desirable') => ({
  name,
  evidenceExpected: 'A work sample',
  weightPercent,
  levelNeeded: 3,
  type,
  origin: 'from_description' as const,
});
/** Save, send and approve a two-competency rubric through the contract, as the recruiter, with the given reason. */
const approve = async (reason: string) => {
  const saved = await as(ZAID, w1, (ctx) =>
    jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable AI features.',
      competencies: [competency('LLM systems', 60, 'mandatory'), competency('Cost control', 40, 'desirable')],
    }),
  );
  const sent = await as(ZAID, w1, (ctx) => jobs.submitRubric(ctx, saved.id));
  await as(ZAID, w1, (ctx) => jobs.approveRubric(ctx, sent.id, reason, { revision: sent.revision }));
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  intake = createIntake(
    workspaces,
    createCandidates(workspaces, () => NOW),
    jobs,
    displayNamesInWorkspace,
    audit,
    () => NOW,
  );
  const applied = createCandidateJobResolver(jobs);
  evidence = createEvidence(workspaces, audit, () => NOW, applied);
  // The interviews contract's `getInterview`, stubbed: one interview on both competencies, for Sara.
  assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    applied,
    createApplicationReads().candidatesForJobs,
    undefined,
    {
      evidenceForJob: readEvidenceForJobAsSystem,
      interviewOf: async (_ctx, interviewId) =>
        interviewId === INTERVIEW ? { candidateId: sara, jobId, competencyIds: costId, status: 'in_progress' } : null,
    },
  );
  decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  w1 = (
    await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${ZAID}, 'recruiter', 'active'), (${w1}, ${HASSAN}, 'hiring_owner', 'active'),
      (${w1}, ${RAMI}, 'interviewer', 'active')`),
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const costId: string[] = [];

describe('Scenario: Every decision is traceable (pilot gate AIV-P2-034)', () => {
  beforeAll(async () => {
    ({ id: jobId } = await as(ZAID, w1, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    ));
    await approve('Weights match the success statement.');
    const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, jobId));
    if (!rubric) throw new Error('No approved rubric');
    const llm = rubric.competencies.find((c) => c.type === 'mandatory')?.id ?? '';
    const cost = rubric.competencies.find((c) => c.type === 'desirable')?.id ?? '';
    costId.push(cost);
    const apply = (name: string, assessNow = true) =>
      as(ZAID, w1, async (ctx) => {
        const { personId } = await intake.receiveApplication(ctx, {
          jobId,
          person: {
            displayName: name,
            identifiers: [{ type: 'email', value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
            synthetic: true,
          },
          source: 'careers_page',
        });
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind: 'document',
            label: 'Write-up',
            url: null,
            blobFileId: null,
            capturedAt: NOW,
            checkedAt: NOW,
            checkMethod: 'Reference call',
          },
          items: [
            {
              excerpt: 'Synthetic work sample',
              excerptSpan: null,
              provenance: 'corroborated',
              strength: 'strong',
              limit: 'Synthetic.',
              competencies: [{ jobId, competencyId: llm, level: 4 }],
            },
            {
              excerpt: 'Claims cost control',
              excerptSpan: 'page 1',
              provenance: 'claim',
              strength: 'supporting',
              limit: 'A claim until a second source supports it.',
              competencies: [{ jobId, competencyId: cost, level: 4 }],
            },
          ],
          synthetic: true,
        });
        // Layla is left for the worker, which assesses her after RubricApproved.v1 below.
        const snapshot = assessNow
          ? await assessment.assessCandidate(ctx, {
              candidateId: personId,
              jobId,
              rubric: { versionId: rubric.id, competencies: rubric.competencies },
              evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
            })
          : null;
        return { personId, snapshotId: snapshot?.id ?? '' };
      });
    const first = await apply('Sara Al Qahtani');
    sara = first.personId;
    arjun = (await apply('Arjun Menon')).personId;
    layla = (await apply('Layla Haddad', false)).personId;

    // The worker's assessment of the job's applicants, through the real consumer on RubricApproved.v1 (AIV-P2-134):
    // Sara and Arjun are unchanged, so only Layla gets a result, as the system.
    const approved = newEnvelope(RubricApprovedV1, {
      workspaceId: w1,
      payload: { jobId, rubricVersionId: rubric.id, supersededVersionId: null },
      occurredAt: NOW,
    });
    const settled: string[] = [];
    await createConsumer({
      slots: limiter(3),
      db: app,
      queue: 'assessment',
      handlers: createAssessmentHandlers({
        jobOpen: async () => true,
        audit,
        ...createApprovedRubricReads(),
        evidenceForJob: readEvidenceForJobAsSystem,
        applications: createApplicationReads(),
        identifiersOf: async () => null,
        now: () => NOW,
      }),
      now: () => NOW,
    }).handle({
      body: approved,
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async () => void settled.push('deadLetter'),
    });
    if (settled.join() !== 'complete') throw new Error(`The worker did not complete the assessment: ${settled.join()}`);

    // Score change: the interview shows cost control, so the claim becomes backed.
    const input = {
      assessmentId: first.snapshotId,
      interviewId: INTERVIEW,
      changes: [{ competencyId: cost, rating: 'clearly_shown' as const }],
    };
    const shown = await as(ZAID, w1, (ctx) => assessment.previewScoreChange(ctx, input));
    await as(ZAID, w1, (ctx) =>
      assessment.applyScoreChange(ctx, {
        ...input,
        previewId: shown.previewId,
        reason: 'Defended the cost design in detail.',
        idempotencyKey: crypto.randomUUID(),
      }),
    );

    const { packId } = await as(ZAID, w1, (ctx) =>
      decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId,
        name: 'Round 2 shortlist',
        members: [{ candidateId: sara }, { candidateId: arjun }],
      }),
    );
    await as(ZAID, w1, (ctx) =>
      decisions.recordDecisions(ctx, {
        packId,
        decisions: [
          { candidateId: sara, decision: 'advance', note: 'Strong on the heaviest competency.' },
          { candidateId: arjun, decision: 'do_not_advance', note: 'Cost evidence is short of the level needed.' },
        ],
      }),
    );
    // The stage consumer, wired as apps/backend/worker wires it, moves the stages.
    const [row] = await admin.execute<{ id: string; payload: unknown; occurred_at: Date }>(
      sql`select id, payload, occurred_at from decisions.outbox where type = 'DecisionsRecorded.v1'`,
    );
    if (!row) throw new Error('No DecisionsRecorded.v1 in decisions.outbox');
    const body: Envelope = {
      id: row.id,
      type: 'DecisionsRecorded.v1',
      workspaceId: w1,
      payload: row.payload,
      occurredAt: new Date(row.occurred_at).toISOString(),
      correlationId: null,
    };
    const delivery: Delivery = {
      body,
      deliveryCount: 1,
      complete: async () => {},
      abandon: async () => {},
      deadLetter: async () => {},
    };
    const handler = createDecisionStageHandler({
      event: DecisionsRecordedV1,
      decisionsOf: readDecisionsAsSystem,
      audit,
    });
    await createConsumer({
      slots: limiter(3),
      db: app,
      queue: 'assessment',
      handlers: [handler],
      now: () => NOW,
    }).handle(delivery);
    await as(ZAID, w1, (ctx) =>
      decisions.recordHire(ctx, { packId, candidateId: sara, reason: 'Offer accepted after Round 2.' }),
    );

    // AIV-P1-476: a request sent and closed, the shortlist shared with a client and a guest interviewer invited, each
    // written by its own module.
    await as(ZAID, w1, async (ctx) => {
      const draft = await evidence.createDraftRequest(ctx, { candidateId: arjun, jobId });
      await evidence.sendRequests(ctx, [
        {
          requestId: draft.id,
          message: 'Please share your cost write-up.',
          reason: 'Synthetic: missing evidence',
          followUp: false,
          channel: 'link',
        },
      ]);
      await evidence.closeRequest(ctx, draft.id);
      await decisions.sharePack(ctx, {
        reason: 'Client review',
        packId,
        recipients: [
          {
            name: 'Gulf Retail Group (synthetic)',
            email: 'cpo@example.com',
            view: { members: [{ candidateId: sara }] },
          },
        ],
      });
      await workspaces.inviteToJob(ctx, {
        jobId,
        role: 'interviewer',
        email: 'rana.khoury@example.com',
        name: 'Rana Khoury',
        reason: 'Panel for Round 1',
      });
    });
  }, 120_000);

  // SAFETY: mutation check: wrote hire.recorded with actor { type: 'system' } instead of the recruiter -> this test failed (hire row not named)
  // SAFETY: mutation check: auditWith recorded a blank note for a system run -> this test failed (the worker abandoned the message; see beforeAll)
  // SAFETY: mutation check: auditWith recorded a user, Zaid, for a null userId -> this test failed (the system assessment was not a system row)
  it('every rubric approval, decision and hire names a person; every score change is a person with a reason or a system assessment with a cause and a reason', async () => {
    const covered = ofAction(await trail(), 'rubric.approved', 'score.changed', 'decision.recorded', 'hire.recorded');
    // One approval; two first assessments, the worker's and the interview change; two decisions; one hire.
    expect(covered.map((r) => r.action).toSorted()).toEqual(
      [
        'rubric.approved',
        ...Array<string>(4).fill('score.changed'),
        ...Array<string>(2).fill('decision.recorded'),
        'hire.recorded',
      ].toSorted(),
    );
    for (const r of covered) expect([r.action, accepted(r)]).toEqual([r.action, true]);
    // Only a score change may be the system's, and the one that is Layla's, from the rubric approval.
    const system = covered.filter((r) => !named(r));
    expect(system.map((r) => [r.action, r.subject.id, r.after?.['cause']])).toEqual([
      ['score.changed', layla, 'rubric'],
    ]);
  });

  // SAFETY: mutation check: wrote the application.stage_changed audit with actor { type: 'system' } instead of the deciding user -> this test failed (stage change not named)
  it('no candidate is rejected without a person: the one move to not_advanced follows a user-recorded do_not_advance decision with a reason', async () => {
    const rows = await trail();
    const rejected = rows.filter(
      (r) => r.action === 'application.stage_changed' && r.after?.['stage'] === 'not_advanced',
    );
    expect(rejected).toHaveLength(1);
    for (const r of rejected) {
      expect([named(r), reasoned(r)]).toEqual([true, true]);
      // The stage change is about the application; the decision is about the person.
      const [owner] = await admin.execute<{ person_id: string }>(
        sql`select person_id from intake.application where id = ${r.subject.id}`,
      );
      const decision = ofAction(rows, 'decision.recorded').find((d) => d.subject.id === owner?.person_id);
      expect(decision?.after?.['decision']).toBe('do_not_advance');
      expect(decision && named(decision) && reasoned(decision)).toBe(true);
    }
    // And the reverse: no application sits in the rejected stage without such an audit row.
    const [stored] = await admin.execute<{ n: string }>(
      sql`select count(*) as n from intake.application where stage = 'not_advanced'`,
    );
    expect(Number(stored?.n)).toBe(rejected.length);
  });

  // Closes the AIV-P2-034 finding (AIV-P2-132): the jobs module refuses the approval first, before any write.
  it('a rubric approval without a reason is refused by the module or the database', async () => {
    await expect(approve('')).rejects.toMatchObject({ code: 'approve_reason' });
  });

  // SAFETY: mutation check: passed no result ids to listForJob -> this test failed (the score changes left out)
  it('the export leaves out nothing: it holds every row of its actions the workspace has, with this one job', async () => {
    await as(ZAID, w1, (ctx) => jobs.changeStage(ctx, jobId, 'decision'));
    await as(ZAID, w1, (ctx) => jobs.closeJob(ctx, jobId, 'Closed after the hire.'));
    await as(ZAID, w1, (ctx) => jobs.reopenJob(ctx, jobId, 'One more place to fill.'));
    const stored = await admin.execute<{ id: string; action: string }>(
      sql`select id, action from audit.entry where workspace_id = ${w1} order by occurred_at, seq`,
    );
    const expected = stored.filter((r) => (JOB_TRAIL_ACTIONS as readonly string[]).includes(r.action));
    // Each action really was written by its module, so none passes by being absent. Interview bookings and a link's
    // revoke, undo or reissue are not driven here: interviews.test.ts and client-share.test.ts read their job ids, and
    // the connector's entries (a tool call, a preview, a confirmed write) mcp-read-tools.test.ts.
    const elsewhere = [
      'connector.tool_called',
      'interview.scheduled',
      'interview.rescheduled',
      'interview.interviewer_added',
      'pack.share_revoked',
      'pack.share_undone',
      'pack.link_reissued',
      // Invitations to the job (AIV-P2-023): invitations.test.ts reads them from the job's trail.
      'application.invite_sent',
      'application.invite_link_created',
      'application.invite_accepted',
      'application.invite_declined',
    ];
    expect(new Set(expected.map((r) => r.action))).toEqual(
      new Set(JOB_TRAIL_ACTIONS.filter((a) => !elsewhere.includes(a))),
    );
    expect((await trail()).map((e) => e.id)).toEqual(expected.map((r) => r.id));
  });

  it("a second job's export holds none of this job's entries, and nothing while its scoring guide is a draft", async () => {
    const before = (await trail()).map((e) => e.id);
    const other = await as(ZAID, w1, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Data Analyst',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    );
    expect(await trailOf(other.id)).toEqual([]);
    await as(ZAID, w1, (ctx) => jobs.closeJob(ctx, other.id, 'Synthetic: not hiring.'));
    expect((await trailOf(other.id)).map((e) => e.action)).toEqual(['job.closed']);
    expect((await trail()).map((e) => e.id)).toEqual(before);
  });

  // SAFETY: mutation check: added hiring_owner and interviewer to audit.export -> this test failed (their trail was read)
  it("the job's hiring owner and an interviewer on it are refused; another workspace finds no such job", async () => {
    await as(ALEX, w1, async (ctx) => {
      for (const userId of [HASSAN, RAMI]) await workspaces.grantJobAccess(ctx, { userId, jobId });
    });
    for (const userId of [HASSAN, RAMI]) {
      // They see the job, so the refusal is the export's own.
      expect(await as(userId, w1, (ctx) => jobs.getJob(ctx, jobId))).not.toBeNull();
      await expect(trailOf(jobId, userId)).rejects.toThrow(ForbiddenError);
    }
    const { id: w2 } = await workspaces.createWorkspace({
      name: 'Other Hiring Co',
      company: 'Other Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    });
    expect(await as(ALEX, w2, (ctx) => jobs.getJob(ctx, jobId))).toBeNull();
    expect(await trailOf(jobId, ALEX, w2)).toEqual([]);
  });

  // Last: it merges the two candidates' applications.
  // SAFETY: mutation check: added `hasSource` to applicationPeople -> this test failed (Arjun's application has no person)
  it("a duplicate merge leaves the trail whole, and each stage change's application still has its person", async () => {
    const before = (await trail()).map((e) => e.id);
    await withWorkspace(app, w1, (tx) => applicationRecords.move(tx, w1, arjun, sara));
    const after = await trail();
    expect(after.map((e) => e.id)).toEqual(before);
    const people = new Map(
      (await withWorkspace(app, w1, (tx) => applicationPeople(tx, w1, jobId))).map((a) => [
        a.applicationId,
        a.personId,
      ]),
    );
    expect(new Set(ofAction(after, 'application.stage_changed').map((e) => people.get(e.subject.id)))).toEqual(
      new Set([sara, arjun]),
    );
  });
});

// AIV-P1-209: on PostgreSQL, the refusals of `ranking.export` and that the audit table accepts the new action.
describe('Scenario: The ranking export is job-scoped and audited (AIV-P1-209)', () => {
  let rankJob: string;
  beforeAll(async () => {
    ({ id: rankJob } = await as(ZAID, w1, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Data Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    ));
    await as(ALEX, w1, async (ctx) => {
      for (const userId of [HASSAN, RAMI]) await workspaces.grantJobAccess(ctx, { userId, jobId: rankJob });
    });
  });

  // SAFETY: mutation check: added hiring_owner and interviewer to ranking.export -> this test failed (they were let through)
  it("is refused to the job's hiring owner and an interviewer, and the audit table takes the entry for a recruiter", async () => {
    for (const userId of [HASSAN, RAMI]) await expect(exportRanking(userId, rankJob)).rejects.toThrow(ForbiddenError);
    expect(await exported()).toHaveLength(0);
    await exportRanking(ZAID, rankJob);
    // The new action passes the CHECK constraint (migration 0067).
    expect(await exported()).toEqual([{ actor_id: ZAID, subject_id: rankJob, after: { rows: 3 } }]);
  });

  it('finds no such job in another workspace, and writes no audit entry there', async () => {
    const { id: other } = await workspaces.createWorkspace({
      name: 'Rival Hiring Co',
      company: 'Rival Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    });
    expect(await exportRanking(ALEX, rankJob, other)).toBeNull();
    expect(await exported()).toHaveLength(1);
    const none = await admin.execute(
      sql`select 1 from audit.entry where workspace_id = ${other} and action = 'ranking.exported'`,
    );
    expect(none).toHaveLength(0);
  });
});

/** A synthetic applicant by name, for the closed-job checks (AIV-P1-478). */
const person = (name: string) => ({
  displayName: name,
  identifiers: [{ type: 'email' as const, value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
  synthetic: true,
});

// AIV-P1-478: on PostgreSQL, a closed job refuses what adds to it or contacts someone about it, in each module that
// owns the command; viewing and the audit trail stay open, and reopening lifts the lock.
describe('Scenario: A closed job is locked (AIV-P1-478)', () => {
  const refused = expect.objectContaining({ name: 'JobClosedError' });

  // SAFETY: mutation check: removed `await jobOpen(ctx, input.jobId)` from intake's receive -> this test failed (Rana's CV was taken)
  it('refuses a CV, an upload link, a pack, a share and a details edit, writes nothing, and takes them again once reopened', async () => {
    await as(ZAID, w1, (ctx) => jobs.closeJob(ctx, jobId, 'Synthetic: role filled.'));
    const [pack] = await as(ZAID, w1, (ctx) => decisions.listPacks(ctx, jobId));
    if (!pack) throw new Error('No pack on the job');
    const before = await admin.execute(sql`select count(*)::int as n from audit.entry where workspace_id = ${w1}`);
    await expect(
      as(ZAID, w1, (ctx) =>
        intake.receiveApplication(ctx, { jobId, person: person('Rana Khoury'), source: 'careers_page' }),
      ),
    ).rejects.toEqual(refused);
    await expect(as(ZAID, w1, (ctx) => intake.issueUploadLink(ctx, jobId))).rejects.toEqual(refused);
    await expect(
      as(ZAID, w1, (ctx) =>
        decisions.createPack(ctx, { reason: 'Second look', jobId, name: 'Again', members: [{ candidateId: sara }] }),
      ),
    ).rejects.toEqual(refused);
    await expect(
      as(ZAID, w1, (ctx) =>
        decisions.sharePack(ctx, {
          reason: 'Client review',
          packId: pack.id,
          recipients: [
            {
              name: 'Gulf Retail Group (synthetic)',
              email: 'cfo@example.com',
              view: { members: [{ candidateId: sara }] },
            },
          ],
        }),
      ),
    ).rejects.toEqual(refused);
    await expect(
      as(ZAID, w1, (ctx) =>
        jobs.updateJobDetails(ctx, jobId, { title: 'Renamed', description: 'Synthetic.', location: null }),
      ),
    ).rejects.toEqual(refused);
    expect(await admin.execute(sql`select count(*)::int as n from audit.entry where workspace_id = ${w1}`)).toEqual(
      before,
    );
    // Viewing and the trail stay open.
    expect((await trail()).length).toBeGreaterThan(0);

    await as(ZAID, w1, (ctx) => jobs.reopenJob(ctx, jobId, 'Synthetic: one more place.'));
    await as(ZAID, w1, (ctx) =>
      intake.receiveApplication(ctx, { jobId, person: person('Rana Khoury'), source: 'careers_page' }),
    );
  });
});

// AIV-P1-745 (ADR-021 point 5): "who looked at Sara from Claude" is answered by the export, the log holds ids only.
/** The guard's entry, as `mcpTool` writes it (apps/web/src/server/mcp.ts). */
const connectorUsed = (tool: string, subject: { type: 'job' | 'candidate'; id: string }, after = {}) =>
  as(ZAID, w1, (ctx) =>
    audit.record(
      { tx: ctx.tx, workspaceId: w1, actor: { type: 'user', id: ZAID } },
      { action: 'connector.tool_called', subject, after: { ...after, tool, client: 'Claude' } },
    ),
  );
/** The file as the route downloads it, through the app's own service. */
const connectorRows = async (id: string) => {
  Object.assign(web, { db: app, workspaces, jobs, assessment });
  const path = join(import.meta.dirname, '../../../apps/web/src/features/audit-trail/services/exportAuditTrail.ts');
  const { exportAuditTrail } = await import(/* @vite-ignore */ path);
  const file = (await as(ZAID, w1, (ctx) => exportAuditTrail(ctx, id, NOW))) as { csv: string };
  return file.csv.split('\r\n').filter((line) => line.includes('Used from'));
};

describe('Scenario: Connector rows are on the job’s audit export and name the candidate like every other row', () => {
  // SAFETY: mutation check: the export's `about` ignored a candidate subject -> this test failed (the row read as an id)
  it('names the candidate at export, while the stored entries hold opaque ids only, and no other job lists them', async () => {
    const other = await as(ZAID, w1, (ctx) =>
      jobs.createJob(ctx, {
        title: 'QA Automation Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    );
    await connectorUsed('get_ranking', { type: 'job', id: jobId }, { count: 3 });
    await connectorUsed('get_candidate_evidence', { type: 'candidate', id: sara }, { jobId });

    const [ranking, evidenceRow, ...more] = await connectorRows(jobId);
    expect(more).toEqual([]);
    for (const [row, about, tool] of [
      [ranking, 'Job', 'Show a job’s ranking'],
      [evidenceRow, 'Sara Al Qahtani', 'Show a candidate’s evidence'],
    ]) {
      expect(row).toContain('"2026-11-18 13:30:00"');
      expect(row).toContain('"Ayesha Perera"');
      expect(row).toContain(`"${about}"`);
      expect(row).toContain(`"Used from Claude: ${tool}"`);
    }
    const stored = await admin.execute(
      sql`select subject_id, note, before, after from audit.entry where action = 'connector.tool_called'`,
    );
    expect(stored).toHaveLength(2);
    expect(JSON.stringify(stored)).not.toMatch(/Sara|Al Qahtani/);
    expect(await connectorRows(other.id)).toEqual([]);
  });
});

// AIV-P1-725: nothing about a closed job is edited and no candidate is read or assessed again until it is reopened.
describe('Feature: A closed job is read-only until it is reopened (AIV-P1-725)', () => {
  let closed: string;
  let versionId: string;
  let candidateId: string;
  // The newest CV is the one with the highest (UUIDv7) id.
  const failedCv = '0190d4a2-0000-7000-8000-000000000c51';
  const parsedCv = '0190d4a2-0000-7000-8000-000000000c52';
  const guide = {
    successStatement: 'Ships it.',
    competencies: [competency('LLM systems', 100, 'mandatory')],
  };
  // In an order that works one after another on an open job, which the last test runs.
  const actions: [string, () => Promise<unknown>][] = [
    [
      'return the rubric',
      () => as(HASSAN, w1, (ctx) => jobs.returnRubric(ctx, versionId, 'Synthetic: split the weights.')),
    ],
    ['save the rubric', () => as(ZAID, w1, (ctx) => jobs.saveRubric(ctx, closed, guide))],
    ['submit the rubric', () => as(ZAID, w1, (ctx) => jobs.submitRubric(ctx, versionId))],
    ['approve the rubric', () => as(ZAID, w1, (ctx) => jobs.approveRubric(ctx, versionId, 'Synthetic: agreed.'))],
    ['change the hiring owner', () => as(ALEX, w1, (ctx) => jobs.changeHiringOwner(ctx, closed, ALEX))],
    ['Re-read CV and links', () => as(ZAID, w1, (ctx) => evidence.rereadCv(ctx, { candidateId, jobId: closed }))],
    ['Try again (CV read)', () => as(ZAID, w1, (ctx) => evidence.retryCvParse(ctx, failedCv, closed))],
    ['Try again (mapping)', () => as(ZAID, w1, (ctx) => evidence.retryMapping(ctx, candidateId, closed))],
    ['Re-assess', () => as(ZAID, w1, (ctx) => evidence.reassess(ctx, candidateId, closed))],
  ];
  /** Everything the actions could write or queue. */
  const stored = async () => [
    ...(await admin.execute(sql`select
      (select count(*)::int from audit.entry) as audited,
      (select count(*)::int from jobs.outbox) as jobs_queued,
      (select count(*)::int from evidence.outbox) as evidence_queued,
      (select json_agg(v order by v.id)::text from jobs.rubric_version v where v.job_id = ${closed}) as versions,
      (select row_to_json(j)::text from jobs.job j where j.id = ${closed}) as job,
      (select json_agg(c order by c.source_id)::text from evidence.cv_parse c) as parses,
      (select json_agg(f)::text from evidence.mapping_failure f) as failures`)),
  ];

  beforeAll(async () => {
    closed = (
      await as(ZAID, w1, (ctx) =>
        jobs.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    await as(ALEX, w1, (ctx) => jobs.changeHiringOwner(ctx, closed, HASSAN));
    versionId = (await as(ZAID, w1, (ctx) => jobs.saveRubric(ctx, closed, guide))).id;
    await as(ZAID, w1, (ctx) => jobs.submitRubric(ctx, versionId));
    candidateId = (
      await as(ZAID, w1, (ctx) =>
        intake.receiveApplication(ctx, { jobId: closed, person: person('Omar Haddad'), source: 'careers_page' }),
      )
    ).personId;
    // An older CV that failed to read, a newer one that was read, and a mapping that failed for good.
    for (const [id, state, at] of [
      [failedCv, 'failed', '2026-11-16T09:00:00Z'],
      [parsedCv, 'parsed', '2026-11-17T09:00:00Z'],
    ] as const) {
      await admin.execute(sql`insert into evidence.source
        (id, workspace_id, candidate_id, kind, label, blob_file_id, captured_at, synthetic, created_at)
        values (${id}, ${w1}, ${candidateId}, 'cv', 'CV', gen_random_uuid(), ${at}, true, ${at})`);
      await admin.execute(sql`insert into evidence.cv_parse (workspace_id, source_id, candidate_id, status, requested_at)
        values (${w1}, ${id}, ${candidateId}, ${state}, ${at})`);
    }
    await admin.execute(sql`insert into evidence.mapping_failure (workspace_id, candidate_id, job_id, failed_at)
      values (${w1}, ${candidateId}, ${closed}, ${NOW.toISOString()})`);
    await as(ZAID, w1, (ctx) => jobs.closeJob(ctx, closed, 'Synthetic: role filled.'));
  });

  // SAFETY: mutation check: removed assertJobOpen from cvParse.ts and from the rubric actions and changeHiringOwner in
  // jobs.ts -> all nine rows of this test failed (each action went through)
  it.each(actions)(
    'Scenario: A closed job refuses "%s" on the server, and nothing is written or queued',
    async (_, run) => {
      const before = await stored();
      await expect(run()).rejects.toMatchObject({
        name: 'JobClosedError',
        message: 'This job is closed. Reopen it to make changes.',
      });
      expect(await stored()).toEqual(before);
    },
  );

  it('Scenario: A reopened job is open for changes again', async () => {
    await as(ZAID, w1, (ctx) => jobs.reopenJob(ctx, closed, 'Synthetic: one more place.', '2027-01-31'));
    for (const [, run] of actions) await run();
    await as(ZAID, w1, (ctx) =>
      jobs.updateJobDetails(ctx, closed, { title: 'Senior AI Engineer II', description: 'Synthetic.', location: null }),
    );
  });

  it('Scenario: Decisions stay possible on a closed job: a decision and a hire are recorded', async () => {
    const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, closed));
    if (!rubric) throw new Error('No approved rubric');
    const packId = await as(ZAID, w1, async (ctx) => {
      await assessment.assessCandidate(ctx, {
        candidateId,
        jobId: closed,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: [],
      });
      const pack = { reason: 'Shortlist', jobId: closed, name: 'Last place', members: [{ candidateId }] };
      return (await decisions.createPack(ctx, pack)).packId;
    });
    await as(ZAID, w1, (ctx) => jobs.closeJob(ctx, closed, 'Synthetic: role filled.'));
    await as(ZAID, w1, (ctx) =>
      decisions.recordDecisions(ctx, {
        packId,
        decisions: [{ candidateId, decision: 'advance', note: 'Synthetic: strong work sample.' }],
      }),
    );
    await as(ZAID, w1, (ctx) =>
      decisions.recordHire(ctx, { packId, candidateId, reason: 'Synthetic: offer accepted.' }),
    );
    expect((await as(ZAID, w1, (ctx) => decisions.getPack(ctx, packId)))?.hires).toHaveLength(1);
  });
});
