import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery } from '@credalent/db/consumer';
import { DecisionsRecordedV1, type DecisionsContract } from '@credalent/decisions';
import { createDecisions, readDecisionsAsSystem } from '@credalent/decisions/composition';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  createApplicationReads,
  createCandidateJobResolver,
  createDecisionStageHandler,
  createIntake,
} from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-034 (pilot gate #148): "Every decision is traceable". One role is driven through the real contracts (add job,
// approve rubric, assess, interview score change, decide, hire) and the workspace's audit rows are read the way an
// export would read them (a select over audit.entry, oldest first). Every rubric approval, score change, decision and
// hire must name a person, a time and a reason, and nothing may be rejected without a person's recorded decision.
// No workspace audit export exists yet: the readers are listFor (per subject) and the operator console (platform log).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin, creator of the workspace
const ZAID = '0190d4a2-0000-7000-8000-000000002a1d'; // recruiter: approves, assesses, decides, records the hire
const INTERVIEW = '0190d4a2-0000-7000-8000-0000000000e1';
const NOW = new Date('2026-11-18T09:30:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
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

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

type Row = {
  action: string;
  actor_type: string;
  actor_id: string | null;
  occurred_at: Date | null;
  note: string | null;
  subject_id: string;
  after: { decision?: string; stage?: string } | null;
};
/** The export query: every row of the workspace's trail. */
const trail = () =>
  admin.execute<Row>(
    sql`select action, actor_type, actor_id, occurred_at, note, subject_id, after from audit.entry
      where workspace_id = ${w1} order by occurred_at, seq`,
  );
const ofAction = (rows: Row[], ...actions: string[]) => rows.filter((r) => actions.includes(r.action));
const named = (r: Row) => r.actor_type === 'user' && !!r.actor_id && !!r.occurred_at;
const reasoned = (r: Row) => !!r.note?.trim();

const competency = (name: string, weightPercent: number, type: 'mandatory' | 'desirable') => ({
  name,
  evidenceExpected: 'A work sample',
  weightPercent,
  levelNeeded: 3,
  type,
  origin: 'from_description' as const,
});
/** Save, send and approve a two-competency rubric through the contract, as the recruiter, with the given reason. */
const approve = async (reason?: string) => {
  const saved = await as(ZAID, w1, (ctx) =>
    jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable AI features.',
      competencies: [competency('LLM systems', 60, 'mandatory'), competency('Cost control', 40, 'desirable')],
    }),
  );
  const sent = await as(ZAID, w1, (ctx) => jobs.submitRubric(ctx, saved.id));
  await as(ZAID, w1, (ctx) => jobs.approveRubric(ctx, sent.id, sent.revision, undefined, reason));
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app, () => NOW);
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
    createApplicationReads().candidatesForJob,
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
      (${w1}, ${ZAID}, 'recruiter', 'active')`),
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
    const apply = (name: string) =>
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
        const snapshot = await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
        });
        return { personId, snapshotId: snapshot.id };
      });
    const first = await apply('Sara Al Qahtani');
    sara = first.personId;
    arjun = (await apply('Arjun Menon')).personId;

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
      audit: createAudit(app, () => NOW),
    });
    await createConsumer({ db: app, queue: 'assessment', handlers: [handler], now: () => NOW }).handle(delivery);
    await as(ZAID, w1, (ctx) =>
      decisions.recordHire(ctx, { packId, candidateId: sara, reason: 'Offer accepted after Round 2.' }),
    );
  }, 120_000);

  // SAFETY: mutation check: wrote hire.recorded with actor { type: 'system' } instead of the recruiter -> this test failed (hire row not named)
  it('every rubric approval, score change, decision and hire names a person and a time, and carries a reason', async () => {
    const covered = ofAction(await trail(), 'rubric.approved', 'score.changed', 'decision.recorded', 'hire.recorded');
    // One approval; two first assessments and the interview change; two decisions; one hire.
    expect(covered.map((r) => r.action).toSorted()).toEqual(
      [
        'rubric.approved',
        ...Array<string>(3).fill('score.changed'),
        ...Array<string>(2).fill('decision.recorded'),
        'hire.recorded',
      ].toSorted(),
    );
    for (const r of covered) expect([r.action, named(r), reasoned(r)]).toEqual([r.action, true, true]);
  });

  // SAFETY: mutation check: wrote the application.stage_changed audit with actor { type: 'system' } instead of the deciding user -> this test failed (stage change not named)
  it('no candidate is rejected without a person: the one move to not_advanced follows a user-recorded do_not_advance decision with a reason', async () => {
    const rows = await trail();
    const rejected = rows.filter((r) => r.action === 'application.stage_changed' && r.after?.stage === 'not_advanced');
    expect(rejected).toHaveLength(1);
    for (const r of rejected) {
      expect([named(r), reasoned(r)]).toEqual([true, true]);
      // The stage change is about the application; the decision is about the person.
      const [owner] = await admin.execute<{ person_id: string }>(
        sql`select person_id from intake.application where id = ${r.subject_id}`,
      );
      const decision = ofAction(rows, 'decision.recorded').find((d) => d.subject_id === owner?.person_id);
      expect(decision?.after?.decision).toBe('do_not_advance');
      expect(decision && named(decision) && reasoned(decision)).toBe(true);
    }
    // And the reverse: no application sits in the rejected stage without such an audit row.
    const [stored] = await admin.execute<{ n: string }>(
      sql`select count(*) as n from intake.application where stage = 'not_advanced'`,
    );
    expect(Number(stored?.n)).toBe(rejected.length);
  });

  // FINDING (AIV-P2-034): rubric.approved is not in NOTE_REQUIRED (modules/audit/src/domain/entry.ts), and neither the jobs
  // module nor entry_note_check enforces a reason, so an approval through the contract is stored with no reason. Only the
  // web server action (decideRubric.ts) insists on one.
  // shortcut: the gap is open, `it.fails` passes while it is; when <follow-up ticket> adds rubric.approved to
  // NOTE_REQUIRED (and the migration) this starts failing: then make it a plain `it`.
  // It expects the audit module's own refusal, so an unrelated failure (save, submit) keeps it red.
  it.fails('a rubric approval without a reason is refused with note_required', async () => {
    await expect(approve()).rejects.toMatchObject({ code: 'note_required' });
  });
});
