import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAiClient, fakeProvider, memoryTokenBudget } from '@credalent/ai';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceItemView } from '@credalent/evidence';
import type { IntakeContract } from '@credalent/intake';
import { createApplicationReads, createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Feature: Suggest a rubric change from calibration (AIV-P2-072), against real PostgreSQL as the non-owner aivera_app
// role, wired as apps/web/src/server/assessment.ts wires it, with the fake model. Synthetic cast only: "Senior AI
// Engineer" on rubric version 2, seven applicants; Layla Haddad and Hassan Barakat (Head of Engineering) both rate
// Rana Malik higher for product judgement.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const OMAR_AGENCY = id(0xd1); // creates Gulf Talent Partners: its admin
const LAYLA = id(0xd2); // Layla Haddad, recruiter
const HASSAN = id(0xd3); // Hassan Barakat, Head of Engineering: hiring owner granted Senior AI Engineer
const DANIEL_REYES = id(0xd4); // interviewer granted Senior AI Engineer
const NOW = new Date('2026-12-10T09:00:00.000Z');

// Python service engineering 60%, Product judgement 15%, Retrieval and evaluation 25%, each needed at level 3.
// Proven [Python, Product, Retrieval] per applicant, ranked in this order; Rana Malik is #7, with a Python claim that
// makes her the widest claim range in 5 to 10, so she is among the six (AIV-P2-070).
const PEOPLE: [string, [number, number, number]][] = [
  ['Sara Al Qahtani', [3, 1, 3]],
  ['Huda Al Mansoori', [3, 2, 2]],
  ['Arjun Menon', [3, 0, 2]],
  ['Omar Al Suwaidi', [2, 0, 3]],
  ['Daniel Novak', [2, 1, 2]],
  ['Priya Nair', [2, 0, 1]],
  ['Rana Malik', [1, 3, 1]],
];
const REASONS = ['Product judgement the CV undersells.', 'Rana Malik led the pricing launch; real product judgement.'];
const SUGGESTION = JSON.stringify({
  change: {
    weights: [
      { competency: 'K2', from: 15, to: 20 },
      { competency: 'K1', from: 60, to: 55 },
    ],
    citations: [
      { sourceId: 'S1', quote: 'Product judgement the CV undersells' },
      { sourceId: 'S2', quote: 'real product judgement' },
    ],
  },
});

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let assessment: AssessmentContract;
let modelCalls = 0;
let w1: string;
let sae: string;
let v2: string;
let rana: string;
/** "Propose as rubric version 3" as the page sends it: Product judgement from 15% to 20%, from Python service engineering. */
let proposal: Parameters<AssessmentContract['proposeRubricChange']>[1];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, w1, fn);
const inWorkspace =
  (userId: string) =>
  <T>(work: (ctx: WorkspaceContext) => Promise<T>) =>
    as(userId, work);
const ranking = () => as(LAYLA, (ctx) => assessment.listRanking(ctx, sae));
const versions = async () => (await as(LAYLA, (ctx) => jobs.listRubricVersions(ctx, sae))) ?? [];
const suggest = (userId: string) => assessment.suggestRubricChange(inWorkspace(userId), sae);
const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: 'A repository or a document',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
});
const entries = (action: string) =>
  admin.execute<{ actor_id: string; occurred_at: string; subject_id: string; after: Record<string, unknown> }>(
    sql`select actor_id, occurred_at, subject_id, after from audit.entry where action = ${action} order by seq`,
  );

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
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit, () => NOW);
  const model = createAiClient({
    provider: fakeProvider({ completion: SUGGESTION }),
    budget: memoryTokenBudget(),
    sleep: async () => {},
  });
  assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    createCandidateJobResolver(jobs),
    createApplicationReads().candidatesForJobs,
    // No explanation, score change, questions, trade-offs, proposal, job evidence or AI draft ports: none is read here.
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      ai: {
        generateStructured: (input) => {
          modelCalls++;
          return model.generateStructured(input);
        },
      },
      approvedRubric: createApprovedRubricReads().approvedRubric,
      identifiersOf: async (ctx, candidateId) => {
        const person = await readPersonAsSystem(ctx.tx, ctx.workspaceId, candidateId);
        return person ? { names: [person.displayName], emails: person.emails, phones: person.phones } : undefined;
      },
    },
  );

  w1 = await workspaces
    .createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: OMAR_AGENCY,
    })
    .then((w) => w.id);
  sae = await as(OMAR_AGENCY, (ctx) =>
    jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      hiringOwnerUserId: null,
      description: 'Senior AI Engineer, synthetic demo job.',
      synthetic: true,
    }),
  ).then((j) => j.id);
  // Version 1, then version 2 in force, as the artboard's "Keep version 2".
  for (const weights of [
    [50, 25, 25],
    [60, 15, 25],
  ])
    v2 = await as(OMAR_AGENCY, async (ctx) => {
      const saved = await jobs.saveRubric(ctx, sae, {
        successStatement: 'Ships reliable LLM systems.',
        competencies: [
          competency('Python service engineering', weights[0] ?? 0),
          competency('Product judgement', weights[1] ?? 0),
          competency('Retrieval and evaluation', weights[2] ?? 0),
        ],
      });
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.');
      return saved.id;
    });
  const rubric = await as(OMAR_AGENCY, (ctx) => createApprovedRubricReads().approvedRubric(ctx.tx, w1, sae));
  const competencies = (rubric?.competencies ?? []).map((c) => ({ ...c, type: 'mandatory' as const }));

  for (const [i, [name, levels]] of PEOPLE.entries()) {
    const { personId } = await as(OMAR_AGENCY, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId: sae,
        person: {
          displayName: name,
          identifiers: [{ type: 'email', value: `applicant${i + 1}@example.com` }],
          synthetic: true,
        },
        source: 'linkedin',
      }),
    );
    const item = (k: number, level: number, proven: boolean) =>
      ({
        id: randomUUID(),
        candidateId: personId,
        sourceId: randomUUID(),
        excerpt: 'Synthetic excerpt.',
        strength: proven ? 'medium' : 'claim',
        provenance: proven ? 'submitted' : 'claim',
        source: { kind: 'repository' },
        competencies: [{ jobId: sae, competencyId: competencies[k]?.id ?? '', level }],
      }) as unknown as EvidenceItemView;
    const evidence = [
      ...levels.flatMap((level, k) => (level === 0 ? [] : [item(k, level, true)])),
      ...(name === 'Rana Malik' ? [item(0, 3, false)] : []),
    ];
    await as(OMAR_AGENCY, (ctx) =>
      assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: sae,
        rubric: { versionId: v2, competencies },
        evidence,
      }),
    );
    if (name === 'Rana Malik') rana = personId;
  }

  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${LAYLA}, 'recruiter', 'active'), (${w1}, ${HASSAN}, 'hiring_owner', 'active'),
      (${w1}, ${DANIEL_REYES}, 'interviewer', 'active')`),
  );
  for (const userId of [HASSAN, DANIEL_REYES])
    await as(OMAR_AGENCY, (ctx) => workspaces.grantJobAccess(ctx, { userId, jobId: sae }));
  const started = await as(LAYLA, (ctx) => assessment.startCalibration(ctx, sae));
  if (started.status !== 'started') throw new Error(`Calibration ${started.status}`);
  const [python, product] = rubric?.competencies ?? [];
  proposal = {
    jobId: sae,
    rubricVersionId: v2,
    weights: [
      { competencyId: product?.id ?? '', from: 15, to: 20 },
      { competencyId: python?.id ?? '', from: 60, to: 55 },
    ],
    views: [
      { candidateId: rana, userId: LAYLA },
      { candidateId: rana, userId: HASSAN },
    ],
  };
  for (const [userId, reason] of [
    [LAYLA, REASONS[0]],
    [HASSAN, REASONS[1]],
  ] as const)
    await as(userId, (ctx) =>
      assessment.recordView(ctx, { calibrationId: started.calibrationId, candidateId: rana, view: 'higher', reason }),
    );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

// The scenarios run in order: the interviewer, the suggestion and "Keep" change nothing; the proposal comes last.
describe('Scenario: Only people on the job', () => {
  // The job-scope check before the model call is mutation-checked in modules/assessment calibrationChange.test.ts.
  it('an interviewer gets 403 on the suggestion and the proposal; no model is asked and no version is created', async () => {
    const before = await versions();
    await expect(suggest(DANIEL_REYES)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(as(DANIEL_REYES, (ctx) => assessment.proposeRubricChange(ctx, proposal))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(as(DANIEL_REYES, (ctx) => assessment.keepRubricVersion(ctx, sae, v2))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(modelCalls).toBe(0);
    expect(await versions()).toEqual(before);
  });
});

describe('Scenario: The suggestion and its effect', () => {
  it('moves Rana Malik from #7 to #6, keeps the top three, and leaves the ranking as it was', async () => {
    const before = await ranking();
    const suggestion = await suggest(LAYLA);
    expect(suggestion).toMatchObject({
      status: 'suggested',
      rubricVersionId: v2,
      version: 2,
      weights: [
        { name: 'Product judgement', from: 15, to: 20 },
        { name: 'Python service engineering', from: 60, to: 55 },
      ],
      views: [
        { candidateId: rana, userId: LAYLA },
        { candidateId: rana, userId: HASSAN },
      ],
      drafted: 0,
      moves: [{ candidateId: rana, from: 7, to: 6 }],
      topThreeSame: true,
    });
    expect(await ranking()).toEqual(before);
  });
});

describe('Scenario: Keep the current version', () => {
  it('records the choice; no version is created and nothing in the ranking changes', async () => {
    const [before, rankingBefore] = [await versions(), await ranking()];
    await as(LAYLA, (ctx) => assessment.keepRubricVersion(ctx, sae, v2));
    expect(await versions()).toEqual(before);
    expect(await ranking()).toEqual(rankingBefore);
    expect((await entries('calibration.change_kept')).map((e) => [e.actor_id, e.after])).toEqual([
      [LAYLA, { jobId: sae, rubricVersionId: v2, version: 2 }],
    ]);
    expect(await suggest(LAYLA)).toEqual({ status: 'kept', version: 2 });
  });
});

describe('Scenario: Propose a new version', () => {
  // SAFETY: mutation check: approved the draft in proposeRubricChange after submitRubric -> this test failed (the
  // ranking moved to version 3, which nobody is assessed on)
  it('creates draft version 3 "From calibration", sent for approval; every score and rank still comes from version 2', async () => {
    const rankingBefore = await ranking();
    // The hiring owner sees the suggestion but the scoring guide is the recruiter's to change (ADR-014).
    await expect(as(HASSAN, (ctx) => assessment.proposeRubricChange(ctx, proposal))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await as(LAYLA, (ctx) => assessment.proposeRubricChange(ctx, proposal))).toEqual({ version: 3 });

    const [draft, approved] = await versions();
    expect(draft).toMatchObject({ version: 3, status: 'awaiting_approval', changeNote: 'From calibration' });
    expect(draft?.competencies.map((c) => [c.name, c.weightPercent])).toEqual([
      ['Python service engineering', 55],
      ['Product judgement', 20],
      ['Retrieval and evaluation', 25],
    ]);
    expect(approved).toMatchObject({ id: v2, version: 2, status: 'approved' });
    expect(await ranking()).toEqual(rankingBefore);
    expect(rankingBefore).toMatchObject({ status: 'ranked', rubricVersionId: v2 });
    const latest = await as(LAYLA, (ctx) => assessment.getLatestAssessment(ctx, rana, sae));
    expect(latest?.rubricVersionId).toBe(v2);

    // Audited last, with the recruiter's id and the time; the reasons stay in assessment.calibration_view.
    const proposed = await entries('calibration.change_proposed');
    expect(proposed.map((e) => [e.actor_id, new Date(e.occurred_at).toISOString(), e.after])).toEqual([
      [
        LAYLA,
        NOW.toISOString(),
        {
          jobId: sae,
          rubricVersionId: draft?.id,
          version: 3,
          fromVersionId: v2,
          fromVersion: 2,
          views: `${rana}/${LAYLA} ${rana}/${HASSAN}`,
          drafted: 0,
        },
      ],
    ]);
    const [last] = await admin.execute<{ action: string }>(
      sql`select action from audit.entry order by seq desc limit 1`,
    );
    expect(last?.action).toBe('calibration.change_proposed');
    expect(JSON.stringify(proposed)).not.toContain('product judgement');
    expect(await suggest(LAYLA)).toEqual({ status: 'proposed', version: 3, inForce: 2 });
  });
});
