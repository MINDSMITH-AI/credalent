import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery } from '@credalent/db/consumer';
import { DecisionChangedV1, DecisionsRecordedV1, HireCompletedV1, type DecisionsContract } from '@credalent/decisions';
import { createDecisions, latestDecisionAsSystem, readDecisionsAsSystem } from '@credalent/decisions/composition';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createInsights, createHireHandler, createShortlistHandler } from '@credalent/insights/composition';
import { createDecisionStageHandler, createIntake, readApplicationIdAsSystem } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobHiringOwnerAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-012 and AIV-P1-217 acceptance scenarios against real PostgreSQL, as the non-owner aivera_app role (ADR-004,
// ADR-005): the recruiter records the pack's decisions, and intake's DecisionsRecorded.v1 consumer, wired as apps/backend/worker
// wires it, moves the stages once. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin, creator of W1
const ZAID = '0190d4a2-0000-7000-8000-000000002a1d'; // recruiter, not an admin: records the decisions
const HASSAN = '0190d4a2-0000-7000-8000-0000000a55a0'; // Head of Engineering, hiring owner named on Senior AI Engineer
const FAISAL = '0190d4a2-0000-7000-8000-0000000fa15a'; // hiring owner granted only another job
const LINA = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer granted Senior AI Engineer
const OMAR = '0190d4a2-0000-7000-8000-00000000a6e0'; // admin, creator of W2
const NOW = new Date('2026-11-18T09:30:00.000Z');
const WHY = 'Strong on the two heaviest competencies; probe cost in Round 2.';
const ARJUN_WHY = 'Retrieval evidence is short of the level the job needs.';
const HUDA_WHY = 'Mandatory product judgement evidence requested first.';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let audit: AuditContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let decisions: DecisionsContract;
let w1: string;
let w2: string;
let jobId: string;
let sara: string;
let arjun: string;
let huda: string;
let packId: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const count = async (table: string) =>
  Number((await admin.execute<{ n: string }>(sql`select count(*) as n from ${sql.raw(table)}`))[0]?.n);

/** Everything that could reach a candidate: notifications.* and every outbox but the decisions one. */
async function sideEffects() {
  const tables = await admin.execute<{ name: string }>(sql`
    select schemaname || '.' || tablename as name from pg_tables
    where schemaname = 'notifications' or (tablename = 'outbox' and schemaname <> 'decisions') order by 1`);
  const counts: Record<string, number> = {};
  for (const { name } of tables) counts[name] = await count(name);
  return counts;
}

const stageOf = async (personId: string) =>
  (await as(ALEX, w1, (ctx) => intake.listApplicationsForJob(ctx, jobId))).find((a) => a.personId === personId)?.stage;
const stageAudits = () =>
  admin.execute<{ actor_type: string; actor_id: string; note: string; before: unknown; after: unknown }>(
    sql`select actor_type, actor_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, before, after from audit.entry
      where action = 'application.stage_changed' order by occurred_at, id`,
  );

/** The DecisionsRecorded.v1 the record wrote, as the relay sends it. */
async function recorded(): Promise<Envelope> {
  const [row] = await admin.execute<{ id: string; payload: unknown; occurred_at: Date }>(
    sql`select id, payload, occurred_at from decisions.outbox where type = 'DecisionsRecorded.v1'`,
  );
  if (!row) throw new Error('No DecisionsRecorded.v1 in decisions.outbox');
  const occurredAt = new Date(row.occurred_at).toISOString();
  return {
    id: row.id,
    type: 'DecisionsRecorded.v1',
    workspaceId: w1,
    payload: row.payload,
    occurredAt,
    correlationId: null,
  };
}

/** Delivers the envelope as Service Bus would, to the consumer as apps/backend/worker wires it; returns the settlement. */
async function deliver(envelope: Envelope) {
  const settled: string[] = [];
  const delivery: Delivery = {
    body: envelope,
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  const handler = createDecisionStageHandler({ event: DecisionsRecordedV1, decisionsOf: readDecisionsAsSystem, audit });
  await createConsumer({ db: app, queue: 'assessment', handlers: [handler], now: () => NOW }).handle(delivery);
  return settled;
}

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
  evidence = createEvidence(workspaces, audit, () => NOW);
  assessment = createAssessment(workspaces, audit, jobs, () => NOW);
  decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  const newWorkspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  w1 = await newWorkspace('Demo Hiring Co', ALEX);
  w2 = await newWorkspace('Gulf Talent Partners', OMAR);
  await withWorkspace(app, w1, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values
        (${w1}, ${ZAID}, 'recruiter', 'active'), (${w1}, ${HASSAN}, 'hiring_owner', 'active'),
        (${w1}, ${FAISAL}, 'hiring_owner', 'active'), (${w1}, ${LINA}, 'interviewer', 'active')`,
    ),
  );

  // Background: "Senior AI Engineer" owned by the Head of Engineering, and "Round 2 shortlist: Senior AI Engineer".
  ({ id: jobId } = await as(ALEX, w1, (ctx) =>
    jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Senior AI Engineer, synthetic.',
      synthetic: true,
      hiringOwnerUserId: HASSAN,
    }),
  ));
  const { id: otherJob } = await as(ALEX, w1, (ctx) =>
    jobs.createJob(ctx, {
      title: 'Platform Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Synthetic.',
      synthetic: true,
    }),
  );
  await as(ALEX, w1, async (ctx) => {
    await workspaces.grantJobAccess(ctx, { userId: LINA, jobId });
    await workspaces.grantJobAccess(ctx, { userId: FAISAL, jobId: otherJob });
    const saved = await jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'LLM systems in production',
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
  });
  const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, jobId));
  if (!rubric) throw new Error('No approved rubric');
  const applyAndAssess = (name: string) =>
    as(ALEX, w1, async (ctx) => {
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
            competencies: [{ jobId, competencyId: rubric.competencies[0]?.id ?? '', level: 4 }],
          },
        ],
        synthetic: true,
      });
      await assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
      });
      return personId;
    });
  sara = await applyAndAssess('Sara Al Qahtani');
  arjun = await applyAndAssess('Arjun Menon');
  huda = await applyAndAssess('Huda Al Mansoori');
  ({ packId } = await as(ZAID, w1, (ctx) =>
    decisions.createPack(ctx, {
      reason: 'Shortlist for the hiring decision',
      jobId,
      name: 'Round 2 shortlist: Senior AI Engineer',
      members: [{ candidateId: sara }, { candidateId: arjun }, { candidateId: huda }],
    }),
  ));
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const choices = {
  get decisions() {
    return [
      { candidateId: sara, decision: 'advance' as const, note: WHY },
      // AIV-P1-272: each candidate's decision carries its own reason.
      { candidateId: arjun, decision: 'do_not_advance' as const, note: ARJUN_WHY },
      { candidateId: huda, decision: 'hold' as const, note: HUDA_WHY },
    ];
  },
};

describe('Scenario: The server refuses anyone else, whatever the page shows (AIV-P1-217)', () => {
  // SAFETY: mutation check: re-added hiring_owner to decision.record -> this test failed (Hassan's decisions stored)
  it('the named hiring owner and an interviewer get 403, a hiring owner not granted the job and another workspace find no pack; nothing is stored', async () => {
    const input = { packId, decisions: choices.decisions };
    await expect(as(HASSAN, w1, (ctx) => decisions.recordDecisions(ctx, input))).rejects.toThrow(ForbiddenError);
    await expect(as(LINA, w1, (ctx) => decisions.recordDecisions(ctx, input))).rejects.toThrow(ForbiddenError);
    await expect(as(FAISAL, w1, (ctx) => decisions.recordDecisions(ctx, input))).rejects.toMatchObject({
      code: 'pack_not_found',
    });
    await expect(as(OMAR, w2, (ctx) => decisions.recordDecisions(ctx, input))).rejects.toMatchObject({
      code: 'pack_not_found',
    });
    expect([
      await count('decisions.decision'),
      await count("decisions.outbox where type = 'DecisionsRecorded.v1'"),
      await count("audit.entry where action = 'decision.recorded'"),
    ]).toEqual([0, 0, 0]);
    // The page's controls: the recruiter and the admin record, the hiring owner reviews.
    expect((await as(ZAID, w1, (ctx) => decisions.getPack(ctx, packId)))?.mayDecide).toBe(true);
    expect((await as(ALEX, w1, (ctx) => decisions.getPack(ctx, packId)))?.mayDecide).toBe(true);
    expect((await as(HASSAN, w1, (ctx) => decisions.getPack(ctx, packId)))?.mayDecide).toBe(false);
  });
});

/** Every event type in decisions.outbox, sorted. */
const outboxTypes = async () =>
  (await admin.execute<{ type: string }>(sql`select type from decisions.outbox`)).map((r) => r.type).toSorted();

describe('Scenario: Record decisions, and No candidate is contacted', () => {
  let before: Awaited<ReturnType<typeof sideEffects>>;
  let typesBefore: string[];
  beforeAll(async () => {
    before = await sideEffects();
    typesBefore = await outboxTypes();
    await as(ZAID, w1, (ctx) => decisions.recordDecisions(ctx, { packId, decisions: choices.decisions }));
  });

  // SAFETY: mutation check: publishDecisionsRecorded also enqueued EmailQueued.v1 to notifications.outbox -> this test failed (notifications.outbox 0 -> 1)
  it('the record writes exactly one event, DecisionsRecorded.v1, and nothing that could reach a candidate', async () => {
    expect(await outboxTypes()).toEqual([...typesBefore, 'DecisionsRecorded.v1'].toSorted());
    expect(await sideEffects()).toEqual(before);
  });

  it('three decisions stored with the recruiter and the time, each audited with the decision', async () => {
    const entries = await admin.execute<{ actor_id: string; occurred_at: Date; after: { decision: string } }>(
      sql`select actor_id, occurred_at, after from audit.entry where action = 'decision.recorded' order by subject_id`,
    );
    expect(entries).toHaveLength(3);
    for (const e of entries) expect([e.actor_id, new Date(e.occurred_at).getTime()]).toEqual([ZAID, NOW.getTime()]);
    expect(entries.map((e) => e.after.decision).toSorted()).toEqual(['advance', 'do_not_advance', 'hold']);
  });

  // AIV-P1-272: the audit says why each person was advanced, held or not advanced.
  it('Scenario: Each decision is audited with its own reason, and stored with it', async () => {
    const reasons = { [sara]: WHY, [arjun]: ARJUN_WHY, [huda]: HUDA_WHY };
    const audited = await admin.execute<{ subject_id: string; note: string }>(
      sql`select subject_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note from audit.entry where action = 'decision.recorded'`,
    );
    expect(Object.fromEntries(audited.map((e) => [e.subject_id, e.note]))).toEqual(reasons);
    const stored = await admin.execute<{ candidate_id: string; note: string }>(
      sql`select candidate_id, note from decisions.decision where pack_id = ${packId}`,
    );
    expect(Object.fromEntries(stored.map((d) => [d.candidate_id, d.note]))).toEqual(reasons);
  });

  // SAFETY: mutation check: the stage handler also enqueued ApplicationReceived.v1 to intake.outbox -> this test failed (intake.outbox changed)
  // SAFETY: mutation check: a random inbox consumer name and no `application.stage === to` skip in applyDecisions -> this test failed (6 stage audits, not 2)
  it('their stages move once, even delivered again: Sara to "Round 2 shortlist", Arjun to "Not advanced", Huda held', async () => {
    const event = await recorded();
    const from = await stageOf(sara);
    expect(await deliver(event)).toEqual(['complete']);
    expect([await stageOf(sara), await stageOf(arjun), await stageOf(huda)]).toEqual([
      'round2_shortlist',
      'not_advanced',
      from,
    ]);
    // The same message again (the inbox), and the same event as a new message (each is at its stage already).
    expect(await deliver(event)).toEqual(['complete']);
    expect(await deliver({ ...event, id: crypto.randomUUID() })).toEqual(['complete']);
    const audits = await stageAudits();
    expect(audits).toHaveLength(2);
    for (const a of audits) expect([a.actor_type, a.actor_id]).toEqual(['user', ZAID]);
    // Each stage change carries its own candidate's reason.
    expect(audits.map((a) => a.note).toSorted()).toEqual([ARJUN_WHY, WHY].toSorted());
    expect(audits.map((a) => a.after)).toEqual(
      expect.arrayContaining([
        // The candidate, so the reason can be erased with them (ADR-025).
        { stage: 'round2_shortlist', jobId, packId, candidateId: sara },
        { stage: 'not_advanced', jobId, packId, candidateId: arjun },
      ]),
    );
    // Nothing reaches a candidate: no notification, and no event in any other module's outbox.
    expect(await sideEffects()).toEqual(before);
  });
});

describe('Scenario: Not advanced candidates stay visible', () => {
  it('Arjun stays in the ranking with stage "Not advanced" and can be added to a later pack', async () => {
    const ranking = await as(ZAID, w1, (ctx) => assessment.listRanking(ctx, jobId));
    expect(ranking.status === 'ranked' && ranking.rows.map((r) => r.candidateId)).toContain(arjun);
    expect(await stageOf(arjun)).toBe('not_advanced');
    const later = await as(ZAID, w1, (ctx) =>
      decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId,
        name: 'Round 2 reserve',
        members: [{ candidateId: arjun }],
      }),
    );
    expect(
      (await as(ZAID, w1, (ctx) => decisions.getPack(ctx, later.packId)))?.members.map((m) => m.candidateId),
    ).toEqual([arjun]);
  });
});

describe('intake.inbox row-level security (ADR-005)', () => {
  // SAFETY: mutation check: CREATE POLICY leak ON intake.inbox USING (true) in migration 0007 -> this test failed (W1's rows read in W2)
  it('with no WHERE clause, W2 and a query with no workspace read none of W1’s handled messages', async () => {
    expect(await withWorkspace(app, w1, async (tx) => (await tx.execute(sql`select 1 from intake.inbox`)).length)).toBe(
      2,
    );
    expect(await withWorkspace(app, w2, async (tx) => (await tx.execute(sql`select 1 from intake.inbox`)).length)).toBe(
      0,
    );
    expect(await app.transaction(async (tx) => (await tx.execute(sql`select 1 from intake.inbox`)).length)).toBe(0);
  });
});

// AIV-P2-032: the recruiter records the hire on the decided pack; the insights consumer counts it.
const hireSara = () => ({ packId, candidateId: sara, reason: 'Offer accepted after Round 2.' });
const hireEvent = async (): Promise<Envelope> => {
  const [row] = await admin.execute<{ id: string; payload: unknown; occurred_at: Date }>(
    sql`select id, payload, occurred_at from decisions.outbox where type = 'HireCompleted.v1'`,
  );
  if (!row) throw new Error('No HireCompleted.v1 in decisions.outbox');
  const occurredAt = new Date(row.occurred_at).toISOString();
  return {
    id: row.id,
    type: 'HireCompleted.v1',
    workspaceId: w1,
    payload: row.payload,
    occurredAt,
    correlationId: null,
  };
};
const deliverHire = async (envelope: Envelope) => {
  const settled: string[] = [];
  const handler = createHireHandler({ event: HireCompletedV1, applicationOf: readApplicationIdAsSystem });
  await createConsumer({ db: app, queue: 'assessment', handlers: [handler], now: () => NOW }).handle({
    body: envelope,
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  });
  return settled;
};

describe('Feature: Record hire completion and count interviews per completed hire', () => {
  // SAFETY: mutation check: re-added hiring_owner to decision.record -> this test failed (Hassan's hire stored)
  it('the hiring owner and an interviewer get 403 on a hire and nothing changes (AIV-P1-217)', async () => {
    await expect(as(HASSAN, w1, (ctx) => decisions.recordHire(ctx, hireSara()))).rejects.toThrow(ForbiddenError);
    await expect(as(LINA, w1, (ctx) => decisions.recordHire(ctx, hireSara()))).rejects.toThrow(ForbiddenError);
    expect([
      await count('decisions.hire'),
      await count("decisions.outbox where type = 'HireCompleted.v1'"),
      await count("audit.entry where action = 'hire.recorded'"),
    ]).toEqual([0, 0, 0]);
  });

  it('a candidate not advanced on the pack cannot be recorded hired', async () => {
    await expect(
      as(ZAID, w1, (ctx) => decisions.recordHire(ctx, { ...hireSara(), candidateId: arjun })),
    ).rejects.toMatchObject({ code: 'not_advanced' });
  });

  it('Scenario: Recording a hire makes the metric observed, audited, and contacts nobody', async () => {
    const before = await sideEffects();
    // 11 interviews held on the job (submitted scorecards); 2 more cancelled before they took place, never completed.
    await admin.execute(sql`insert into insights.interview (workspace_id, interview_id, job_id, completed_at)
      select ${w1}, gen_random_uuid(), ${jobId}, ${NOW.toISOString()} from generate_series(1, 11)`);
    await admin.execute(sql`insert into insights.interview (workspace_id, interview_id, job_id)
      select ${w1}, gen_random_uuid(), ${jobId} from generate_series(1, 2)`);
    expect(await as(ZAID, w1, (ctx) => decisions.recordHire(ctx, hireSara()))).toEqual({ recordedAt: NOW });
    const [entry] = await admin.execute<{ actor_id: string; occurred_at: Date; note: string; subject_id: string }>(
      sql`select actor_id, occurred_at, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, subject_id from audit.entry where action = 'hire.recorded'`,
    );
    expect([entry?.actor_id, new Date(entry?.occurred_at ?? 0).getTime(), entry?.note, entry?.subject_id]).toEqual([
      ZAID,
      NOW.getTime(),
      'Offer accepted after Round 2.',
      sara,
    ]);
    // Recording a hire contacts nobody: no notification, nothing in any other module's outbox.
    expect(await sideEffects()).toEqual(before);
    expect((await as(HASSAN, w1, (ctx) => decisions.getPack(ctx, packId)))?.hires.map((h) => h.candidateId)).toEqual([
      sara,
    ]);
    await expect(as(ZAID, w1, (ctx) => decisions.recordHire(ctx, hireSara()))).rejects.toMatchObject({
      code: 'hire_recorded',
    });
    // AIV-P2-154: the "Hired" filter's read: this workspace's hires, for admins and recruiters only.
    expect(await as(ZAID, w1, (ctx) => decisions.listHiredCandidateIds(ctx))).toEqual([sara]);
    expect(await as(OMAR, w2, (ctx) => decisions.listHiredCandidateIds(ctx))).toEqual([]);
    // One job's hire, for whoever may view its candidates: the profile's "Hired".
    expect(await as(HASSAN, w1, (ctx) => decisions.listHiredCandidateIds(ctx, jobId))).toEqual([sara]);
    expect(await as(OMAR, w2, (ctx) => decisions.listHiredCandidateIds(ctx, jobId))).toEqual([]);
    // SAFETY: mutation check: removed authorize from listHiredCandidateIds -> the refusal below failed
    await expect(as(HASSAN, w1, (ctx) => decisions.listHiredCandidateIds(ctx))).rejects.toThrow(ForbiddenError);
    // Row-level security alone: no filter, in W2's scope.
    expect(await withWorkspace(app, w2, (tx) => tx.execute(sql`select 1 from decisions.hire`))).toHaveLength(0);

    // Scenario: The event is processed once (the inbox), and a resend of the same hire as a new message too (the key).
    const event = await hireEvent();
    expect(await deliverHire(event)).toEqual(['complete']);
    expect(await deliverHire(event)).toEqual(['complete']);
    expect(await deliverHire({ ...event, id: crypto.randomUUID() })).toEqual(['complete']);
    expect(await count('insights.hire')).toBe(1);

    // Scenario: Cancelled interviews do not count: 11, observed, 1 hire.
    const insights = createInsights(workspaces, audit);
    const { actual } = await as(ZAID, w1, (ctx) => insights.getMetric(ctx, 'interviews_per_completed_hire'));
    expect(actual).toEqual({ basis: 'observed', value: 11, sample: { n: 11, of: 1 }, note: 'small_sample' });
    // Held after the hire: it did not go into it, so the count stays 11.
    await admin.execute(sql`insert into insights.interview (workspace_id, interview_id, job_id, completed_at)
      values (${w1}, gen_random_uuid(), ${jobId}, ${new Date(NOW.getTime() + 86_400_000).toISOString()})`);
    expect((await as(ZAID, w1, (ctx) => insights.getMetric(ctx, 'interviews_per_completed_hire'))).actual.value).toBe(
      11,
    );
  });
});

// AIV-P1-515: turning a hold into a final decision, the only recorded decision that changes.
const stored = (candidateId: string) =>
  admin.execute<{ decision: string; note: string }>(
    sql`select decision, note from decisions.decision where pack_id = ${packId} and candidate_id = ${candidateId}`,
  );
const shortlistRow = () =>
  admin.execute<{ accepted: boolean; held: boolean; decided_at: Date }>(
    sql`select accepted, held, decided_at from insights.shortlist_decision where pack_id = ${packId} and candidate_id = ${huda}`,
  );
const envelopeOf = async (type: string): Promise<Envelope> => {
  const [row] = await admin.execute<{ id: string; payload: unknown; occurred_at: Date }>(
    sql`select id, payload, occurred_at from decisions.outbox where type = ${type}`,
  );
  if (!row) throw new Error(`No ${type} in decisions.outbox`);
  const occurredAt = new Date(row.occurred_at).toISOString();
  return { id: row.id, type, workspaceId: w1, payload: row.payload, occurredAt, correlationId: null };
};
const toInsights = async (type: string) => {
  const event = type === 'DecisionChanged.v1' ? DecisionChangedV1 : DecisionsRecordedV1;
  const settled: string[] = [];
  const handler = createShortlistHandler({
    event,
    decisionsOf: readDecisionsAsSystem,
    hiringOwnerOf: readJobHiringOwnerAsSystem,
  });
  await createConsumer({ db: app, queue: 'assessment', handlers: [handler], now: () => NOW }).handle({
    body: await envelopeOf(type),
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  });
  expect(settled).toEqual(['complete']);
};

describe('Scenario: A held candidate gets a final decision', () => {
  const LATER = 'Product judgement evidence arrived and was checked.';
  const advanceHuda = () => ({ packId, candidateId: huda, decision: 'advance' as const, reason: LATER });
  // SAFETY: mutation check: removed authorize(ctx, 'decision.record', job) from decideHold -> this test failed (Hassan changed the hold)
  it('a hiring owner, an interviewer and another workspace are refused; the hold stays', async () => {
    for (const userId of [HASSAN, LINA])
      await expect(as(userId, w1, (ctx) => decisions.decideHold(ctx, advanceHuda()))).rejects.toThrow(ForbiddenError);
    await expect(as(FAISAL, w1, (ctx) => decisions.decideHold(ctx, advanceHuda()))).rejects.toMatchObject({
      code: 'pack_not_found',
    });
    await expect(as(OMAR, w2, (ctx) => decisions.decideHold(ctx, advanceHuda()))).rejects.toMatchObject({
      code: 'pack_not_found',
    });
    expect(await stored(huda)).toEqual([{ decision: 'hold', note: HUDA_WHY }]);
  });

  // SAFETY: mutation check: dropped the `decision = 'hold'` condition from replaceHold and policy decision_hold_only
  // from migration 0022 -> this test failed (Arjun's decision changed)
  it('no other decision ever changes, in the use case or in the database', async () => {
    for (const candidateId of [sara, arjun])
      await expect(
        as(ZAID, w1, (ctx) => decisions.decideHold(ctx, { ...advanceHuda(), candidateId })),
      ).rejects.toMatchObject({ code: 'not_held' });
    // With the repository's conditions removed: the restrictive policy and the column grant still hold.
    const rewrite = (workspaceId: string, candidateId: string) =>
      withWorkspace(app, workspaceId, async (tx) =>
        tx.execute(
          sql`update decisions.decision set decision = 'advance' where candidate_id = ${candidateId} returning 1`,
        ),
      );
    expect(await rewrite(w1, arjun)).toHaveLength(0);
    // Another workspace cannot reach the held row either.
    expect(await rewrite(w2, huda)).toHaveLength(0);
    await expect(
      withWorkspace(app, w1, (tx) => tx.execute(sql`update decisions.decision set pack_id = pack_id`)),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await stored(arjun))[0]?.decision).toBe('do_not_advance');
    expect((await stored(huda))[0]?.decision).toBe('hold');
  });

  it('two changes at once: one wins, with both decisions audited, the one stage moved and nobody contacted', async () => {
    await toInsights('DecisionsRecorded.v1');
    const [first] = await shortlistRow();
    expect([first?.accepted, first?.held]).toEqual([false, true]);
    const stageBefore = await stageOf(huda);
    const before = await sideEffects();
    const pool = createDb(urlFor('aivera_app'), { max: 2 });
    const spaces = createWorkspaces(pool, audit);
    const change = (decision: 'advance' | 'do_not_advance') =>
      spaces.withWorkspace({ userId: ZAID }, w1, (ctx) => decisions.decideHold(ctx, { ...advanceHuda(), decision }));
    const results = await Promise.allSettled([change('advance'), change('do_not_advance')]);
    await pool.$client.end();
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'not_held' } });
    const winner = results[0]?.status === 'fulfilled' ? 'advance' : 'do_not_advance';
    expect(await stored(huda)).toEqual([{ decision: winner, note: LATER }]);

    const entries = await admin.execute<{
      actor_id: string;
      before: unknown;
      after: { decision: string };
      note: string;
    }>(
      sql`select actor_id, before, after, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note
        from audit.entry where action = 'decision.recorded' and subject_id = ${huda} and before is not null`,
    );
    expect(entries).toEqual([
      { actor_id: ZAID, before: { decision: 'hold' }, after: { packId, jobId, decision: winner }, note: LATER },
    ]);
    expect((await outboxTypes()).filter((t) => t === 'DecisionChanged.v1')).toHaveLength(1);
    // Recording itself moves nothing; the worker moves this candidate alone, as for a first recording.
    expect(await stageOf(huda)).toBe(stageBefore);
    expect(await sideEffects()).toEqual(before);
    const others = [await stageOf(sara), await stageOf(arjun)];
    const settled: string[] = [];
    const stageHandler = createDecisionStageHandler({
      event: DecisionChangedV1,
      decisionsOf: readDecisionsAsSystem,
      audit,
    });
    await createConsumer({ db: app, queue: 'assessment', handlers: [stageHandler], now: () => NOW }).handle({
      body: await envelopeOf('DecisionChanged.v1'),
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    });
    expect(settled).toEqual(['complete']);
    expect(await stageOf(huda)).toBe(winner === 'advance' ? 'round2_shortlist' : 'not_advanced');
    // SAFETY: mutation check: the `only` filter in applyDecisions is mutation-checked in intake's unit test
    expect([await stageOf(sara), await stageOf(arjun)]).toEqual(others);

    // The insights read model follows, keeping when the pack was first decided.
    await toInsights('DecisionChanged.v1');
    expect(await shortlistRow()).toEqual([
      { accepted: winner === 'advance', held: false, decided_at: first?.decided_at },
    ]);
  });
});

// AIV-P1-785 (F136): Huda finished Round 2 and is hired with no Round 3 decision first.
describe('Scenario: Hire after two rounds', () => {
  const OFFER = 'Offer accepted after Round 2.';
  let finalPack: string;
  const input = (arjunToo = false) => ({
    packId: finalPack,
    decisions: [
      { candidateId: huda, decision: 'hire' as const, note: OFFER },
      { candidateId: arjun, decision: arjunToo ? ('hire' as const) : ('hold' as const), note: ARJUN_WHY },
    ],
  });
  /** What the final pack holds: its status, its decisions, its hires and its audit entries, in the order written. */
  const state = async () => ({
    status: (await as(ZAID, w1, (ctx) => decisions.getPack(ctx, finalPack)))?.status,
    decisions: await admin.execute(
      sql`select candidate_id, decision, note from decisions.decision where pack_id = ${finalPack} order by decision`,
    ),
    hires: await admin.execute(
      sql`select candidate_id, recorded_by, note from decisions.hire where pack_id = ${finalPack}`,
    ),
    audited: await admin.execute(
      sql`select action, actor_id, subject_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note
        from audit.entry where after->>'packId' = ${finalPack} and action in ('decision.recorded', 'hire.recorded')
        order by seq`,
    ),
  });
  const nothing = { status: 'ready', decisions: [], hires: [], audited: [] };

  beforeAll(async () => {
    // Sara's hire above took the job's one opening; the suite's superuser frees it for this scenario.
    await admin.execute(sql`delete from decisions.hire`);
    ({ packId: finalPack } = await as(ZAID, w1, (ctx) =>
      decisions.createPack(ctx, {
        reason: 'After Round 2',
        jobId,
        name: 'After Round 2',
        members: [{ candidateId: huda }, { candidateId: arjun }],
      }),
    ));
  });

  // SAFETY: mutation check: removed authorize(ctx, 'decision.record', job) from recordDecisions -> this test failed (Hassan's hire stored)
  it('the hiring owner, an interviewer and another workspace are refused and nothing is stored', async () => {
    for (const userId of [HASSAN, LINA])
      await expect(as(userId, w1, (ctx) => decisions.recordDecisions(ctx, input()))).rejects.toThrow(ForbiddenError);
    await expect(as(OMAR, w2, (ctx) => decisions.recordDecisions(ctx, input()))).rejects.toMatchObject({
      code: 'pack_not_found',
    });
    expect(await state()).toEqual(nothing);
  });

  it('two hires for the one opening are refused whole', async () => {
    await expect(as(ZAID, w1, (ctx) => decisions.recordDecisions(ctx, input(true)))).rejects.toMatchObject({
      code: 'hire_recorded',
    });
    expect(await state()).toEqual(nothing);
  });

  it('the recruiter’s hire is stored with its reason and audited last, and nothing reaches Huda', async () => {
    const before = await sideEffects();
    await as(ZAID, w1, (ctx) => decisions.recordDecisions(ctx, input()));
    expect(await state()).toEqual({
      status: 'decided',
      decisions: [
        { candidate_id: huda, decision: 'advance', note: OFFER },
        { candidate_id: arjun, decision: 'hold', note: ARJUN_WHY },
      ],
      hires: [{ candidate_id: huda, recorded_by: ZAID, note: OFFER }],
      audited: [
        { action: 'decision.recorded', actor_id: ZAID, subject_id: arjun, note: ARJUN_WHY },
        { action: 'hire.recorded', actor_id: ZAID, subject_id: huda, note: OFFER },
      ],
    });
    expect(await sideEffects()).toEqual(before);
    // SAFETY: mutation check: dropped the hire read from latestDecisionAsSystem -> this test failed ('advance': a
    // scheduled "through to the next round" email would still go)
    expect(await withWorkspace(app, w1, (tx) => latestDecisionAsSystem(tx, w1, huda, jobId))).toBe('hire');
  });

  it('someone held is hired the same way, once the job has no hire', async () => {
    const hireArjun = { packId: finalPack, candidateId: arjun, decision: 'hire' as const, reason: OFFER };
    await expect(as(ZAID, w1, (ctx) => decisions.decideHold(ctx, hireArjun))).rejects.toMatchObject({
      code: 'hire_recorded',
    });
    expect((await state()).decisions[1]).toMatchObject({ candidate_id: arjun, decision: 'hold' });
    await admin.execute(sql`delete from decisions.hire`);
    await as(ZAID, w1, (ctx) => decisions.decideHold(ctx, hireArjun));
    const after = await state();
    expect(after.hires).toEqual([{ candidate_id: arjun, recorded_by: ZAID, note: OFFER }]);
    expect(after.audited.at(-1)).toMatchObject({ action: 'hire.recorded', subject_id: arjun, note: OFFER });
  });
});
