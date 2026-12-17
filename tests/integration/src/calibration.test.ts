import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAiClient, fakeProvider, memoryTokenBudget } from '@credalent/ai';
import type { AssessmentContract, ViewInput } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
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
import { ZodError } from 'zod';

// Feature: Record calibration views (AIV-P2-070), against real PostgreSQL as the non-owner aivera_app role (ADR-004,
// ADR-005), wired as apps/web/src/server/assessment.ts wires it. Synthetic cast only. The selection rule's "Senior AI
// Engineer" ranking of nineteen is a unit fixture (domain/calibration.test.ts): here twelve applicants rank so the six
// are #1 to #4, #6 (widest claim range in 5 to 10) and #12 Rana Malik (widest below 10).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const OMAR_AGENCY = id(0xc1); // creates Gulf Talent Partners: its admin
const LAYLA = id(0xc2); // Layla Haddad, recruiter
const HASSAN = id(0xc3); // Hassan Barakat, Head of Engineering: hiring owner granted Senior AI Engineer
const KARIM = id(0xc4); // a hiring owner with no grant
const DANIEL_REYES = id(0xc5); // interviewer granted Senior AI Engineer
const SAMPLE = id(0xc6); // creates Sample Logistics LLC
const NOW = new Date('2026-12-10T09:00:00.000Z');
const REASON = 'Led a product decision with clear results the CV undersells';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let assessment: AssessmentContract;
let drafting: AssessmentContract;
let w1: string;
let w2: string;
let sae: string;
/** The twelve applicants, by rank (index 0 is #1). */
let ranked: string[];
let rana: string;
let calibrationId: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const record = (userId: string, input: Omit<ViewInput, 'calibrationId'>) =>
  as(userId, w1, (ctx) => assessment.recordView(ctx, { calibrationId, ...input }));
const summary = (userId: string) => as(userId, w1, (ctx) => assessment.calibrationSummary(ctx, sae));

const views = () =>
  admin.execute<{ candidate_id: string; user_id: string; view: string; reason: string | null; origin: string }>(
    sql`select candidate_id, user_id, view, reason, origin from assessment.calibration_view
      order by recorded_at, user_id`,
  );
const viewAudits = async () =>
  (
    await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from audit.entry where action = 'calibration.view_recorded'`,
    )
  )[0]?.n;
const nothingSaved = async (attempt: () => Promise<unknown>, error: new (...args: never[]) => Error) => {
  const [before, audits] = [await views(), await viewAudits()];
  await expect(attempt()).rejects.toBeInstanceOf(error);
  expect(await views()).toEqual(before);
  expect(await viewAudits()).toBe(audits);
};

const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: 'A repository or a document',
  weightPercent,
  levelNeeded: 5,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
});
// Layla Haddad's view of Rana Malik written past the use case, for the database's own check.
const insertView = (view: string, reason: string | null) =>
  withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into assessment.calibration_view (workspace_id, calibration_id, candidate_id, user_id, view,
      reason, recorded_at) values (${w1}, ${calibrationId}, ${rana}, ${LAYLA}, ${view}, ${reason}, now())`),
  );

// Two competencies: A weighs 80 and B 20, each needed at level 5. Proven A and B levels give the backed score; claimed
// levels widen "up to". [proven A, claimed A, proven B, claimed B] per rank.
const PROFILES: [number, number, number, number][] = [
  [5, 0, 0, 1], // #1: 80 up to 84
  [4, 0, 0, 0], // #2: 64 up to 64
  [3, 5, 0, 0], // #3: 48 up to 80
  [2, 0, 0, 2], // #4: 32 up to 40
  [0, 0, 5, 0], // #5: 20 up to 20, range 0
  [1, 5, 0, 3], // #6: 16 up to 92, range 76: the widest of 5 to 10
  [1, 5, 0, 0], // #7: 16 up to 80
  [1, 4, 0, 0], // #8: 16 up to 64
  [1, 3, 0, 0], // #9: 16 up to 48
  [1, 2, 0, 0], // #10: 16 up to 32
  [0, 1, 3, 0], // #11: 12 up to 28, range 16
  [0, 3, 2, 0], // #12 Rana Malik: 8 up to 56, range 48: the widest below 10
];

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
  assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    createCandidateJobResolver(jobs),
    createApplicationReads().candidatesForJobs,
  );
  // "Calibrate with AI" wired as apps/web wires it, on the fake model: every candidate drafted "agree" on their one item.
  const answer = {
    draft: { view: 'agree', reason: null, citations: [{ sourceId: 'S1', quote: 'Synthetic excerpt.' }] },
  };
  drafting = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    createCandidateJobResolver(jobs),
    createApplicationReads().candidatesForJobs,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      ai: createAiClient({
        provider: fakeProvider({ completion: JSON.stringify(answer) }),
        budget: memoryTokenBudget(),
      }),
      approvedRubric: createApprovedRubricReads().approvedRubric,
      evidence: async (_ctx, candidateId) => [
        {
          id: candidateId,
          excerpt: 'Synthetic excerpt.',
          strength: 'medium',
          provenance: 'submitted',
          source: { kind: 'repository', label: 'rag-service' },
          competencies: [],
        } as unknown as EvidenceItemView,
      ],
      identifiersOf: async () => ({ names: [], emails: [], phones: [] }),
      sealSecret: 'a synthetic seal secret of at least thirty-two characters',
    },
  );

  const workspace = (name: string, creatorUserId: string) =>
    workspaces
      .createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })
      .then((w) => w.id);
  w1 = await workspace('Gulf Talent Partners', OMAR_AGENCY);
  w2 = await workspace('Sample Logistics LLC', SAMPLE);
  sae = await as(OMAR_AGENCY, w1, (ctx) =>
    jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      hiringOwnerUserId: null,
      description: 'Senior AI Engineer, synthetic demo job.',
      synthetic: true,
    }),
  ).then((j) => j.id);
  const rubric = await as(OMAR_AGENCY, w1, async (ctx) => {
    const saved = await jobs.saveRubric(ctx, sae, {
      successStatement: 'Ships reliable LLM systems.',
      competencies: [competency('LLM systems in production', 80), competency('Product judgement', 20)],
    });
    await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.');
    return saved;
  });
  const [a, b] = [id(0xa1), id(0xa2)];
  const competencies = [
    { id: a, weightPercent: 80, levelNeeded: 5, type: 'mandatory' as const },
    { id: b, weightPercent: 20, levelNeeded: 5, type: 'mandatory' as const },
  ];

  // An evidence item as the evidence contract returns it, with the fields the score reads.
  const item = (candidateId: string, competencyId: string, level: number, proven: boolean) =>
    ({
      id: randomUUID(),
      candidateId,
      sourceId: randomUUID(),
      excerpt: 'Synthetic excerpt.',
      strength: proven ? 'medium' : 'claim',
      provenance: proven ? 'submitted' : 'claim',
      source: { kind: 'repository' },
      competencies: [{ jobId: sae, competencyId, level }],
    }) as unknown as EvidenceItemView;

  ranked = [];
  for (const [i, [provenA, claimedA, provenB, claimedB]] of PROFILES.entries()) {
    const name = i === 11 ? 'Rana Malik' : `Synthetic Applicant ${i + 1}`;
    const { personId } = await as(OMAR_AGENCY, w1, (ctx) =>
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
    const evidence = [
      ...(provenA ? [item(personId, a, provenA, true)] : []),
      ...(claimedA ? [item(personId, a, claimedA, false)] : []),
      ...(provenB ? [item(personId, b, provenB, true)] : []),
      ...(claimedB ? [item(personId, b, claimedB, false)] : []),
    ];
    await as(OMAR_AGENCY, w1, (ctx) =>
      assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: sae,
        rubric: { versionId: rubric.id, competencies },
        evidence,
      }),
    );
    ranked.push(personId);
  }
  rana = ranked[11] ?? '';

  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${LAYLA}, 'recruiter', 'active'), (${w1}, ${HASSAN}, 'hiring_owner', 'active'),
      (${w1}, ${KARIM}, 'hiring_owner', 'active'), (${w1}, ${DANIEL_REYES}, 'interviewer', 'active')`),
  );
  for (const userId of [HASSAN, DANIEL_REYES])
    await as(OMAR_AGENCY, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId, jobId: sae }));
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

// The scenarios run in order and share one calibration: the first starts it (`calibrationId`), and Layla Haddad's
// "higher" for Rana Malik in "A view changes no score" is one of her six in "Agreement counts per person".
describe('Scenario: The six candidates for Senior AI Engineer', () => {
  it('nothing is started before anyone starts it', async () => {
    expect(await summary(LAYLA)).toMatchObject({ status: 'not_started' });
  });

  it('are #1 to #4, #6 and #12 Rana Malik, with their rank and backed score; starting again keeps the same six', async () => {
    const started = await as(LAYLA, w1, (ctx) => assessment.startCalibration(ctx, sae));
    if (started.status !== 'started') throw new Error(`Calibration ${started.status}`);
    calibrationId = started.calibrationId;
    const six = [0, 1, 2, 3, 5, 11].map((i) => ranked[i]);
    expect(started.candidateIds).toEqual(six);
    expect(started.rows.map((r) => [r.candidateId, r.rank, r.backedScore, r.upperBound])).toEqual([
      [six[0], 1, 80, 84],
      [six[1], 2, 64, 64],
      [six[2], 3, 48, 80],
      [six[3], 4, 32, 40],
      [six[4], 6, 16, 92],
      [rana, 12, 8, 56],
    ]);
    const again = await as(HASSAN, w1, (ctx) => assessment.startCalibration(ctx, sae));
    expect(again).toMatchObject({ status: 'started', calibrationId, candidateIds: six });
  });
});

describe('Scenario: A disagreement needs a reason', () => {
  // SAFETY: mutation check: removed the reason_required refine in domain/calibration.ts -> this test failed (the
  // database's check refused the row instead, as a 23514 error, not a ZodError)
  it('"higher" for Rana Malik with no reason is refused before anything is read, and nothing is saved', async () => {
    await nothingSaved(() => record(LAYLA, { candidateId: rana, view: 'higher' }), ZodError);
    await nothingSaved(() => record(LAYLA, { candidateId: rana, view: 'higher', reason: '   ' }), ZodError);
  });

  it('the database refuses "lower" with an empty reason, and "agree" with one', async () => {
    await expect(insertView('lower', ' ')).rejects.toThrow(expect.objectContaining({ code: '23514' }));
    await expect(insertView('higher', null)).rejects.toThrow(expect.objectContaining({ code: '23514' }));
    await expect(insertView('agree', 'Fine')).rejects.toThrow(expect.objectContaining({ code: '23514' }));
  });
});

describe('Scenario: A view changes no score', () => {
  // SAFETY: mutation check: recordView stored a copy of the candidate's latest result with the backed score raised by
  // 10 for "higher" -> this test failed (score and ranking changed)
  it('"higher" for Rana Malik leaves her backed score, rank and stage as they were, and is audited without the reason', async () => {
    const read = async () => ({
      ...(await as(LAYLA, w1, async (ctx) => ({
        latest: await assessment.getLatestAssessment(ctx, rana, sae),
        ranking: await assessment.listRanking(ctx, sae),
        history: await assessment.scoreHistory(ctx, rana, sae),
      }))),
      stages: [
        ...(await admin.execute(sql`select person_id, stage from intake.application where job_id = ${sae} order by 1`)),
      ],
    });
    const before = await read();
    await record(LAYLA, { candidateId: rana, view: 'higher', reason: REASON });
    expect(await read()).toEqual(before);

    const [entry] = (await audit.listFor(w1, { type: 'candidate', id: rana })).filter(
      (e) => e.action === 'calibration.view_recorded',
    );
    expect(entry).toMatchObject({
      action: 'calibration.view_recorded',
      actor: { type: 'user', id: LAYLA },
      occurredAt: NOW,
      after: { calibrationId, jobId: sae, view: 'higher', origin: 'person' },
      note: null,
    });
    expect(JSON.stringify(entry)).not.toContain('product decision');
  });
});

describe('Scenario: Agreement counts per person', () => {
  it('Layla Haddad 4 of 6 and the Head of Engineering 5 of 6, with Rana Malik moved higher by both', async () => {
    for (const [i, candidateId] of ranked.entries()) {
      if (![0, 1, 2, 3, 5].includes(i)) continue;
      await record(
        LAYLA,
        i === 1
          ? { candidateId, view: 'lower', reason: 'Little confirmed by a second source.' }
          : { candidateId, view: 'agree' },
      );
      await record(HASSAN, { candidateId, view: 'agree' });
    }
    await record(HASSAN, { candidateId: rana, view: 'higher', reason: 'Product judgement the CV undersells.' });
    const read = await summary(HASSAN);
    expect(read).toMatchObject({
      status: 'started',
      people: [
        { userId: LAYLA, agreed: 4, recorded: 6, drafted: 0 },
        { userId: HASSAN, agreed: 5, recorded: 6, drafted: 0 },
      ],
      movedTogether: [{ candidateId: rana, view: 'higher' }],
    });
  });

  it('changing a view keeps one row per person and candidate, and audits both', async () => {
    const audits = await viewAudits();
    await record(LAYLA, { candidateId: ranked[0] ?? '', view: 'higher', reason: 'Strongest checked evidence.' });
    await record(LAYLA, { candidateId: ranked[0] ?? '', view: 'agree' });
    const mine = (await views()).filter((v) => v.user_id === LAYLA && v.candidate_id === ranked[0]);
    expect(mine).toEqual([expect.objectContaining({ view: 'agree', reason: null })]);
    expect(await viewAudits()).toBe((audits ?? 0) + 2);
  });

  // AIV-P2-142 (owner amendment, 10 Dec 2026): "Calibrate with AI" stores nothing; a draft the person confirms
  // unchanged, with its seal, is stored as `ai_draft`, the actor still the person; an edit makes it `person`. The
  // server sets the origin: the caller sends only the seal.
  it('drafting stores nothing; confirming stores both origins, audits each, changes no ranking, and counts per person', async () => {
    const [first, second] = [ranked[0] ?? '', ranked[1] ?? ''];
    const [before, audits] = [await views(), await viewAudits()];
    const ranking = await as(HASSAN, w1, (ctx) => assessment.listRanking(ctx, sae));
    const draft = await drafting.draftCalibration((work) => as(HASSAN, w1, work), sae);
    if (draft?.status !== 'drafted') throw new Error(`Calibration draft ${draft?.status}`);
    expect([await views(), await viewAudits()]).toEqual([before, audits]);
    const sealOf = (candidateId: string) => draft.drafts.find((d) => d.candidateId === candidateId)?.draft?.seal;
    const confirm = (input: Omit<ViewInput, 'calibrationId'>) =>
      as(HASSAN, w1, (ctx) => drafting.recordView(ctx, { calibrationId, ...input }));
    // "Confirm all" is all or none: with one candidate outside the six, nothing is written and nothing audited.
    const confirmAll = (ids: string[]) =>
      as(HASSAN, w1, (ctx) =>
        drafting.recordViews(
          ctx,
          ids.map((candidateId) => ({ calibrationId, candidateId, view: 'agree', draft: sealOf(candidateId) ?? null })),
        ),
      );
    await nothingSaved(() => confirmAll([first, ranked[4] ?? '']), ForbiddenError);
    await confirmAll([first, second]);
    await confirm({
      candidateId: second,
      view: 'lower',
      reason: 'Little confirmed by a second source.',
      draft: sealOf(second) ?? null,
    });
    expect(await as(HASSAN, w1, (ctx) => assessment.listRanking(ctx, sae))).toEqual(ranking);
    const his = (await views()).filter((v) => v.user_id === HASSAN && [first, second].includes(v.candidate_id));
    expect(his.map((v) => [v.candidate_id, v.view, v.origin])).toEqual(
      expect.arrayContaining([
        [first, 'agree', 'ai_draft'],
        [second, 'lower', 'person'],
      ]),
    );
    const [drafted] = (await audit.listFor(w1, { type: 'candidate', id: first })).filter(
      (e) => e.action === 'calibration.view_recorded' && e.after?.['origin'] === 'ai_draft',
    );
    expect(drafted).toMatchObject({
      actor: { type: 'user', id: HASSAN },
      after: { view: 'agree', origin: 'ai_draft' },
    });
    expect(await summary(LAYLA)).toMatchObject({
      people: [
        { userId: LAYLA, agreed: 4, recorded: 6, drafted: 0 },
        { userId: HASSAN, agreed: 4, recorded: 6, drafted: 1 },
      ],
    });
    // The database refuses any other origin.
    await expect(
      withWorkspace(app, w1, (tx) =>
        tx.execute(sql`update assessment.calibration_view set origin = 'ai' where user_id = ${HASSAN}`),
      ),
    ).rejects.toThrow(expect.objectContaining({ code: '23514' }));
  });
});

describe('Scenario: Only people on the job', () => {
  // SAFETY: mutation check: removed the `onJob(ctx, found.jobId, 'calibration.record')` check from recordView -> this
  // test failed (the interviewer's view was saved)
  it('Daniel Reyes, an interviewer on Senior AI Engineer, is refused and nothing is saved', async () => {
    await nothingSaved(() => record(DANIEL_REYES, { candidateId: rana, view: 'agree' }), ForbiddenError);
    await expect(as(DANIEL_REYES, w1, (ctx) => assessment.startCalibration(ctx, sae))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(summary(DANIEL_REYES)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(drafting.draftCalibration((work) => as(DANIEL_REYES, w1, work), sae)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('a hiring owner without the job grant is refused; a candidate outside the six is refused', async () => {
    await nothingSaved(() => record(KARIM, { candidateId: rana, view: 'agree' }), ForbiddenError);
    await nothingSaved(() => record(LAYLA, { candidateId: ranked[4] ?? '', view: 'agree' }), ForbiddenError);
  });
});

describe("Scenario: Another workspace's calibration is invisible", () => {
  it("Sample Logistics LLC cannot record on Gulf Talent Partners' calibration", async () => {
    await nothingSaved(
      () => as(SAMPLE, w2, (ctx) => assessment.recordView(ctx, { calibrationId, candidateId: rana, view: 'agree' })),
      ForbiddenError,
    );
  });

  // SAFETY: mutation check: ALTER TABLE assessment.calibration_view DISABLE ROW LEVEL SECURITY before the read -> this
  // test failed. Removing FORCE alone fails the forced-RLS listing in assessment.test.ts (aivera_app owns no table).
  it('W2 reading calibrations and views with the repository filter removed gets nothing', async () => {
    for (const table of [sql`assessment.calibration`, sql`assessment.calibration_view`]) {
      expect(await withWorkspace(app, w2, (tx) => tx.execute(sql`select workspace_id from ${table}`))).toHaveLength(0);
      expect(
        (await withWorkspace(app, w1, (tx) => tx.execute(sql`select workspace_id from ${table}`))).length,
      ).toBeGreaterThan(0);
    }
  });
});

describe('Scenario: Reasons stay in the database', () => {
  it('no audit entry, nor the text of a refusal, holds a reason or a candidate name', async () => {
    const reasons = (await views()).flatMap((v) => (v.reason ? [v.reason] : []));
    expect(reasons.length).toBeGreaterThan(0);
    const trail = JSON.stringify([...(await admin.execute(sql`select * from audit.entry`))]);
    const errors = await Promise.all([
      record(LAYLA, { candidateId: rana, view: 'higher', reason: `${REASON} ${'x'.repeat(2000)}` }).catch(String),
      record(DANIEL_REYES, { candidateId: rana, view: 'higher', reason: REASON }).catch(String),
    ]);
    for (const text of [trail, ...errors])
      for (const secret of [...reasons, 'Rana Malik']) expect(text).not.toContain(secret);
  });
});

describe('A calibration of a superseded rubric version is closed', () => {
  // SAFETY: mutation check: dropped `found.rubricVersionId !== approvedVersionId` from recordView -> this test failed
  it("after rubric version 2 is approved, a view on version 1's calibration is refused and nothing is saved", async () => {
    await as(OMAR_AGENCY, w1, async (ctx) => {
      const saved = await jobs.saveRubric(ctx, sae, {
        successStatement: 'Ships reliable LLM systems.',
        competencies: [competency('LLM systems in production', 70), competency('Product judgement', 30)],
      });
      await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: product judgement weighs more.');
    });
    await nothingSaved(() => record(LAYLA, { candidateId: rana, view: 'agree' }), ForbiddenError);
    expect(await summary(LAYLA)).toMatchObject({ status: 'not_started' });
  });
});
