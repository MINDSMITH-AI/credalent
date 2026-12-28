import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment, createAssessmentHandlers, createCappedRescoreJob } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, newEnvelope, uuidv7, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery, limiter } from '@credalent/db/consumer';
import { ContradictionResolvedV1, EvidenceMappedV1, type EvidenceContract } from '@credalent/evidence';
import { createEvidence, readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import { RubricApprovedV1, type JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-134: every writer of `score.changed` records the actor it should: the worker and the owner-run rescore jobs the
// system, a person's confirmed interview rating that person. Each case goes through the real writer, never a made-up
// audit row. Synthetic cast only (docs/00-product/personas.md).
// The meeting summary no longer writes score changes itself (AIV-P2-097 fills the scorecard draft): its writer is the
// scorecard submit, covered in submit-scorecard.test.ts ("Every change is logged": her id and her note).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin, approves the rubric
const AYESHA = '0190d4a2-0000-7000-8000-0000000000a5'; // recruiter: the last person to act on the job
const NOW = new Date('2026-11-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let consumer: ReturnType<typeof createConsumer>;
let w1: string;
let jobId: string;
let versionId: string;
let retrieval = '';
let cost = '';
let interviewCandidate = '';
let currentInterview = '';
const applications = new Map<string, string[]>();
// Each stored result gets a later time, as real runs do, so "the latest" is never a tie.
let tick = 0;
const clock = () => new Date(NOW.getTime() + ++tick * 1000);

const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: 'A repository, a document or a reference',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
});

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, w1, fn);

const deliver = async (envelope: Envelope) => {
  const settled: string[] = [];
  const delivery: Delivery = {
    body: envelope,
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  await consumer.handle(delivery);
  return settled;
};

const mappingId = uuidv7();
const mapped = (candidateId: string, id = mappingId) =>
  newEnvelope(EvidenceMappedV1, {
    workspaceId: w1,
    payload: { candidateId, jobId, rubricVersionId: versionId, mappingId: id },
    occurredAt: NOW,
  });

const record = (
  candidateId: string,
  competencyId: string,
  provenance: 'corroborated' | 'claim',
  strength: 'strong' | 'supporting',
  excerpt: string,
) =>
  as(ALEX, (ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: {
        kind: 'repository',
        label: 'llm-eval-harness',
        url: 'https://code.credalent.example/llm-eval-harness',
        blobFileId: null,
        capturedAt: NOW,
        checkedAt: NOW,
        checkMethod: 'Commit history',
      },
      items: [
        {
          excerpt,
          excerptSpan: null,
          provenance,
          strength,
          limit: 'Synthetic.',
          competencies: [{ jobId, competencyId, level: 4 }],
        },
      ],
      synthetic: true,
    }),
  );

/** Corroborated work on Retrieval and a claim on Cost for a new candidate; nothing is assessed yet. */
const applicant = async () => {
  const candidateId = uuidv7();
  applications.set(candidateId, [jobId]);
  await record(candidateId, retrieval, 'corroborated', 'strong', 'authored 412 of 460 commits');
  await record(candidateId, cost, 'claim', 'supporting', 'claims cost control');
  return candidateId;
};

const scoreEntries = async (candidateId: string) =>
  (await audit.listFor(w1, { type: 'candidate', id: candidateId })).filter((e) => e.action === 'score.changed');

/** The entries a step wrote: the ones after the first `count`. */
const addedSince = async (candidateId: string, count: number) => (await scoreEntries(candidateId)).slice(count);

/** The entry is the system's: no person's id anywhere in it, a cause, and a reason. */
const expectSystem = (entries: Awaited<ReturnType<typeof scoreEntries>>, cause: string, causeId: string) => {
  // Exactly one entry, so the checks below read a real one and cannot pass on an empty list.
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  expect(entry?.actor).toEqual({ type: 'system' });
  expect(entry?.after).toMatchObject({ cause, causeId });
  expect(entry?.note?.trim()).toBeTruthy();
  expect(JSON.stringify(entry)).not.toContain(AYESHA);
  expect(JSON.stringify(entry)).not.toContain(ALEX);
};

/** Ayesha confirms a Round 1 rating on Cost for the candidate, through the assessment's applyScoreChange. */
const confirmRating = async (candidateId: string, reason: string) => {
  interviewCandidate = candidateId;
  const snapshot = await as(AYESHA, (ctx) => assessment.getLatestAssessment(ctx, candidateId, jobId));
  const input = {
    assessmentId: snapshot?.id ?? '',
    interviewId: (currentInterview = uuidv7()),
    changes: [{ competencyId: cost, rating: 'clearly_shown' as const }],
  };
  const shown = await as(AYESHA, (ctx) => assessment.previewScoreChange(ctx, input));
  await as(AYESHA, (ctx) =>
    assessment.applyScoreChange(ctx, {
      ...input,
      previewId: shown.previewId,
      reason,
      idempotencyKey: crypto.randomUUID(),
    }),
  );
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, clock);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, clock);
  evidence = createEvidence(workspaces, audit, clock);
  assessment = createAssessment(workspaces, audit, jobs, clock, undefined, undefined, undefined, {
    evidenceForJob: readEvidenceForJobAsSystem,
    interviewOf: async (_ctx, interviewId) =>
      interviewId === currentInterview
        ? { candidateId: interviewCandidate, jobId, competencyIds: [cost], status: 'in_progress' }
        : null,
  });
  consumer = createConsumer({
    slots: limiter(3),
    db: app,
    queue: 'assessment',
    handlers: createAssessmentHandlers({
      jobOpen: async () => true,
      audit,
      ...createApprovedRubricReads(),
      evidenceForJob: readEvidenceForJobAsSystem,
      applications: {
        jobsForCandidate: async (_tx, _w, candidateId) => applications.get(candidateId) ?? [],
        candidatesForJob: async (_tx, _w, id) => [...applications].filter(([, j]) => j.includes(id)).map(([c]) => c),
        submittedToClient: async () => false,
      },
      identifiersOf: async () => null,
      now: clock,
    }),
    now: clock,
  });
  w1 = (
    await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  await withWorkspace(app, w1, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${AYESHA}, 'recruiter', 'active')`,
    ),
  );
  jobId = (
    await as(AYESHA, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    )
  ).id;
  const saved = await as(ALEX, (ctx) =>
    jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships.',
      competencies: [competency('Retrieval', 60), competency('Cost', 40)],
    }),
  );
  const sent = await as(ALEX, (ctx) => jobs.submitRubric(ctx, saved.id));
  await as(ALEX, (ctx) =>
    jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision }),
  );
  versionId = sent.id;
  const ids = await admin.execute<{ id: string }>(
    sql`select id from jobs.competency where rubric_version_id = ${versionId} order by position`,
  );
  [retrieval, cost] = [ids[0]?.id ?? '', ids[1]?.id ?? ''];
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario Outline: Each writer records the actor it should', () => {
  // SAFETY: mutation check: auditWith recorded a blank note for a system run -> all six tests failed (the audit refused the entry, the worker abandoned the message, no entry was written)
  it('the worker after a scoring guide approval: system, cause "rubric" with the version id, and a note', async () => {
    const arjun = await applicant();
    const approved = newEnvelope(RubricApprovedV1, {
      workspaceId: w1,
      payload: { jobId, rubricVersionId: versionId, supersededVersionId: null },
      occurredAt: NOW,
    });
    expect(await deliver(approved)).toEqual(['complete']);
    expectSystem(await scoreEntries(arjun), 'rubric', versionId);
  });

  it('the worker after new evidence: system, cause "evidence" with the mapping id, and a note', async () => {
    const arjun = await applicant();
    expect(await deliver(mapped(arjun))).toEqual(['complete']);
    expectSystem(await scoreEntries(arjun), 'evidence', mappingId);
  });

  it.each([
    [{ githubProven: true }, 'GitHub account proven'],
    [{ narrowedReferences: true }, 'Corroboration narrowed to confirmed claims'],
  ] as const)('the worker records %j as the score change reason', async (flags, note) => {
    const arjun = await applicant();
    await deliver(mapped(arjun));
    const before = (await scoreEntries(arjun)).length;
    await record(arjun, cost, 'corroborated', 'strong', 'a reviewer confirmed the cost work');
    const id = uuidv7();
    const changed = newEnvelope(EvidenceMappedV1, {
      workspaceId: w1,
      payload: { candidateId: arjun, jobId, rubricVersionId: versionId, mappingId: id, ...flags },
      occurredAt: NOW,
    });
    expect(await deliver(changed)).toEqual(['complete']);
    const added = await addedSince(arjun, before);
    expectSystem(added, 'evidence', id);
    expect(added[0]?.note).toBe(note);
  });

  it('the worker after a contradiction check: system, cause "contradiction" with the comparison id, and a note', async () => {
    const arjun = await applicant();
    await deliver(mapped(arjun));
    const before = (await scoreEntries(arjun)).length;
    await record(arjun, cost, 'corroborated', 'strong', 'a reviewer confirmed the cost work');
    const comparisonId = uuidv7();
    const resolved = newEnvelope(ContradictionResolvedV1, {
      workspaceId: w1,
      payload: { candidateId: arjun, jobId, rubricVersionId: versionId, comparisonId },
      occurredAt: NOW,
    });
    expect(await deliver(resolved)).toEqual(['complete']);
    expectSystem(await addedSince(arjun, before), 'contradiction', comparisonId);
  });

  it('the rescore-capped job: system, cause "rubric" with the job id, and its own note', async () => {
    const arjun = await applicant();
    await deliver(mapped(arjun));
    const before = (await scoreEntries(arjun)).length;
    // A result stored under the earlier formula, as in assessment-worker.test.ts.
    await admin.execute(
      sql`update assessment.result set backed_score = backed_score - 1 where candidate_id = ${arjun} and backed_score > 0`,
    );
    const rescore = createCappedRescoreJob({
      db: app,
      workspaceIds: async () => [w1],
      audit,
      ...createApprovedRubricReads(),
      evidenceForJob: readEvidenceForJobAsSystem,
      applications: {
        jobsForCandidate: async () => [],
        candidatesForJob: async () => [],
        submittedToClient: async () => false,
      },
      jobOpen: async () => true,
      identifiersOf: async () => null,
      now: clock,
    });
    expect((await rescore()).jobsChecked).toBeGreaterThan(0);
    const added = await addedSince(arjun, before);
    expectSystem(added, 'rubric', jobId);
    expect(added[0]?.note).toMatch(/^Re-assessed with the capped scoring/);
  });

  // SAFETY: mutation check: auditWith recorded the system for an entry that carries a rating -> this test failed (actor was the system, not Ayesha)
  it("the scorecard's applyScoreChange: the person who confirmed, with their reason as the note", async () => {
    const arjun = await applicant();
    await deliver(mapped(arjun));
    const before = (await scoreEntries(arjun)).length;
    await confirmRating(arjun, 'Clearly shown in Round 1 on Cost');
    const added = await addedSince(arjun, before);
    expect(added).toHaveLength(1);
    expect(added[0]?.actor).toEqual({ type: 'user', id: AYESHA });
    expect(added[0]?.note).toBe('Clearly shown in Round 1 on Cost');
  });
});

describe('Scenario: A system run never borrows a person', () => {
  // SAFETY: mutation check: auditWith recorded the user Ayesha for a null userId -> this test and the three worker cases and the rescore job above failed (the actor was a user)
  it("Ayesha acted last on the job; the worker's next assessment after new evidence carries no person", async () => {
    const arjun = await applicant();
    await deliver(mapped(arjun));
    await confirmRating(arjun, 'Shown in Round 1');
    // Ayesha really is the last person to have acted on this candidate's score.
    expect((await scoreEntries(arjun)).at(-1)?.actor).toEqual({ type: 'user', id: AYESHA });
    const before = (await scoreEntries(arjun)).length;
    await record(arjun, retrieval, 'corroborated', 'strong', 'a second repository, also authored');
    const next = uuidv7();
    await deliver(mapped(arjun, next));
    expectSystem(await addedSince(arjun, before), 'evidence', next);
  });
});

describe('Scenario: A new scoring guide version is in the stored entry', () => {
  // The export reads "Scoring guide approved" from these two ids when mapping is on and the cause stored is `evidence`.
  it('a worker run on a newly approved version stores both versions, whatever its cause', async () => {
    const arjun = await applicant();
    await deliver(mapped(arjun));
    const saved = await as(ALEX, (ctx) =>
      jobs.saveRubric(ctx, jobId, {
        successStatement: 'Ships.',
        competencies: [competency('Retrieval', 50), competency('Cost', 50)],
      }),
    );
    const sent = await as(ALEX, (ctx) => jobs.submitRubric(ctx, saved.id));
    await as(ALEX, (ctx) =>
      jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision }),
    );
    const before = (await scoreEntries(arjun)).length;
    const mappingOfNew = newEnvelope(EvidenceMappedV1, {
      workspaceId: w1,
      payload: { candidateId: arjun, jobId, rubricVersionId: sent.id, mappingId: uuidv7() },
      occurredAt: NOW,
    });
    expect(await deliver(mappingOfNew)).toEqual(['complete']);
    const added = await addedSince(arjun, before);
    expect(added).toHaveLength(1);
    expect(added[0]?.after).toMatchObject({ cause: 'evidence', rubricVersionId: sent.id });
    expect(added[0]?.before).toMatchObject({ rubricVersionId: versionId });
  });
});
