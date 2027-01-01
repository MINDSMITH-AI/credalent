import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDecisions } from '@credalent/decisions/composition';
import { createDb, withWorkspace, type Db, type Tx } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import { InterviewError, type InterviewsContract, type ScorecardDraft } from '@credalent/interviews';
import { createInterviews, createPageTasks } from '@credalent/interviews/composition';
import { JobClosedError, type Competency, type JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { untilLockWait, whileHeld } from './lockWait.ts';

// AIV-P2-006 against real PostgreSQL, connected as the non-owner aivera_app role (ADR-004, ADR-005): the real
// interviews, assessment, evidence and audit modules wired as apps/web/src/server wires them. Synthetic cast only. The
// numbers follow the scoring formula (Clearly shown adds Medium at the level the job needs: 55 to 75), not the ticket's
// illustrative 61 (owner decision, 20 Nov 2026). Two connections, so two submits can race for the interview's row.

// What apps/web's server code reads of the environment and the session; the database and modules are real.
const web = vi.hoisted(() => ({ db: (): unknown => null, userId: '' }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({ APP_ENV: 'local', OUTBOUND: 'off', ADMIN_SECOND_FACTOR: 'off' }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db(), getSideDb: () => web.db() }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getSessionUserId: async () => web.userId,
  sessionProof: async () => null,
  getIdentity: () => ({
    getUser: async (id: string) => ({ id, displayName: 'Ayesha Perera', email: 'ayesha.perera@example.com' }),
    getUsers: async (ids: string[]) =>
      new Map(ids.map((id) => [id, { displayName: 'Ayesha Perera', email: 'ayesha.perera@example.com' }])),
  }),
}));

// Outside a request there is no page to read again.
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: () => undefined }));

// Loaded by path: the app's own tsconfig checks these files.
const webFile = (path: string) => join(import.meta.dirname, '../../../apps/web/src/features', path);

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const AYESHA = id(0xa1); // the recruiter who creates the workspaces (their admin)
const LINA = id(0xa2); // the interviewer on Daniel's interview, granted the job
const NOOR = id(0xa3); // another interviewer, granted the job but not on the interview
const FAISAL = id(0xa4); // a hiring owner with no grant on the job
const RANIA = id(0xa5); // a recruiter, not an admin (AIV-P1-471)
const NOW = new Date('2026-11-26T09:00:00.000Z');
const NOTE = 'Walked through the 200-question set he built';
const QUESTION = 'Why does the grader compare the answers this way?';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let audit: AuditContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let interviews: InterviewsContract;
let failing: InterviewsContract;
let w1: string;
let w2: string;
let sae: string;
let rubric: NonNullable<Awaited<ReturnType<ReturnType<typeof createApprovedRubricReads>['approvedRubric']>>>;
let RETRIEVAL: string;
let COST: string;
let PYTHON: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});

/** The interviews module as apps/web wires it, with the assessment's apply replaceable to make it fail. */
const wire = (apply: AssessmentContract['applyScoreChange'], clock = () => NOW) =>
  createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, clock, {
    latestAssessment: (ctx, candidateId, jobId) => assessment.getLatestAssessment(ctx, candidateId, jobId),
    previewScoreChange: (ctx, input) => assessment.previewScoreChange(ctx, input),
    applyScoreChange: apply,
    recordSummaryEvidence: (ctx, input) => evidence.recordInterviewSummary(ctx, input),
    // No questions were suggested for Daniel, so each competency shows the interviewer's own (apps/web reads the
    // assessment's stored set; the rebuild on it is unit-tested in modules/interviews).
    suggestedQuestions: async () => new Map(),
    // The candidate's own cited lines (AIV-P2-103); the suggested question is unit-tested in apps/web.
    ownCode: async (ctx, candidateId, jobId) =>
      (await evidence.listCreditedCode(ctx, candidateId, jobId)).map((file) => ({ ...file, question: QUESTION })),
  });

let next = 0x1000;
/**
 * A fresh Daniel Novak (synthetic) on Senior AI Engineer: backed score 55, "Retrieval and evaluation" Supporting on a
 * CV claim, and a Round 1 interview with Lina, never scheduled (the pilot), testing retrieval and cost. `strongCost`
 * adds checked work for Cost and reliability (Strong, corroborated), so the backed score is no longer 55.
 */
const daniel = async ({ strongCost = false, competencyIds = [RETRIEVAL, COST] } = {}) => {
  const n = next++;
  const { personId: candidateId, applicationId } = await as(AYESHA, w1, (ctx) =>
    intake.receiveApplication(ctx, {
      jobId: sae,
      person: {
        displayName: 'Daniel Novak',
        identifiers: [{ type: 'cv_hash', value: n.toString(16).padStart(64, '0') }],
        synthetic: true,
      },
      source: 'linkedin',
    }),
  );
  const record = (competencyId: string, level: number, kind: 'repository' | 'cv') =>
    as(AYESHA, w1, (ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId,
        source: {
          kind,
          label: kind === 'cv' ? 'CV' : 'rag-service',
          url: kind === 'cv' ? null : 'https://code.credalent.example/daniel/rag-service',
          blobFileId: null,
          capturedAt: new Date('2026-11-10T08:00:00.000Z'),
          checkedAt: kind === 'cv' ? null : new Date('2026-11-12T08:00:00.000Z'),
          checkMethod: kind === 'cv' ? null : 'Commit history',
        },
        items: [
          {
            excerpt: kind === 'cv' ? 'raised answer accuracy from 71% to 88%' : 'authored 301 of 340 commits',
            excerptSpan: null,
            provenance: kind === 'cv' ? 'claim' : 'corroborated',
            strength: kind === 'cv' ? 'supporting' : 'strong',
            limit: kind === 'cv' ? 'A claim until a second source supports it.' : 'Shows the code, not its use.',
            competencies: [{ jobId: sae, competencyId, level }],
          },
        ],
        synthetic: true,
      }),
    );
  await record(PYTHON, 5, 'repository');
  await record(RETRIEVAL, 4, 'cv');
  if (strongCost) await record(COST, 3, 'repository');
  const snapshot = await as(AYESHA, w1, async (ctx) =>
    assessment.assessCandidate(ctx, {
      candidateId,
      jobId: sae,
      rubric: { versionId: rubric.id, competencies: rubric.competencies },
      evidence: await evidence.listEvidenceForCandidate(ctx, candidateId, sae),
    }),
  );
  if (!strongCost) expect(snapshot.backedScore).toBe(55);
  const { interviewId } = await as(AYESHA, w1, (ctx) =>
    interviews.createInterview(ctx, {
      applicationId,
      round: 1,
      interviewerUserId: LINA,
      competencyIds,
    }),
  );
  return { candidateId, applicationId, interviewId };
};

/** Retrieval rated, with Lina's note; Cost and reliability "Not assessed in this round" (rated before it was marked). */
const rated = (): ScorecardDraft => ({
  competencies: [
    { competencyId: RETRIEVAL, rating: 'clearly_shown', note: NOTE, questions: [{ text: '', mark: null }] },
    { competencyId: COST, rating: 'partly_shown', note: '', questions: [{ text: '', mark: 'not_asked' }] },
  ],
  recommendation: 'not_recommended',
});

/** Lina saves the draft and previews its ratings, as the page does; the preview id, null with nothing rated. */
const prepared = async (interviewId: string, draft: ScorecardDraft) => {
  await as(LINA, w1, (ctx) => interviews.saveScorecardDraft(ctx, interviewId, draft, LINA));
  const ratings = draft.competencies.flatMap((c) =>
    c.rating && !c.questions.every((q) => q.mark) ? [{ competencyId: c.competencyId, rating: c.rating }] : [],
  );
  if (ratings.length === 0) return null;
  const preview = await as(LINA, w1, (ctx) => interviews.previewScorecardRatings(ctx, interviewId, ratings));
  return preview.previewId;
};

const submit = (interviewId: string, previewId: string | null, userId = LINA, workspaceId = w1, via = interviews) =>
  as(userId, workspaceId, (ctx) => via.submitScorecard(ctx, interviewId, { previewId, interviewerUserId: LINA }));

/** Everything a submit may write, counted for one candidate and interview. */
const written = async (candidateId: string, interviewId: string) => {
  const [rows] = await admin.execute<{
    status: string;
    results: number;
    changes: number;
    sources: number;
    completed: number;
  }>(sql`
    select (select status from interviews.interview where id = ${interviewId}) as status,
           (select count(*)::int from assessment.result where candidate_id = ${candidateId}) as results,
           (select count(*)::int from assessment.interview_change where candidate_id = ${candidateId}) as changes,
           (select count(*)::int from evidence.source where candidate_id = ${candidateId}) as sources,
           (select count(*)::int from interviews.outbox
             where type = 'InterviewCompleted.v1' and payload->>'interviewId' = ${interviewId}) as completed`);
  const entries = await audit.listFor(w1, { type: 'candidate', id: candidateId });
  return { ...rows, audited: entries.length };
};

const latest = (candidateId: string) => as(AYESHA, w1, (ctx) => assessment.getLatestAssessment(ctx, candidateId, sae));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  const applied = createCandidateJobResolver(jobs);
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit, () => NOW);
  evidence = createEvidence(workspaces, audit, () => NOW, applied);
  assessment = createAssessment(workspaces, audit, jobs, () => NOW, applied, undefined, undefined, {
    evidenceForJob: readEvidenceForJobAsSystem,
    interviewOf: (ctx, interviewId) => interviews.getInterview(ctx, interviewId),
  });
  interviews = wire((ctx, input) => assessment.applyScoreChange(ctx, input));
  // The assessment write fails after it has run: everything before it in the transaction must roll back with it.
  failing = wire(async (ctx, input) => {
    await assessment.applyScoreChange(ctx, input);
    throw new Error('assessment write failed');
  });

  const workspace = (name: string) =>
    workspaces
      .createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: AYESHA })
      .then((w) => w.id);
  w1 = await workspace('Demo hiring team');
  w2 = await workspace('Gulf Talent Partners');
  sae = await as(AYESHA, w1, (ctx) =>
    jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      hiringOwnerUserId: null,
      description: 'Senior AI Engineer, synthetic demo job.',
      synthetic: true,
    }),
  ).then((j) => j.id);
  const saved = await as(AYESHA, w1, (ctx) =>
    jobs.saveRubric(ctx, sae, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        competency('Python service engineering', 55, 4),
        competency('Retrieval and evaluation', 20, 3),
        competency('Cost and reliability', 25, 3),
      ],
    }),
  );
  const sent = await as(AYESHA, w1, (ctx) => jobs.submitRubric(ctx, saved.id));
  await as(AYESHA, w1, (ctx) =>
    jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision }),
  );
  const approved = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, sae));
  if (!approved) throw new Error('The rubric was not approved');
  rubric = approved;
  const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
  [PYTHON, RETRIEVAL, COST] = [
    idOf('Python service engineering'),
    idOf('Retrieval and evaluation'),
    idOf('Cost and reliability'),
  ];
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${LINA}, 'interviewer', 'active'), (${w1}, ${NOOR}, 'interviewer', 'active'),
      (${w1}, ${FAISAL}, 'hiring_owner', 'active'), (${w1}, ${RANIA}, 'recruiter', 'active')`),
  );
  for (const userId of [LINA, NOOR])
    await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId, jobId: sae }));
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Submitting applies the change', () => {
  it('completes the interview, records the note as evidence and gives a new snapshot the ranking reads: 55 to 75', async () => {
    const d = await daniel();
    const prior = await latest(d.candidateId);
    const previewId = await prepared(d.interviewId, rated());
    expect(await submit(d.interviewId, previewId)).toEqual({ updated: true });
    // AIV-P1-127: the rating is linked to the snapshot in force before the interview: Clearly shown on Supporting work
    // confirms it.
    expect(
      await admin.execute(sql`select scorecard_id, prior_snapshot_id, competency_id, rating, prior_strength, outcome
        from assessment.interview_outcome where scorecard_id = ${d.interviewId}`),
    ).toEqual([
      {
        scorecard_id: d.interviewId,
        prior_snapshot_id: prior?.id,
        competency_id: RETRIEVAL,
        rating: 'clearly_shown',
        prior_strength: 'supporting',
        outcome: 'confirmed',
      },
    ]);

    expect((await latest(d.candidateId))?.backedScore).toBe(75);
    const ranking = await as(AYESHA, w1, (ctx) => assessment.listRanking(ctx, sae));
    const row = ranking.status === 'ranked' ? ranking.rows.find((r) => r.candidateId === d.candidateId) : undefined;
    expect(row?.backedScore).toBe(75);
    // AIV-P1-471: the interviewer's rating sets Retrieval's level, so the client reads it "shown in interview", never
    // "inspected"; a competency the rating did not touch is not marked.
    expect(row?.skills.filter((s) => s.interview).map((s) => s.competencyId)).toEqual([RETRIEVAL]);
    expect(await written(d.candidateId, d.interviewId)).toMatchObject({
      status: 'completed',
      results: 2,
      changes: 1,
      sources: 3,
      completed: 1,
    });
    // The note, as the interviewer's word: Medium at the level the job needs, linked to its competency only.
    const items = await admin.execute<{ label: string; excerpt: string; strength: string; competency: string }>(sql`
      select s.label, i.excerpt, i.strength, l.competency_id as competency from evidence.item i
        join evidence.source s on s.id = i.source_id
        join evidence.competency_link l on l.item_id = i.id
       where s.candidate_id = ${d.candidateId} and s.kind = 'interview_note'`);
    expect(items).toEqual([
      { label: "Interviewer's scorecard, 26 Nov", excerpt: NOTE, strength: 'medium', competency: RETRIEVAL },
    ]);
  });
});

describe('Scenario: Interview confirms or contradicts the prior evidence (AIV-P1-127)', () => {
  it('"Not shown" on Strong, independently corroborated work counts as contradicted against the prior snapshot', async () => {
    const d = await daniel({ strongCost: true });
    const prior = await latest(d.candidateId);
    const draft: ScorecardDraft = {
      competencies: [
        { competencyId: RETRIEVAL, rating: null, note: '', questions: [{ text: '', mark: 'not_asked' }] },
        {
          competencyId: COST,
          rating: 'not_shown',
          note: 'Could not explain the rollback',
          questions: [{ text: '', mark: null }],
        },
      ],
      recommendation: null,
    };
    await submit(d.interviewId, await prepared(d.interviewId, draft));
    expect(
      await admin.execute(sql`select prior_snapshot_id, competency_id, rating, prior_strength, outcome
        from assessment.interview_outcome where scorecard_id = ${d.interviewId}`),
    ).toEqual([
      {
        prior_snapshot_id: prior?.id,
        competency_id: COST,
        rating: 'not_shown',
        prior_strength: 'strong',
        outcome: 'contradicted',
      },
    ]);
  });
});

describe('Scenario: Only what the preview showed is recorded', () => {
  // SAFETY: mutation check: recorded Partly shown as a Claim-only item again -> this test failed (two interview_note
  // items, one the preview never showed).
  it('Not shown records its note as Claim only at no level; Partly shown, which changes nothing, records nothing', async () => {
    const d = await daniel();
    const draft: ScorecardDraft = {
      competencies: [
        {
          competencyId: RETRIEVAL,
          rating: 'not_shown',
          note: 'Could not say how the 71% was measured',
          questions: [{ text: '', mark: null }],
        },
        {
          competencyId: COST,
          rating: 'partly_shown',
          note: 'Explained the fix only',
          questions: [{ text: '', mark: null }],
        },
      ],
      recommendation: null,
    };
    await submit(d.interviewId, await prepared(d.interviewId, draft));
    const items = await admin.execute<{ excerpt: string; strength: string; level: number; competency: string }>(sql`
      select i.excerpt, i.strength, l.level, l.competency_id as competency from evidence.item i
        join evidence.source s on s.id = i.source_id
        join evidence.competency_link l on l.item_id = i.id
       where s.candidate_id = ${d.candidateId} and s.kind = 'interview_note'`);
    expect(items).toEqual([
      { excerpt: 'Could not say how the 71% was measured', strength: 'claim', level: 0, competency: RETRIEVAL },
    ]);
    // A claim already counts zero: weakening it to Claim only leaves the backed score where it was.
    expect((await latest(d.candidateId))?.backedScore).toBe(55);
  });
});

// AIV-P1-472 and AIV-P1-473 against real PostgreSQL: a round planned on Retrieval and evaluation (claimed on the CV)
// only. Lina finds it Not shown, and rates Cost and reliability, a gap the round was not planned on, Clearly shown.
describe('Scenario: A Not shown is a finding that narrows the range; any competency of the guide can be rated', () => {
  // SAFETY: mutation check: withInterviewChanges kept the weakened claim's level -> this test failed (up to 100, not 80)
  it('backed 55 to 80 (Cost shown in interview), up to 75 to 80 (the claim no longer counts), each audited with "up to"', async () => {
    const d = await daniel({ competencyIds: [RETRIEVAL] });
    const before = await latest(d.candidateId);
    expect([before?.backedScore, before?.upperBound]).toEqual([55, 75]);
    const draft: ScorecardDraft = {
      competencies: [
        {
          competencyId: RETRIEVAL,
          rating: 'not_shown',
          note: 'Could not say how the 71% was measured',
          questions: [{ text: '', mark: null }],
        },
        { competencyId: PYTHON, rating: null, note: '', questions: [{ text: '', mark: null }] },
        { competencyId: COST, rating: 'clearly_shown', note: NOTE, questions: [{ text: '', mark: null }] },
      ],
      recommendation: null,
    };
    const entries = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).length;
    await submit(d.interviewId, await prepared(d.interviewId, draft));
    const after = await latest(d.candidateId);
    expect([after?.backedScore, after?.upperBound]).toEqual([80, 80]);
    // The CV claim is still cited, as a claim; Python service engineering, left unrated, is where it was.
    expect(after?.competencies.find((c) => c.competencyId === RETRIEVAL)).toMatchObject({
      proven: { level: 0 },
      claimedLevel: 0,
    });
    expect(after?.competencies.find((c) => c.competencyId === PYTHON)?.proven).toEqual(
      before?.competencies.find((c) => c.competencyId === PYTHON)?.proven,
    );
    // The note is the interviewer's finding with its own limit, never the claim limit; the shown one has its own too.
    const items = await admin.execute<{ competency: string; provenance: string; strength: string; limit: string }>(sql`
      select l.competency_id as competency, i.provenance, i.strength, i.limit_statement as "limit" from evidence.item i
        join evidence.source s on s.id = i.source_id
        join evidence.competency_link l on l.item_id = i.id
       where s.candidate_id = ${d.candidateId} and s.kind = 'interview_note' order by i.strength`);
    expect(items).toEqual([
      {
        competency: RETRIEVAL,
        provenance: 'claim',
        strength: 'claim',
        limit: "The interviewer's finding: not shown in the interview. It adds nothing to what is backed by evidence.",
      },
      {
        competency: COST,
        provenance: 'submitted',
        strength: 'medium',
        limit: 'One interviewer saw this in the interview. Not checked by a second source.',
      },
    ]);
    // One entry per rating, by Lina, with the time, her note and "up to" before and after: the last writes (3.6).
    const logged = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).slice(entries);
    const by = (e: (typeof logged)[number]) => (e.actor.type === 'system' ? null : e.actor.id);
    expect(logged.map((e) => [e.action, by(e), e.note, e.before?.['upperBound'], e.after?.['rating']])).toEqual(
      expect.arrayContaining([
        ['score.changed', LINA, NOTE, 75, 'clearly_shown'],
        ['score.changed', LINA, 'Could not say how the 71% was measured', 75, 'not_shown'],
      ]),
    );
    expect(logged.every((e) => e.after?.['upperBound'] === 80 && e.occurredAt.getTime() === NOW.getTime())).toBe(true);
  });
});

/** A scorecard rating Retrieval and evaluation Not shown with `note`, Cost and reliability left unrated. */
const notShown = (note: string): ScorecardDraft => ({
  competencies: [
    { competencyId: RETRIEVAL, rating: 'not_shown', note, questions: [{ text: '', mark: null }] },
    { competencyId: COST, rating: null, note: '', questions: [{ text: '', mark: null }] },
  ],
  recommendation: null,
});

describe('Scenario: Every change is logged', () => {
  // SAFETY: mutation check: removed the `auditScoreChange` loop from the assessment's `applyScoreChange` -> this test
  // failed (no score.changed entry from Lina).
  // The ticket's Background: "Cost and reliability" rated Partly shown, with a note, which changes nothing.
  it('one entry with Lina, the time, Supporting to Medium, 55 to 75 and her note; none for Cost and reliability, Partly shown, because nothing changed', async () => {
    const d = await daniel();
    const before = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).length;
    const background: ScorecardDraft = {
      ...rated(),
      competencies: [
        { competencyId: RETRIEVAL, rating: 'clearly_shown', note: NOTE, questions: [{ text: '', mark: null }] },
        {
          competencyId: COST,
          rating: 'partly_shown',
          note: 'Explained the fix only',
          questions: [{ text: '', mark: null }],
        },
      ],
    };
    await submit(d.interviewId, await prepared(d.interviewId, background));
    const entries = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).slice(before);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: 'score.changed',
      actor: { type: 'user', id: LINA },
      occurredAt: NOW,
      note: NOTE,
      before: { competencyId: RETRIEVAL, strength: 'supporting', backedScore: 55 },
      after: { competencyId: RETRIEVAL, strength: 'medium', backedScore: 75, interviewId: d.interviewId },
    });
  });
});

describe('Scenario: Rate only what was tested (AIV-P1-165)', () => {
  it('submits with one competency rated: the one left unrated has no change, evidence or entry and stays where it was', async () => {
    const d = await daniel();
    const before = await latest(d.candidateId);
    const draft: ScorecardDraft = {
      competencies: [
        { competencyId: RETRIEVAL, rating: 'clearly_shown', note: NOTE, questions: [{ text: '', mark: null }] },
        { competencyId: COST, rating: null, note: '', questions: [{ text: '', mark: null }] },
      ],
      recommendation: null,
    };
    expect(await submit(d.interviewId, await prepared(d.interviewId, draft))).toEqual({ updated: true });
    const after = await latest(d.candidateId);
    const cost = (a: typeof after) => a?.competencies.find((c) => c.competencyId === COST)?.proven;
    expect(cost(after)).toEqual(cost(before));
    const changed = await admin.execute<{ competency: string }>(
      sql`select competency_id as competency from assessment.interview_change where candidate_id = ${d.candidateId}`,
    );
    expect([...changed]).toEqual([{ competency: RETRIEVAL }]);
  });

  // AIV-P1-274 (owner decision of 5 Dec 2026, reversing AIV-P1-165 section 12): Not shown lowers the evidence, so it
  // carries the interviewer's note of what was asked and what was missing.
  // SAFETY: mutation check: restored the `not_shown` exemption in `unexplained` -> this test failed (the submit went
  // through and a change lowering the evidence was stored with no reason from the person).
  it('Scenario: The server refuses a Not shown with no note: "scorecard_incomplete", nothing stored or audited', async () => {
    const d = await daniel();
    const before = await written(d.candidateId, d.interviewId);
    const audited = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).length;
    await expect(submit(d.interviewId, await prepared(d.interviewId, notShown('  ')))).rejects.toMatchObject({
      code: 'scorecard_incomplete',
    });
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
    expect((await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).length).toBe(audited);
  });

  it('Scenario: Not shown with a note is submitted and logged with it as the reason', async () => {
    const d = await daniel();
    const before = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).length;
    const note = 'Asked how he measured retrieval quality; he described the tooling but gave no recall figures';
    await submit(d.interviewId, await prepared(d.interviewId, notShown(note)));
    const entries = (await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).slice(before);
    expect(entries.filter((e) => e.action === 'score.changed')).toEqual([
      expect.objectContaining({
        actor: { type: 'user', id: LINA },
        occurredAt: NOW,
        note,
        after: expect.objectContaining({ competencyId: RETRIEVAL, strength: 'claim', rating: 'not_shown' }),
      }),
    ]);
    // No entry uses the stock sentence any more.
    expect(entries.map((e) => e.note)).not.toContain('Rated Not shown in the interview, with no note.');
    // A claim already counts zero: the backed score is where it was, and he stays assessed and ranked.
    expect((await latest(d.candidateId))?.backedScore).toBe(55);
  });

  it('a scorecard with nothing rated and nothing marked is refused, and nothing is written', async () => {
    const d = await daniel();
    const before = await written(d.candidateId, d.interviewId);
    const draft: ScorecardDraft = {
      competencies: [RETRIEVAL, COST].map((competencyId) => ({
        competencyId,
        rating: null,
        note: '',
        questions: [{ text: '', mark: null }],
      })),
      recommendation: null,
    };
    await expect(submit(d.interviewId, await prepared(d.interviewId, draft))).rejects.toMatchObject({
      code: 'scorecard_incomplete',
    });
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
  });
});

describe('Scenario: A competency not assessed in this round stays a gap', () => {
  it('with every competency not assessed the interview completes and no score, evidence or entry changes', async () => {
    const d = await daniel();
    const untested: ScorecardDraft = {
      competencies: rated().competencies.map((c) => ({ ...c, questions: [{ text: '', mark: 'not_answered' }] })),
      recommendation: 'more_evidence',
    };
    const before = await written(d.candidateId, d.interviewId);
    expect(await submit(d.interviewId, await prepared(d.interviewId, untested))).toEqual({ updated: false });
    expect(await written(d.candidateId, d.interviewId)).toEqual({ ...before, status: 'completed', completed: 1 });
    expect((await latest(d.candidateId))?.backedScore).toBe(55);
  });
});

// AIV-P1-487: a scorecard submitted before the interview's scheduled start does not count as a held interview.
describe('Scenario: Submitting before the scheduled time', () => {
  const START = new Date('2026-11-30T07:00:00.000Z');
  // SAFETY: mutation check: effectiveStatus without submittedEarly -> this test failed (it listed as completed)
  it('is not completed until its time has passed: not in Completed, not in the pack, no next round', async () => {
    const d = await daniel();
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: d.interviewId, scheduledAt: START, interviewerUserId: LINA }),
    );
    // AIV-P1-774: still ahead and not started, the preview says why it is refused.
    await expect(
      as(LINA, w1, (ctx) =>
        interviews.previewScorecardRatings(ctx, d.interviewId, [{ competencyId: RETRIEVAL, rating: 'clearly_shown' }]),
      ),
    ).rejects.toEqual(new InterviewError('interview_not_held'));
    await as(LINA, w1, (ctx) => interviews.startInterview(ctx, d.interviewId));
    // Rated, so the assessment applies the change: an early scorecard is still a submitted one for the assessment.
    await submit(d.interviewId, await prepared(d.interviewId, rated()));
    // Stored as completed (the scorecard is in), but read as scheduled, and not counted anywhere that counts held ones.
    expect((await written(d.candidateId, d.interviewId)).status).toBe('completed');
    const view = await as(AYESHA, w1, (ctx) => interviews.getInterview(ctx, d.interviewId));
    expect(view).toMatchObject({ status: 'scheduled', scorecardEarly: true });
    const ids = (filter: 'ongoing' | 'completed') =>
      as(AYESHA, w1, async (ctx) => (await interviews.listInterviews(ctx, filter)).map((i) => i.id));
    expect(await ids('completed')).not.toContain(d.interviewId);
    expect(await ids('ongoing')).toContain(d.interviewId);
    // What the pack and the profile read (AIV-P1-774).
    expect(await as(AYESHA, w1, (ctx) => interviews.listInterviews(ctx, 'ongoing'))).toContainEqual(
      expect.objectContaining({ id: d.interviewId, scorecardEarly: true }),
    );
    expect(await as(AYESHA, w1, (ctx) => interviews.submittedRecommendations(ctx, sae))).not.toHaveProperty(
      d.interviewId,
    );
    await expect(as(AYESHA, w1, (ctx) => interviews.planNextRound(ctx, d.interviewId))).rejects.toEqual(
      new InterviewError('interview_not_held'),
    );
    // Once its time has passed it is an ordinary completed interview.
    const later = wire(
      (ctx, input) => assessment.applyScoreChange(ctx, input),
      () => new Date('2026-11-30T08:00:00.000Z'),
    );
    expect(await as(AYESHA, w1, (ctx) => later.getInterview(ctx, d.interviewId))).toMatchObject({
      status: 'completed',
      scorecardEarly: false,
    });
    expect(await as(AYESHA, w1, (ctx) => later.submittedRecommendations(ctx, sae))).toHaveProperty(d.interviewId);
  });
});

// AIV-P1-774: what the pack page and the profile read, through the web app's own loaders on the real modules.
describe('Scenario: The pack and the profile read the same early scorecard', () => {
  // SAFETY: mutation check: removed `scored` from currentInterviews -> this test failed. Negated loadPack's
  // `scorecardEarly` filter -> this test failed.
  it('both say it is in: the pack names the round and counts no recommendation, the profile offers the scorecard', async () => {
    const d = await daniel();
    // Far enough ahead to be early for the web app's real clock too.
    const start = new Date('2099-01-05T07:00:00.000Z');
    await as(AYESHA, w1, (ctx) =>
      interviews.scheduleInterview(ctx, { interviewId: d.interviewId, scheduledAt: start, interviewerUserId: LINA }),
    );
    await as(LINA, w1, (ctx) => interviews.startInterview(ctx, d.interviewId));
    const decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
    const { packId } = await as(AYESHA, w1, (ctx) =>
      decisions.createPack(ctx, {
        jobId: sae,
        name: 'Shortlist',
        members: [{ candidateId: d.candidateId }],
        reason: 'Shortlist for the hiring decision',
      }),
    );

    const added = (await latest(d.candidateId))?.backedScore;
    await submit(d.interviewId, await prepared(d.interviewId, rated()));
    // The ratings count at once, before the scheduled time.
    const current = (await latest(d.candidateId))?.backedScore;
    expect(current).toBeGreaterThan(added ?? Number.NaN);

    const webDb = createDb(urlFor('aivera_app'), { max: 4 });
    web.db = () => webDb;
    web.userId = AYESHA;
    try {
      await workspaces.switchWorkspace({ userId: AYESHA }, w1);
      const { loadPack } = await import(webFile('decision-pack/services/loadPack.ts'));
      const { loadRanking } = await import(webFile('ranking/services/loadRanking.ts'));
      const { interviewAction } = await import(webFile('evidence-profile/domain/actions.ts'));

      const pack = await loadPack(sae, packId);
      expect(pack.members).toMatchObject([{ early: [{ round: 1 }], scorecards: [] }]);
      // The pack keeps the score each was added with, and reads the new one beside it.
      expect(pack.members[0]).toMatchObject({ backedScore: added, now: { backedScore: current } });
      // The profile's actions read this candidate's row of the job's ranking.
      const ranking = await loadRanking(sae);
      const row = ranking.rows.find((r: { personId: string }) => r.personId === d.candidateId);
      expect(row.interview).toMatchObject({ id: d.interviewId, round: 1, status: 'scheduled', scored: true });
      expect(interviewAction(row)).toEqual({ kind: 'open', interviewId: d.interviewId });
    } finally {
      await webDb.$client.end();
    }
  });
});

// AIV-P1-801, R27 and R31: the recruiter's preview said "No claim increase" where the client read "up to 75".
describe('Scenario: R27 The preview is what the client sees', () => {
  // SAFETY: mutation check: returned the view from previewShortlist without throwing it out of the transaction -> this
  // test failed (a pack and its audit entries were kept).
  it('previewing keeps nothing, and the link then stores the very page that was previewed', async () => {
    const d = await daniel();
    const draft = rated();
    const cost = draft.competencies[1];
    if (!cost) throw new Error('no second competency');
    draft.competencies[1] = {
      ...cost,
      note: 'Named the cost, not how he cut it',
      questions: [{ text: '', mark: null }],
    };
    draft.competencies[0] = {
      ...draft.competencies[0],
      competencyId: RETRIEVAL,
      rating: null,
      note: '',
      questions: [],
    };
    await submit(d.interviewId, await prepared(d.interviewId, draft));

    const webDb = createDb(urlFor('aivera_app'), { max: 4 });
    web.db = () => webDb;
    web.userId = AYESHA;
    // The app keeps its modules on the connection an earlier test closed.
    vi.resetModules();
    try {
      await workspaces.switchWorkspace({ userId: AYESHA }, w1);
      const { previewShortlist, sendShortlist } = await import(webFile('decision-pack/services/sendShortlist.ts'));
      const { answerByChoices } = await import(webFile('decision-pack/domain/send.ts'));
      const { clientPageOf, strongestOf } = await import(webFile('decision-pack/domain/client.ts'));
      const { clientViewFrom } = await import(webFile('decision-pack/domain/pack.ts'));
      const shared = {
        jobId: sae,
        candidateIds: [d.candidateId],
        recommended: [d.candidateId],
        answerBy: answerByChoices(new Date(), 'Asia/Dubai')[0],
        note: 'Worth an hour of your time.',
      };
      const kept = async () =>
        (
          await admin.execute(sql`select
            (select count(*)::int from decisions.pack where job_id = ${sae}) as packs,
            (select count(*)::int from decisions.outbox) as events,
            (select count(*)::int from audit.entry where workspace_id = ${w1}) as audited`)
        )[0];
      const before = await kept();
      const preview = await previewShortlist({ ...shared, recipientName: 'Huda Client' });
      expect(preview).not.toBeNull();
      expect(await kept()).toEqual(before);

      const sent = await sendShortlist({
        ...shared,
        recipients: [{ name: 'Huda Client', email: 'huda@example.com' }],
        remind: false,
        reason: 'Client review',
      });
      expect(sent).toMatchObject({ status: 'linked' });
      const [link] = await admin.execute<{ view: Record<string, unknown> }>(
        sql`select s.view from decisions.pack_share s join decisions.pack p on p.id = s.pack_id where p.job_id = ${sae}`,
      );
      // Read back as the client's page reads it; only the moment each was made differs.
      const pageOf = (view: Record<string, unknown>) => ({
        ...clientPageOf(clientViewFrom(JSON.parse(JSON.stringify(view)), new Set())),
        preparedAt: null,
      });
      const client = pageOf(link?.view ?? {});
      expect(pageOf(preview)).toEqual(client);
      const [member] = client.members;
      expect(member).toMatchObject({ match: 55, upTo: 75, recommended: true, interviewed: true });
      // R31: the rating that moved no score is there, and no summary reads "being prepared" for the link's whole life.
      expect(member.findings).toMatchObject([{ competency: 'Cost and reliability', rating: 'partly_shown', round: 1 }]);
      expect(member.detail.summary.status).toBe('unavailable');
      expect(strongestOf(member)).toEqual({ kind: 'met', name: 'Python service engineering' });
      expect(JSON.stringify(link?.view)).not.toContain('not how he cut it');
    } finally {
      await webDb.$client.end();
    }
  });

  // SAFETY: several checks refuse this: with those of draftShare, submittedRecommendations and createPack all removed it
  // was still refused, by the pack's own reads. This test holds the outcome, whichever check gives it.
  it('only who prepares packs may preview: a hiring owner and an interviewer on the job get the 403 page', async () => {
    const d = await daniel();
    const HANA = id(0xa6);
    await withWorkspace(app, w1, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${HANA}, 'hiring_owner', 'active')`,
      ),
    );
    await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId: HANA, jobId: sae }));
    const webDb = createDb(urlFor('aivera_app'), { max: 4 });
    web.db = () => webDb;
    // As next.config.ts turns it on: forbidden() is then the 403 page.
    vi.stubEnv('__NEXT_EXPERIMENTAL_AUTH_INTERRUPTS', 'true');
    vi.resetModules();
    try {
      const { previewShortlist } = await import(webFile('decision-pack/services/sendShortlist.ts'));
      const { answerByChoices } = await import(webFile('decision-pack/domain/send.ts'));
      for (const userId of [HANA, LINA]) {
        web.userId = userId;
        await workspaces.switchWorkspace({ userId }, w1);
        await expect(
          previewShortlist({
            jobId: sae,
            candidateIds: [d.candidateId],
            answerBy: answerByChoices(new Date(), 'Asia/Dubai')[0],
            note: '',
            recipientName: 'Huda Client',
          }),
        ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
      }
    } finally {
      vi.unstubAllEnvs();
      await webDb.$client.end();
    }
  });

  it('the Partly shown ratings: an interviewer is refused, and a job out of reach reads as none', async () => {
    const d = await daniel();
    expect(await as(FAISAL, w1, (ctx) => interviews.submittedPartlyShown(ctx, sae))).toEqual({});
    await expect(as(LINA, w1, (ctx) => interviews.submittedPartlyShown(ctx, sae))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(d.candidateId).toBeTruthy();
  });
});

describe('Scenario: A question marked "Asked and answered"', () => {
  it('survives the saved draft and the submit, and the competency counts as assessed', async () => {
    const d = await daniel();
    const draft: ScorecardDraft = {
      competencies: [
        {
          competencyId: RETRIEVAL,
          rating: 'clearly_shown',
          note: NOTE,
          // No questions are suggested here, so the interviewer's own entry (empty text) is the one the page shows.
          questions: [{ text: '', mark: 'answered' }],
        },
        { competencyId: COST, rating: null, note: '', questions: [{ text: '', mark: 'not_asked' }] },
      ],
      recommendation: 'more_evidence',
    };
    const marks = async () =>
      (await as(LINA, w1, (ctx) => interviews.getScorecard(ctx, d.interviewId)))?.draft?.competencies.map((c) =>
        c.questions.map((q) => q.mark),
      );
    await as(LINA, w1, (ctx) => interviews.saveScorecardDraft(ctx, d.interviewId, draft, LINA));
    expect(await marks()).toEqual([['answered'], ['not_asked']]);
    const { previewId } = await as(LINA, w1, (ctx) =>
      interviews.previewScorecardRatings(ctx, d.interviewId, [{ competencyId: RETRIEVAL, rating: 'clearly_shown' }]),
    );
    expect(await submit(d.interviewId, previewId)).toEqual({ updated: true });
    // The submitted scorecard lists every competency of the guide (AIV-P1-473): Python, not planned, stays unrated.
    expect(await marks()).toEqual([['answered'], ['not_asked'], [null]]);
  });
});

describe('Scenario: Recommendation does not decide', () => {
  // SAFETY: mutation check: made `submitScorecard` set the application's stage to 'withdrawn' on "Do not recommend"
  // -> this test failed (stage withdrawn).
  it('"Do not recommend for Round 2" is stored on the scorecard; the stage is unchanged and he stays ranked', async () => {
    const d = await daniel();
    const [stage] = await admin.execute<{ stage: string }>(
      sql`select stage from intake.application where id = ${d.applicationId}`,
    );
    await submit(d.interviewId, await prepared(d.interviewId, rated()));
    expect(await admin.execute(sql`select stage from intake.application where id = ${d.applicationId}`)).toEqual([
      stage,
    ]);
    const scorecard = await as(LINA, w1, (ctx) => interviews.getScorecard(ctx, d.interviewId));
    expect(scorecard?.draft?.recommendation).toBe('not_recommended');
    expect(scorecard?.canEdit).toBe(false);
    // AIV-P1-471: the decision pack shows it beside Credalent's suggestion to a recruiter who is not an admin; an
    // interviewer is refused and a hiring owner without the job reads nothing.
    expect(await as(RANIA, w1, (ctx) => interviews.submittedRecommendations(ctx, sae))).toMatchObject({
      [d.interviewId]: 'not_recommended',
    });
    await expect(as(LINA, w1, (ctx) => interviews.submittedRecommendations(ctx, sae))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await as(FAISAL, w1, (ctx) => interviews.submittedRecommendations(ctx, sae))).toEqual({});
    const ranking = await as(AYESHA, w1, (ctx) => assessment.listRanking(ctx, sae));
    expect(ranking.status === 'ranked' && ranking.rows.some((r) => r.candidateId === d.candidateId)).toBe(true);
  });
});

// AIV-P1-784 (F123): the offer apps/web shows on the scorecard and the profile, on the real modules.
describe('Scenario: Round 1 leads to Round 2', () => {
  // SAFETY: mutation check: removed the lookJobIds check from plansRounds -> this test failed (the read was refused, and
  // the profile with it)
  it('offers Round 2 to who plans it, and gives nothing, not a refusal, to a recruiter who only looks at the job', async () => {
    const d = await daniel();
    await submit(d.interviewId, await prepared(d.interviewId, { ...rated(), recommendation: 'shortlist' }));
    const webDb = createDb(urlFor('aivera_app'), { max: 2 });
    web.db = () => webDb;
    try {
      const { nextRoundOffer } = await import(webFile('interviews/services/nextRound.ts'));
      const offer = (userId: string, lookJobIds?: string[]) =>
        as(userId, w1, (ctx) =>
          nextRoundOffer(
            lookJobIds ? { ...ctx, reach: { jobIds: lookJobIds, clientIds: [], hiddenJobIds: [], lookJobIds } } : ctx,
            { applicationId: d.applicationId, jobId: sae },
          ),
        );
      expect(await offer(RANIA)).toEqual({ interviewId: d.interviewId, after: 1, round: 2, name: null });
      expect(await offer(RANIA, [sae])).toBeNull();
      expect(await offer(LINA)).toBeNull();
    } finally {
      await webDb.$client.end();
    }
  });
});

describe('Scenario: Double submit', () => {
  // SAFETY: mutation check: removed the `interview.status === 'completed'` refusal -> this test failed (the second
  // submit was refused as "interview_not_held", not "Already submitted").
  it('a retry after the first committed is "Already submitted" and writes nothing', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    await submit(d.interviewId, previewId);
    const after = await written(d.candidateId, d.interviewId);
    await expect(submit(d.interviewId, previewId)).rejects.toThrow('Already submitted');
    expect(await written(d.candidateId, d.interviewId)).toEqual(after);
  });

  // SAFETY: mutation check: ignored `moveStatus`'s false (the race lost) -> this test failed (both submits went
  // through).
  it('two submits racing on two connections apply once: one wins, the other is "Already submitted"', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    const results = await Promise.allSettled([submit(d.interviewId, previewId), submit(d.interviewId, previewId)]);
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    const refused = results.find((r) => r.status === 'rejected');
    expect(refused?.status === 'rejected' && (refused.reason as Error).message).toBe('Already submitted');
    expect(await written(d.candidateId, d.interviewId)).toMatchObject({ changes: 1, sources: 3, completed: 1 });
  });
});

const closeSae = () => as(AYESHA, w1, (ctx) => jobs.closeJob(ctx, sae, 'Position filled.'));
const reopenSae = () => as(AYESHA, w1, (ctx) => jobs.reopenJob(ctx, sae, 'One more place.'));
/** Everything a scorecard change may write, whole rows, with every audit entry and queued event of the workspace. */
const stored = async (candidateId: string, interviewId: string) =>
  [
    ...(await admin.execute(sql`
      select (select jsonb_agg(r order by r.id) from assessment.result r where candidate_id = ${candidateId}) as results,
             (select jsonb_agg(i order by i.id) from evidence.item i join evidence.source s on s.id = i.source_id
               where s.candidate_id = ${candidateId}) as evidence,
             (select to_jsonb(i) from interviews.interview i where id = ${interviewId}) as interview,
             (select to_jsonb(d) from interviews.scorecard_drafts d where interview_id = ${interviewId}) as draft,
             (select count(*) from audit.entry where workspace_id = ${w1}) as audited,
             (select count(*) from interviews.outbox where workspace_id = ${w1}) as interview_events,
             (select count(*) from evidence.outbox where workspace_id = ${w1}) as evidence_events`)),
  ][0];

describe('Feature: Nothing changes a closed job’s scorecards until it is reopened (AIV-P1-766)', () => {
  // The other tests share the job; reopening an open one writes nothing.
  afterEach(reopenSae);
  // SAFETY: mutation check: skipped `holdOpen` in submitScorecard -> both submit rows failed (updated: true)
  // SAFETY: mutation check: skipped `holdOpen` in saveScorecardDraft -> the save row failed (the save resolved)
  it.each<{ change: string; act: (interviewId: string, previewId: string | null) => Promise<unknown> }>([
    { change: 'submit the scorecard', act: (i, p) => submit(i, p) },
    { change: 'submit it as a workspace admin', act: (i, p) => submit(i, p, AYESHA) },
    {
      change: 'save the scorecard draft',
      act: (i) =>
        as(LINA, w1, (ctx) =>
          interviews.saveScorecardDraft(ctx, i, { ...rated(), recommendation: 'more_evidence' }, LINA),
        ),
    },
  ])('Scenario: A closed job refuses to $change, and it can be finished once reopened', async ({ act }) => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    await closeSae();
    const before = await stored(d.candidateId, d.interviewId);

    await expect(act(d.interviewId, previewId)).rejects.toThrow(
      expect.objectContaining({ name: 'JobClosedError', message: 'This job is closed. Reopen it to make changes.' }),
    );
    // Who may not hold the scorecard is told only that, never that the job is closed.
    // SAFETY: mutation check: held the job before scorecardHolder in submitScorecard -> all three rows failed (JobClosedError)
    await expect(submit(d.interviewId, previewId, NOOR)).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(await stored(d.candidateId, d.interviewId)).toEqual(before);
    // The refusal sends her to the job's page: she can open it, and it reads as closed, which is its banner.
    const page = await as(LINA, w1, async (ctx) => ({
      header: await jobs.getJobHeader(ctx, sae),
      guide: await jobs.listRubricVersions(ctx, sae),
      ranking: (await assessment.listApplicantRankings(ctx, [sae]))[sae]?.status,
      applications: (await intake.peopleOnJobs(ctx, [sae])).has(sae),
    }));
    expect(page).toMatchObject({ header: { job: { stage: 'closed' } }, ranking: 'ranked', applications: true });
    expect(page.guide).toHaveLength(1);

    await reopenSae();
    const scorecard = await as(LINA, w1, (ctx) => interviews.getScorecard(ctx, d.interviewId));
    expect(scorecard).toMatchObject({ canEdit: true, draft: rated() });
    const again = await as(LINA, w1, (ctx) =>
      interviews.previewScorecardRatings(ctx, d.interviewId, [{ competencyId: RETRIEVAL, rating: 'clearly_shown' }]),
    );
    expect(await submit(d.interviewId, again.previewId)).toEqual({ updated: true });
    expect((await latest(d.candidateId))?.backedScore).toBe(75);
    expect((await audit.listFor(w1, { type: 'candidate', id: d.candidateId })).at(-1)).toMatchObject({
      action: 'score.changed',
      actor: { type: 'user', id: LINA },
      occurredAt: NOW,
      note: NOTE,
    });
    const cited = (await latest(d.candidateId))?.competencies.find((c) => c.competencyId === RETRIEVAL)?.proven.itemIds;
    const [note] = await admin.execute<{ id: string }>(sql`select i.id from evidence.item i
      join evidence.source s on s.id = i.source_id where s.candidate_id = ${d.candidateId} and s.kind = 'interview_note'`);
    expect(cited).toContain(note?.id);
  });

  // SAFETY: mutation check: the interviews `holdOpen` port read the job without holding it -> this test and the next failed
  // (nothing waited: the submit saw the job still open)
  it('Scenario: The close comes first: a submit at that moment waits, is refused and changes nothing', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    const before = await written(d.candidateId, d.interviewId);
    let submitting: Promise<unknown> | undefined;
    await as(AYESHA, w1, async (ctx) => {
      await jobs.closeJob(ctx, sae, 'Position filled.');
      submitting = submit(d.interviewId, previewId).catch((error: unknown) => error);
      await untilLockWait(admin);
    });
    expect(await submitting).toBeInstanceOf(JobClosedError);
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
  });

  it('Scenario: The submit comes first: the close waits for it, and the scorecard stays readable afterwards', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    let closing: Promise<unknown> | undefined;
    await as(LINA, w1, async (ctx) => {
      await interviews.submitScorecard(ctx, d.interviewId, { previewId, interviewerUserId: LINA });
      closing = closeSae();
      await untilLockWait(admin);
    });
    await closing;
    expect((await as(AYESHA, w1, (ctx) => jobs.getJob(ctx, sae)))?.stage).toBe('closed');
    expect((await latest(d.candidateId))?.backedScore).toBe(75);
    for (const reader of [LINA, AYESHA])
      expect(await as(reader, w1, (ctx) => interviews.getScorecard(ctx, d.interviewId))).toMatchObject({
        interview: { status: 'completed' },
        draft: {
          competencies: expect.arrayContaining([
            expect.objectContaining({ competencyId: RETRIEVAL, rating: 'clearly_shown', note: NOTE }),
          ]),
        },
      });
  });
});

describe('Scenario: Failure leaves nothing half done', () => {
  // SAFETY: mutation check: `submitScorecard` swallowed the apply's error and returned -> this test failed (the submit
  // resolved, its writes committed).
  it('the assessment write fails: the interview is not completed, no evidence or entry exists, and the draft stays saved', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    const before = await written(d.candidateId, d.interviewId);
    await expect(submit(d.interviewId, previewId, LINA, w1, failing)).rejects.toThrow('assessment write failed');
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
    expect(before.status).toBe('to_schedule');
    const scorecard = await as(LINA, w1, (ctx) => interviews.getScorecard(ctx, d.interviewId));
    expect(scorecard?.draft?.competencies[0]).toMatchObject({ rating: 'clearly_shown', note: NOTE });
    // Try again: it goes through.
    expect(await submit(d.interviewId, previewId)).toEqual({ updated: true });
  });
});

describe('Scenario: Audit entries cannot be altered', () => {
  it("the application role cannot update or delete the submit's entry", async () => {
    const d = await daniel();
    await submit(d.interviewId, await prepared(d.interviewId, rated()));
    for (const statement of [
      sql`update audit.entry set note = 'rewritten' where action = 'score.changed'`,
      sql`delete from audit.entry where action = 'score.changed'`,
    ])
      await expect(withWorkspace(app, w1, (tx) => tx.execute(statement))).rejects.toThrow(/\(42501\)/u);
    const entries = await audit.listFor(w1, { type: 'candidate', id: d.candidateId });
    expect(entries.at(-1)?.note).toBe(NOTE);
  });
});

describe('Scenario: Only the interviewer, on a job they reach, submits', () => {
  it.each([
    ['another interviewer on the job', NOOR, ForbiddenError],
    ['a hiring owner with no grant on the job', FAISAL, ForbiddenError],
  ])('%s is refused and nothing is written', async (_who, userId, error) => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    const before = await written(d.candidateId, d.interviewId);
    await expect(submit(d.interviewId, previewId, userId)).rejects.toBeInstanceOf(error);
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
  });

  it("another workspace's admin cannot find the interview", async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    const before = await written(d.candidateId, d.interviewId);
    await expect(submit(d.interviewId, previewId, AYESHA, w2)).rejects.toThrow('Interview not found');
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
  });
});

// AIV-P2-103: the candidate explains lines of their own file that their evidence cites.
const PATH = 'eval/grader.py';
const CODE = Array.from({ length: 53 }, (_, i) => `synthetic_line_${40 + i} = True`).join('\n');
/** A read repository and an AI reading of it citing `PATH` lines 40 to 92 (the ticket's range; the worker keeps 20). */
const cited = async (workspaceId: string, candidateId: string, authored = 36) => {
  const [sourceId, itemId] = [crypto.randomUUID(), crypto.randomUUID()];
  const url = `https://github.com/daniel-credalent-example/eval-harness-${next++}`;
  await admin.execute(sql`insert into evidence.source
    (id, workspace_id, candidate_id, kind, label, url, captured_at, checked_at, check_method, synthetic, created_at)
    values (${sourceId}, ${workspaceId}, ${candidateId}, 'repository', 'eval-harness', ${url}, now(), now(), 'Commit history', true, now())`);
  await admin.execute(sql`insert into evidence.repository_read
    (workspace_id, source_id, candidate_id, url, emails, status, total_commits, authored_commits, generated_only_commits, generated_checked)
    values (${workspaceId}, ${sourceId}, ${candidateId}, ${url}, '{}', 'read', 40, ${authored}, 0, 0)`);
  await admin.execute(sql`insert into evidence.item
    (id, workspace_id, source_id, candidate_id, excerpt, provenance, strength, limit_statement, synthetic, created_at)
    values (${itemId}, ${workspaceId}, ${sourceId}, ${candidateId}, 'Level 3 of 5, read from eval/grader.py lines 40–92',
      'submitted', 'medium', 'An AI reading of the code, not a verified result.', true, now())`);
  const findings = [
    { anchorLevel: 3, observation: 'Grades answers', path: PATH, startLine: 40, endLine: 92, excerpt: CODE },
  ];
  await admin.execute(sql`insert into evidence.code_reading
    (workspace_id, candidate_id, job_id, competency_id, source_id, status, commit_sha, level, purpose, "limit", findings,
     files_read, files_eligible, item_id, updated_at)
    values (${workspaceId}, ${candidateId}, ${sae}, ${RETRIEVAL}, ${sourceId}, 'read', 'a1b2c3d', 3, 'production',
      'One file.', ${JSON.stringify(findings)}::jsonb, 1, 1, ${itemId}, now())`);
  return itemId;
};
const started = async (over?: Parameters<typeof daniel>[0]) => {
  const d = await daniel(over);
  await as(LINA, w1, (ctx) => interviews.startInterview(ctx, d.interviewId));
  return d;
};
/** The candidate's interview page: its link, their yes to live tasks, and its first ask, so a task may be sent to it. */
const openPage = async (interviewId: string) => {
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '').slice(0, 43);
  await admin.execute(sql`insert into interviews.candidate_links
    (id, workspace_id, interview_id, application_id, round, token_hash, created_at, expires_at)
    select gen_random_uuid(), workspace_id, id, application_id, round, ${createHash('sha256').update(token).digest('hex')},
      ${NOW.toISOString()}::timestamptz, ${NOW.toISOString()}::timestamptz + interval '1 day'
    from interviews.interview where id = ${interviewId}`);
  await admin.execute(sql`insert into interviews.candidate_consents
    (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
    values (gen_random_uuid(), ${w1}, ${interviewId}, false, true, false, 'interview-consent@1', now())`);
  const pages = createPageTasks({
    db: app,
    readJob: readJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    now: () => NOW,
  });
  expect(await pages.pollTask(token)).toEqual({ page: null });
  return { token, pages };
};
const explain = (interviewId: string, itemId: string, over: { question?: string; options?: string[] } = {}) =>
  as(LINA, w1, (ctx) =>
    interviews.sendLiveTask(ctx, interviewId, {
      source: { kind: 'explain_own_code', itemId, finding: 0, question: over.question ?? QUESTION },
      ...(over.options && { options: over.options }),
      title: 'Explain your own code',
      aiPolicy: 'not_allowed',
      minutes: 5,
    }),
  );
const offered = (interviewId: string, userId = LINA) =>
  as(userId, w1, (ctx) => interviews.listOwnCode(ctx, interviewId));
const sentOn = async (interviewId: string) =>
  admin.execute<{ id: string; code: { itemId: string; excerpt: string } | null }>(
    sql`select id, code from interviews.live_task_attempt where interview_id = ${interviewId}`,
  );

describe('Explain your own code (AIV-P2-103)', () => {
  it('Scenario: Send a file from the candidate’s own evidence, and the explanation is linked to the exact code, at most Medium', async () => {
    const d = await started();
    const itemId = await cited(w1, d.candidateId);
    expect(await offered(d.interviewId)).toEqual([
      {
        itemId,
        finding: 0,
        competencyId: RETRIEVAL,
        path: PATH,
        startLine: 40,
        endLine: 92,
        excerpt: CODE,
        question: QUESTION,
      },
    ]);
    const { token, pages } = await openPage(d.interviewId);
    const { attemptId } = await explain(d.interviewId, itemId);
    // SAFETY: mutation check: pageOf returned attempt.code as stored (before the time box, with its item id) -> this test failed
    expect((await pages.pollTask(token))?.page?.code).toBeNull();
    const page = await pages.startTask(token);
    expect(page).toMatchObject({ scenario: QUESTION, options: null });
    expect(page?.code).toEqual({ path: PATH, startLine: 40, endLine: 92, excerpt: CODE });
    expect(JSON.stringify(page)).not.toMatch(/github|eval-harness|credalent-example/i);
    expect(JSON.stringify(page)).not.toContain(itemId);
    // The answer box is optional: nothing written still counts as explained in the call.
    expect(await pages.saveAnswer(token, { answer: '', format: 'text', disclosure: '' }, true)).toBe('sent');
    expect(await sentOn(d.interviewId)).toMatchObject([{ id: attemptId, code: { itemId, excerpt: CODE } }]);
    const [view] = await as(LINA, w1, (ctx) => interviews.getLiveTasks(ctx, d.interviewId));
    expect(view?.code).toEqual({ path: PATH, startLine: 40, endLine: 92 });

    await submit(d.interviewId, await prepared(d.interviewId, rated()));
    const items = await admin.execute<{ excerpt: string; strength: string; provenance: string }>(sql`
      select i.excerpt, i.strength, i.provenance from evidence.item i join evidence.source s on s.id = i.source_id
       where s.candidate_id = ${d.candidateId} and s.kind = 'interview_note'`);
    // One note, the interviewer's word: Medium, never "Independently corroborated", and no code in its text.
    expect(items).toMatchObject([{ strength: 'medium', provenance: 'submitted' }]);
    expect(items[0]?.excerpt).toContain("About the candidate's own code: eval/grader.py, lines 40–92.");
    expect(items[0]?.excerpt).not.toContain('synthetic_line_');
  });

  // SAFETY: mutation check: dropped the 'unmatched' check from creditedCode -> this test failed (the file was offered)
  it('Scenario: Only credited files are offered: none of an unmatched repository, nor for a competency not in the interview', async () => {
    const d = await started();
    const itemId = await cited(w1, d.candidateId, 0);
    await openPage(d.interviewId);
    expect(await offered(d.interviewId)).toEqual([]);
    await expect(explain(d.interviewId, itemId)).rejects.toMatchObject({ code: 'task_not_found' });
    const cost = await started({ competencyIds: [COST] });
    await cited(w1, cost.candidateId);
    expect(await offered(cost.interviewId)).toEqual([]);
    expect(await sentOn(d.interviewId)).toEqual([]);
  });

  // SAFETY: mutation check: dropped the candidate filter from the code readings and the repository reads (every candidate
  // on the job listed) -> this test failed (the other candidate's file was sent)
  it('Scenario: Another candidate’s file is refused, and no attempt is stored', async () => {
    const d = await started();
    await cited(w1, d.candidateId);
    const other = await started();
    const theirs = await cited(w1, other.candidateId);
    await openPage(d.interviewId);
    await expect(explain(d.interviewId, theirs)).rejects.toMatchObject({ code: 'task_not_found' });
    expect(await sentOn(d.interviewId)).toEqual([]);
  });

  it('another workspace’s file is refused, and with the repository filter removed row-level security alone hides it', async () => {
    const d = await started();
    const theirs = await cited(w2, d.candidateId);
    await openPage(d.interviewId);
    await expect(explain(d.interviewId, theirs)).rejects.toMatchObject({ code: 'task_not_found' });
    expect(await sentOn(d.interviewId)).toEqual([]);
    const seen = (workspaceId: string) =>
      withWorkspace(app, workspaceId, (tx) =>
        tx.execute(sql`select 1 from evidence.code_reading where item_id = ${theirs}`),
      );
    expect(await seen(w1)).toHaveLength(0);
    expect(await seen(w2)).toHaveLength(1);
  });

  it('a question that changed since the preview, or a multiple-choice warm-up, is refused, and no attempt is stored', async () => {
    const d = await started();
    const itemId = await cited(w1, d.candidateId);
    await openPage(d.interviewId);
    for (const over of [{ question: 'An older question?' }, { options: ['Yes', 'No'] }])
      await expect(explain(d.interviewId, itemId, over)).rejects.toMatchObject({ code: 'task_not_found' });
    expect(await sentOn(d.interviewId)).toEqual([]);
  });

  it('only who holds the scorecard reads the files', async () => {
    const d = await started();
    await cited(w1, d.candidateId);
    await expect(offered(d.interviewId, NOOR)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

const after = async (interviewId: string) => [
  ...(await admin.execute(sql`select i.interviewer_user_id as interviewer, i.status, d.updated_by as draft_of
      from interviews.interview i left join interviews.scorecard_drafts d on d.interview_id = i.id
      where i.id = ${interviewId}`)),
];

// AIV-P2-213: Lina leaves and her interview goes to Noor. As the hand-over does: the round is held, Noor holds the
// interview and Lina's draft is deleted. A save, or a submit, that Lina's page sent just before waits, then is refused.
const handOver = async (tx: Tx, interviewId: string) => {
  await tx.execute(sql`select id from interviews.interview where id = ${interviewId} for update`);
  await tx.execute(sql`update interviews.interview set interviewer_user_id = ${NOOR} where id = ${interviewId}`);
  await tx.execute(sql`delete from interviews.scorecard_drafts where interview_id = ${interviewId}`);
};
const handedOver = (interviewId: string, late: () => Promise<unknown>) =>
  whileHeld({ admin, db: app, workspaceId: w1 }, (tx) => handOver(tx, interviewId), late);
const handOverDone = (interviewId: string) => withWorkspace(app, w1, (tx) => handOver(tx, interviewId));

describe('Scenario: A scorecard sent while its interview is handed over', () => {
  // SAFETY: mutation check: read the holder once, with no `heldForWriting`, in saveScorecardDraft -> both rows failed
  // (Lina's and the admin's copy of her draft landed on Noor's interview)
  it.each([
    ['Lina’s autosave', LINA, { name: 'ForbiddenError' }],
    ['an admin’s save of the draft they had open', AYESHA, { code: 'interviewer_changed' }],
  ])('%s is refused, and Noor starts with an empty scorecard', async (_who, userId, refusal) => {
    const d = await daniel();
    await prepared(d.interviewId, rated());
    const late = await handedOver(d.interviewId, () =>
      as(userId, w1, (ctx) => interviews.saveScorecardDraft(ctx, d.interviewId, rated(), LINA)),
    );
    expect(late).toMatchObject(refusal);
    expect(await after(d.interviewId)).toEqual([{ interviewer: NOOR, status: 'to_schedule', draft_of: null }]);
  });

  // SAFETY: mutation check: read the holder once, with no `heldForWriting`, in submitScorecard -> this test failed
  // (Noor's interview was completed on Lina's words)
  it('Lina’s submit is refused: the interview stays open for Noor and no score changes', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    const before = await written(d.candidateId, d.interviewId);
    const late = await handedOver(d.interviewId, () => submit(d.interviewId, previewId));
    expect(late).toBeInstanceOf(ForbiddenError);
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
    expect(await after(d.interviewId)).toEqual([{ interviewer: NOOR, status: 'to_schedule', draft_of: null }]);
  });

  // SAFETY: mutation check: compared the two reads with each other, not with the page's interviewer, in `heldForWriting`
  // -> this test failed (Lina's words were stored, then submitted, on Noor's interview)
  it('an admin’s page left open since before the hand-over saves and submits nothing', async () => {
    const d = await daniel();
    const previewId = await prepared(d.interviewId, rated());
    await handOverDone(d.interviewId);
    const before = await written(d.candidateId, d.interviewId);
    await expect(
      as(AYESHA, w1, (ctx) => interviews.saveScorecardDraft(ctx, d.interviewId, rated(), LINA)),
    ).rejects.toMatchObject({ code: 'interviewer_changed' });
    await expect(submit(d.interviewId, previewId, AYESHA)).rejects.toMatchObject({ code: 'interviewer_changed' });
    expect(await written(d.candidateId, d.interviewId)).toEqual(before);
    expect(await after(d.interviewId)).toEqual([{ interviewer: NOOR, status: 'to_schedule', draft_of: null }]);
  });
});
