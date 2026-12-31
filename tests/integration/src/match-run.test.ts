import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { AiUnavailable, BudgetExceeded, SchemaMismatch } from '@credalent/ai';
import type { AssessmentContract, MatchingContract, MatchRunContract } from '@credalent/assessment';
import {
  createAssessment,
  createAssessmentHandlers,
  createMatching,
  createMatchReads,
  createMatchRuns,
} from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, limiter, type Delivery, type Handler } from '@credalent/db/consumer';
import { createRelay } from '@credalent/db/relay';
import { createDecisions } from '@credalent/decisions/composition';
import { CV_SKILL_LIMIT, type EvidenceContract } from '@credalent/evidence';
import {
  createEvidence,
  createEvidenceMappingHandlers,
  createLinkReadHandler,
  createEvidenceRecords,
  createMatchEvidence,
  EVIDENCE_QUEUE,
  readEvidenceForJobAsSystem,
} from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  createApplicationReads,
  createIntake,
  readApplicationStageAsSystem,
} from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-021 against real PostgreSQL (as aivera_app): every eligible candidate checked against a job, through the real
// relay, consumers, mapping and scoring; the model is a fake that counts its calls. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000210a1'; // recruiter and admin
const HANA = '0190d4a2-0000-7000-8000-0000000210a2'; // hiring owner of the QA job
const NOOR = '0190d4a2-0000-7000-8000-0000000210a3'; // interviewer
const NOW = new Date('2026-12-20T09:00:00.000Z');
const PORTFOLIO = 'https://noura.credalent.example/portfolio';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let candidates: CandidatesContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let matching: MatchingContract;
let runs: MatchRunContract;
let handlers: Handler<unknown>[];
let demo: string;
let other: string;
let qa: string;
let sdet: string;
let designer: string;
let backend: string;
const ids: Record<string, string> = {};
let modelCalls = 0;
let budgetLeft = Infinity;
const paid = new Set<string>();
/** First passes asked of the model ("What it rests on"). */
let firstPassCalls = 0;
/** Whether runs have used their share of today's budget. */
let modelOut = false;
let shareSpent = false;
/** A candidate whose mapping the model can never answer. */
const unreadable = new Set<string>();
/** Requests put back by a mapping that is waiting for reads. */
const later: Envelope[] = [];
/** The people mapped, by wave of the relay, so batches show. */
let waves: number[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const asAyesha = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(AYESHA, demo, fn);
const count = async (query: SQL) => Number([...(await admin.execute<{ n: string }>(query))][0]?.n);
const id = (name: string) => ids[name] as string;
const view = (jobId: string) => asAyesha((ctx) => runs.getMatch(ctx, jobId));
const start = (jobId: string) => asAyesha((ctx) => runs.startMatchRun(ctx, jobId));

const person = (displayName: string) =>
  asAyesha(async (ctx) => {
    const { personId } = await candidates.findOrCreatePerson(ctx, {
      displayName,
      identifiers: [{ type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}@example.com` }],
      synthetic: true,
    });
    ids[displayName] = personId;
    return personId;
  });

const cv = (candidateId: string, excerpt: string, limit = 'CV statement only.') =>
  asAyesha((ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: {
        kind: 'cv',
        label: 'CV',
        url: null,
        blobFileId: null,
        capturedAt: NOW,
        checkedAt: null,
        checkMethod: null,
      },
      items: [{ excerpt, excerptSpan: null, provenance: 'claim', strength: 'claim', limit }],
      synthetic: true,
    }),
  );

const apply = (name: string, jobId: string) =>
  asAyesha((ctx) =>
    intake.receiveApplication(ctx, {
      jobId,
      person: {
        displayName: name,
        identifiers: [{ type: 'email', value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
        synthetic: true,
      },
      source: 'careers_page',
    }),
  );

const jobOpen = async (...args: Parameters<typeof readJobAsSystem>) =>
  (await readJobAsSystem(...args))?.stage !== 'closed';

async function relay(): Promise<Envelope[]> {
  const sent: Envelope[] = [];
  await createRelay({
    db: relayDb,
    schemas: ['intake', 'evidence'],
    queueFor: () => EVIDENCE_QUEUE,
    send: async (_queue, envelope) => void sent.push(envelope),
    now: () => NOW,
  })();
  return sent;
}

async function consume(envelopes: Envelope[]) {
  const consumer = createConsumer({ slots: limiter(3), db: app, queue: EVIDENCE_QUEUE, handlers, now: () => NOW });
  const handled = new Set(handlers.map((h) => h.event.type));
  const failures: string[] = [];
  for (const body of envelopes.filter((e) => handled.has(e.type)))
    await consumer.handle({
      body,
      deliveryCount: 1,
      complete: async () => undefined,
      abandon: async () => void failures.push('abandon'),
      // A permanent model failure dead-letters, as in the worker.
      deadLetter: async (reason) => void (reason === 'SchemaMismatch' || failures.push(reason)),
    } satisfies Delivery);
  expect(failures).toEqual([]);
}

const mappingFirst = (e: Envelope) => Number(e.type === 'EvidenceMappingRequested.v1');

/** Works the outboxes until they are empty; returns everything sent. */
async function drain(): Promise<Envelope[]> {
  const all: Envelope[] = [];
  waves = [];
  // Mapping first, so a request that depends on a read finds it still pending, as it may in the worker.
  for (;;) {
    // Everything sent before anything is handled, so a wave is a whole batch.
    const fresh: Envelope[] = [];
    for (let more = await relay(); more.length; more = await relay()) fresh.push(...more);
    const asked = fresh.filter(
      (e) => e.type === 'EvidenceMappingRequested.v1' && (e.payload as { match?: true }).match,
    ).length;
    if (asked) waves.push(asked);
    const sent = [...later.splice(0), ...fresh].toSorted((x, y) => mappingFirst(y) - mappingFirst(x));
    if (!sent.length) return all;
    all.push(...sent);
    await consume(sent);
  }
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW, undefined, undefined, {
    eligiblePeople: async (ctx, jobId) => (await matching.listEligible(ctx, jobId)).eligible,
  });
  evidence = createEvidence(workspaces, audit, () => NOW);
  assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    undefined,
    createApplicationReads().candidatesForJobs,
  );
  const decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  matching = createMatching(workspaces, { jobs, evidence, candidates, intake, decisions });
  const matchEvidence = createMatchEvidence(() => NOW);
  const rubrics = createApprovedRubricReads();
  runs = createMatchRuns(
    workspaces,
    audit,
    {
      matching,
      jobs,
      evidence: matchEvidence,
      approvedRubric: rubrics.approvedRubric,
      jobOpen,
      candidatesForJobs: createApplicationReads().candidatesForJobs,
    },
    () => NOW,
  );
  handlers = [
    createLinkReadHandler({
      fetchPage: async () => ({
        ok: true,
        html: '<html><head><title>Portfolio</title></head><body><p>Built a release checklist the team still uses.</p></body></html>',
      }),
      now: () => NOW,
    }) as Handler<unknown>,
    ...createEvidenceMappingHandlers({
      jobOpen,
      applicationOf: readApplicationStageAsSystem,
      ai: {
        generateStructured: (async (request: {
          sources: { id: string; text: string }[];
          competencies?: unknown;
          identifiers?: { names: string[] };
        }) => {
          if (modelOut) throw new AiUnavailable('evidence.mapToCompetency', 'http 503', true);
          if (request.identifiers?.names.some((n) => unreadable.has(n)))
            throw new SchemaMismatch('synthetic', ['no answer']);
          // The budget is counted in people checked: a person's sources are one call each (AIV-P1-549).
          const name = request.identifiers?.names.join() ?? '';
          if (!paid.has(name)) {
            if (budgetLeft <= 0) throw new BudgetExceeded('evidence.mapToCompetency', demo);
            budgetLeft -= 1;
            paid.add(name);
          }
          modelCalls += 1;
          const [source] = request.sources;
          const [competency] =
            (await withWorkspace(app, demo, (tx) => rubrics.approvedRubric(tx, demo, qa)))?.competencies ?? [];
          // One claim: it may widen the range and counts zero (AGENTS.md 1.6).
          return {
            links: source
              ? [
                  {
                    competencyId: competency?.id ?? '',
                    strength: 'claim',
                    label: 'claim',
                    level: 3,
                    limit: 'CV statement only.',
                    citations: [{ sourceId: source.id, quote: source.text.slice(0, 20), start: 0, end: 20 }],
                  },
                ]
              : [],
            changes: [],
          };
        }) as never,
      } as never,
      ...rubrics,
      applications: createApplicationReads(),
      readPerson: readPersonAsSystem,
      scheduler: {
        schedule: async (_queue, envelope) => {
          later.push(envelope);
          return '1';
        },
        cancel: async () => undefined,
      },
      matchBudgetSpent: async () => shareSpent,
      matchWaiting: createMatchReads(() => NOW).waitingForModel,
      now: () => NOW,
    }),
    ...createAssessmentHandlers({
      jobOpen,
      audit,
      approvedRubric: rubrics.approvedRubric,
      evidenceForJob: readEvidenceForJobAsSystem,
      applications: createApplicationReads(),
      match: { evidence: matchEvidence, candidatesForJobs: createApplicationReads().candidatesForJobs },
      identifiersOf: async () => undefined as never,
      ai: {
        generateStructured: (async (request: { sources: { id: string; text: string }[] }) => {
          firstPassCalls += 1;
          const [source] = request.sources;
          return {
            restsOn: {
              text: 'Rests on the work shown.',
              claim: false,
              citations: [{ sourceId: source?.id, quote: source?.text.slice(0, 20), start: 0, end: 20 }],
            },
          };
        }) as never,
      },
      now: () => NOW,
    }),
  ];

  const make = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'QA',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  demo = await make('Demo hiring team');
  other = await make('Gulf Talent Partners');
  await withWorkspace(app, demo, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${demo}, ${HANA}, 'hiring_owner', 'active'), (${demo}, ${NOOR}, 'interviewer', 'active')`),
  );
  const job = async (title: string) =>
    (
      await asAyesha((ctx) =>
        jobs.createJob(ctx, {
          title,
          jobType: 'qa_test_automation',
          description: 'Synthetic demo job.',
          synthetic: true,
        }),
      )
    ).id;
  qa = await job('QA Automation Engineer');
  sdet = await job('Software Engineer in Test');
  designer = await job('Senior Product Designer');
  backend = await job('Staff Backend Engineer');
  const competencies = [
    'Test automation',
    'Communication',
    'API testing',
    'Test strategy',
    'CI pipelines',
    'Debugging',
  ].map((name, i) => ({
    name,
    evidenceExpected: 'Work they can show',
    weightPercent: i === 0 ? 50 : 10,
    levelNeeded: 3 as const,
    type: 'mandatory' as const,
    origin: 'from_description' as const,
  }));
  await asAyesha(async (ctx) => {
    await workspaces.grantJobAccess(ctx, { userId: HANA, jobId: qa });
    await workspaces.grantJobAccess(ctx, { userId: NOOR, jobId: qa });
    for (const jobId of [qa, sdet]) {
      const version = await jobs.saveRubric(ctx, jobId, { successStatement: 'Ships.', competencies });
      await jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { revision: version.revision });
    }
    await jobs.saveRubric(ctx, designer, { successStatement: 'Ships.', competencies });
  });

  // 143 eligible: three named, 140 more.
  for (const name of ['Hala Saleh', 'Noura Al Ketbi', 'Lukas Schmidt']) await person(name);
  await cv(id('Hala Saleh'), 'Wrote Playwright tests for a payments app.');
  for (let i = 0; i < 140; i += 1)
    await cv(await person(`Sample Person ${i}`), `Wrote test automation for product ${i}.`);
  // 7 left out: 2 on both jobs, 1 hired, 4 with skills unrelated to them.
  for (const name of ['Imran Qureshi', 'Priya Nair']) {
    await apply(name, qa);
    await apply(name, sdet);
  }
  const hired = await person('Youssef Aziz');
  for (let i = 0; i < 4; i += 1) await cv(await person(`Figma Person ${i}`), 'Figma', CV_SKILL_LIMIT);
  await admin.$client.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`insert into decisions.hire (workspace_id, pack_id, candidate_id, job_id, recorded_by, recorded_at, note)
      values (${demo}, gen_random_uuid(), ${hired}, gen_random_uuid(), ${AYESHA}, ${NOW.toISOString()}, 'Synthetic.')`;
  });
  // Noura was held on another job (AIV-P2-160): a link is kept, not read.
  const { applicationId } = await apply('Noura Al Ketbi', backend);
  await admin.execute(sql`update intake.application set held = true where id = ${applicationId}`);
  await admin.execute(sql`insert into evidence.kept_read (workspace_id, candidate_id, kind, address, input, kept_at)
    values (${demo}, ${id('Noura Al Ketbi')}, 'link', ${PORTFOLIO},
      ${JSON.stringify({ candidateId: id('Noura Al Ketbi'), url: PORTFOLIO, label: 'Portfolio', synthetic: true })}::jsonb,
      ${NOW.toISOString()})`);
  // Whatever arranging this queued is not part of a run.
  await drain();
}, 600_000);

afterAll(async () => {
  await Promise.all([app?.$client.end(), relayDb?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Scenario: A guide that is not approved, refused roles and other workspaces', () => {
  it('refuses a draft guide and queues nothing', async () => {
    await expect(start(designer)).rejects.toMatchObject({ code: 'no_approved_guide' });
    expect(await count(sql`select count(*) as n from assessment.match_run`)).toBe(0);
  });

  it.each([
    ['Hana Owner, hiring owner', HANA],
    ['Noor Panel, interviewer', NOOR],
  ])('refuses %s starting and reading', async (_who, userId) => {
    await expect(as(userId, demo, (ctx) => runs.startMatchRun(ctx, qa))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(as(userId, demo, (ctx) => runs.getMatch(ctx, qa))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// SAFETY: mutation check: mapped without waiting for the pending reads -> this failed
describe('Scenario: Every eligible person is checked in batches', { timeout: 300_000 }, () => {
  it('checks 143 in batches of 50, 50 and 43, one at a time, and reads a held person’s kept link', async () => {
    const { runId, started } = await start(qa);
    expect(started).toBe(true);
    // A second start returns the running one.
    expect(await start(qa)).toEqual({ runId, started: false });
    // Lukas has nothing that can be read.
    const sent = await drain();
    expect(waves).toEqual([50, 50, 43]);
    const done = await view(qa);
    expect(done).toMatchObject({
      run: { id: runId, active: false, stopped: null },
      eligible: 143,
      checked: 142,
      notChecked: { waiting: 0, budget_used_up: 0, could_not_read: 1 },
    });
    expect(modelCalls).toBe(142);
    // Scenario: One person fails. Scenario: No parsed skills.
    expect(done.people.find((p) => p.candidateId === id('Lukas Schmidt'))).toMatchObject({ state: 'could_not_read' });
    expect(done.people.find((p) => p.candidateId === id('Noura Al Ketbi'))).toMatchObject({ state: 'checked' });
    expect(done.results).toHaveLength(142);
    expect(done.results.some((r) => r.candidateId === id('Lukas Schmidt'))).toBe(false);
    // Scenario: Left out before any AI call.
    expect(Object.values(done.leftOut).map((people) => people.length)).toEqual([2, 1, 0, 0, 4]);
    // Her only evidence is the kept link: the check waited for the read, so she is scored on it, not "could not be read".
    // Her request came twice: once before the read landed, once after.
    expect(sent.filter((e) => e.type === 'EvidenceMappingRequested.v1')).toHaveLength(144);
    expect(done.results.find((r) => r.candidateId === id('Noura Al Ketbi'))?.upperBound).toBeGreaterThan(0);
    // Her kept link is read now, and her application elsewhere stays held.
    expect(sent.filter((e) => e.type === 'LinkReadRequested.v1')).toHaveLength(1);
    expect(await count(sql`select count(*) as n from evidence.kept_read`)).toBe(0);
    expect(await count(sql`select count(*) as n from intake.application where held and job_id = ${backend}`)).toBe(1);
    // Read for the job being matched, though she never applied to it.
    expect(
      await withWorkspace(app, demo, (tx) =>
        createMatchReads(() => NOW).jobsBeingMatched(tx, demo, id('Noura Al Ketbi')),
      ),
    ).toEqual([qa]);
    expect(await count(sql`select count(*) as n from audit.entry where action = 'match.started'`)).toBe(1);
  });

  // SAFETY: mutation check: counted a claim in the backed score (domain/assess.ts) -> the run failed (result_cited_check)
  it('scores each as assessCandidate scores an applicant with the same evidence; claims count zero', async () => {
    const candidateId = id('Hala Saleh');
    const stored = await asAyesha(async (ctx) => {
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, demo, qa);
      const before = await assessment.getLatestAssessment(ctx, candidateId, qa);
      const again = await assessment.assessCandidate(ctx, {
        candidateId,
        jobId: qa,
        rubric: { versionId: rubric?.id ?? '', competencies: rubric?.competencies ?? [] },
        evidence: await readEvidenceForJobAsSystem(ctx.tx, demo, candidateId, qa),
      });
      expect(again.id).toBe(before?.id);
      return again;
    });
    expect(stored.backedScore).toBe(0);
    expect(stored.upperBound).toBeGreaterThan(0);
  });

  // SAFETY: mutation check: dropped the applicant filter on listRanking -> this failed
  it('names an application on a mapped event only for someone who applied to that job (AIV-P5-045)', async () => {
    const mapped = sql`from evidence.outbox o where o.type = 'EvidenceMapped.v1'`;
    expect(await count(sql`select count(*) as n ${mapped}`)).toBeGreaterThan(0);
    expect(
      await count(sql`select count(*) as n ${mapped} and o.payload ? 'applicationId' and not exists (
        select 1 from intake.application a where a.id::text = o.payload->>'applicationId'
          and a.person_id::text = o.payload->>'candidateId' and a.job_id::text = o.payload->>'jobId')`),
    ).toBe(0);
    expect(
      await count(sql`select count(*) as n ${mapped} and not (o.payload ? 'applicationId') and exists (
        select 1 from intake.application a where a.person_id::text = o.payload->>'candidateId'
          and a.job_id::text = o.payload->>'jobId')`),
    ).toBe(0);
  });

  it('Scenario: Matching joins and contacts nobody', async () => {
    expect.soft(await count(sql`select count(*) as n from intake.application`)).toBe(5);
    expect.soft(await count(sql`select count(*) as n from notifications.outbox`)).toBe(0);
    expect.soft(await count(sql`select count(*) as n from assessment.first_pass`)).toBe(0);
    await asAyesha(async (ctx) => {
      expect.soft(await assessment.countAssessed(ctx, [qa])).toEqual({ [qa]: 0 });
      expect.soft(await assessment.listRanking(ctx, qa)).toMatchObject({ rows: [] });
      // My desk reads this one.
      expect((await assessment.listRankings(ctx, [qa]))[qa]).toMatchObject({ rows: [] });
    });
  });

  it('Scenario: Nothing is paid for twice, and only new evidence makes a person due', async () => {
    const calls = modelCalls;
    await start(qa);
    await drain();
    expect(modelCalls).toBe(calls);
    // Only Lukas, who could not be read, is tried again; no model is asked about him.
    expect(waves).toEqual([1]);
    await cv(id('Hala Saleh'), 'Built a contract test suite for an orders API.');
    await drain();
    // New evidence alone maps nothing for a job they are not on.
    expect(modelCalls).toBe(calls);
    await start(qa);
    await drain();
    expect(waves).toEqual([2]);
    expect(modelCalls).toBe(calls + 1);
    expect(await view(qa)).toMatchObject({ checked: 142 });
  });

  it('a new CV the model has not parsed yet makes a checked person due (AIV-P2-251)', async () => {
    const before = (await view(qa)).checked;
    const hala = id('Hala Saleh');
    const sourceId = randomUUID();
    await admin.execute(sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, captured_at, created_at, synthetic)
      values (${sourceId}, ${demo}, ${hala}, 'cv', 'CV', now(), now(), true)`);
    await admin.execute(sql`insert into evidence.cv_parse (workspace_id, source_id, candidate_id, status)
      values (${demo}, ${sourceId}, ${hala}, 'read')`);
    const due = await view(qa);
    await admin.execute(sql`delete from evidence.cv_parse where source_id = ${sourceId}`);
    await admin.execute(sql`delete from evidence.source where id = ${sourceId}`);
    expect(due).toMatchObject({ checked: before - 1, notChecked: { waiting: 1 } });
    expect(await view(qa)).toMatchObject({ checked: before });
  });

  // SAFETY: mutation check: removed the matchBudgetSpent stop in the mapping handler -> this failed
  it('stops before the model once runs have had their share of the day', async () => {
    const calls = modelCalls;
    shareSpent = true;
    await cv(id('Hala Saleh'), 'Kept a flaky test list at zero for a quarter.');
    await drain();
    await start(qa);
    await drain();
    shareSpent = false;
    expect(modelCalls).toBe(calls);
    expect(await view(qa)).toMatchObject({ run: { stopped: 'budget' }, notChecked: { budget_used_up: 1 } });
  });
});

describe('Scenario: The budget runs out', { timeout: 300_000 }, () => {
  it('stops after 60, keeps them, and a new start checks only the rest', async () => {
    budgetLeft = 60;
    paid.clear();
    const calls = modelCalls;
    await start(sdet);
    await drain();
    expect(await view(sdet)).toMatchObject({
      run: { active: false, stopped: 'budget' },
      eligible: 143,
      checked: 60,
      notChecked: { waiting: 0, budget_used_up: 82, could_not_read: 1 },
    });
    expect(waves).toEqual([50, 50]);
    expect(await count(sql`select count(*) as n from assessment.result where job_id = ${sdet}`)).toBe(60);
    // Nothing is recorded against someone who never applied.
    expect(await count(sql`select count(*) as n from evidence.mapping_failure where job_id = ${sdet}`)).toBe(0);
    budgetLeft = Infinity;
    unreadable.add('Sample Person 139');
    const restart = await start(sdet);
    expect(restart.started).toBe(true);
    const sent = await drain();
    // The 83 left: Lukas among them.
    expect(waves).toEqual([50, 33]);
    // A redelivery does nothing twice.
    const before = modelCalls;
    await consume(sent);
    expect(modelCalls).toBe(before);
    const done = await view(sdet);
    expect(done.checked + done.notChecked.could_not_read).toBe(143);
    // One call for each source: Hala has 3 by now (her CV and the two added above), everyone else 1.
    expect(modelCalls - calls).toBe(done.checked + 2);
    expect(done.run).toMatchObject({ active: false, stopped: null });
  });
});

// SAFETY: mutation check: ran the model for an unchanged matched result (assessment's worker.ts) -> this failed
describe('Scenario: Adding someone with a match result (AIV-P2-156)', { timeout: 300_000 }, () => {
  it('makes no model call and keeps the backed score the match showed', async () => {
    budgetLeft = Infinity;
    const candidateId = await person('Maya Haddad');
    await asAyesha((ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId,
        source: {
          kind: 'document',
          label: 'Test plan',
          url: null,
          blobFileId: null,
          capturedAt: NOW,
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: 'Wrote the release test plan the team follows.',
            excerptSpan: null,
            provenance: 'submitted',
            strength: 'medium',
            limit: 'Their own work, with no second source.',
          },
        ],
        synthetic: true,
      }),
    );
    await drain();
    await start(qa);
    await drain();
    const matched = (await view(qa)).results.find((r) => r.candidateId === candidateId);
    expect(matched).toBeDefined();
    const calls = modelCalls;
    const passes = firstPassCalls;

    const batchId = '0190d4a2-0000-7000-8000-0000000210b1';
    const added = await asAyesha((ctx) =>
      intake.addExistingToJob(ctx, {
        jobId: qa,
        personIds: [candidateId],
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        batchId,
      }),
    );
    expect(added.added).toEqual([candidateId]);
    await drain();

    expect({ mapping: modelCalls - calls, firstPass: firstPassCalls - passes }).toEqual({ mapping: 0, firstPass: 0 });
    const ranking = await asAyesha((ctx) => assessment.listRanking(ctx, qa));
    expect(ranking.status === 'ranked' && ranking.rows.find((r) => r.candidateId === candidateId)).toMatchObject({
      backedScore: matched?.backedScore,
    });
  });
});

// SAFETY: mutation check: `noMapping` left out for a closed job (evidence.mapping) -> this failed (the run stayed active)
// SAFETY: mutation check: the closed check moved after the signature is read -> this failed ("could not read")
describe('Scenario: The job closes while a run waits (AIV-P1-747)', { timeout: 300_000 }, () => {
  it('maps nobody, ends the run, and leaves the person to check once the job is reopened', async () => {
    budgetLeft = Infinity;
    await cv(await person('Zara Malik'), 'Wrote API tests for a booking service.');
    await drain();
    const before = (await view(qa)).notChecked;
    expect((await start(qa)).started).toBe(true);
    await asAyesha((ctx) => jobs.closeJob(ctx, qa, 'Position filled.'));
    const calls = modelCalls;
    await drain();
    expect(modelCalls).toBe(calls);
    await asAyesha((ctx) => jobs.reopenJob(ctx, qa, 'One more place.'));
    const after = await view(qa);
    expect(after.run).toMatchObject({ active: false, stopped: 'changed' });
    expect(after.notChecked).toEqual(before);
  });
});

describe('Scenario: A model outage during a run (AIV-P1-424)', { timeout: 300_000 }, () => {
  // SAFETY: mutation check: removed the matchWaiting call from the mapping handler -> this test failed
  it('keeps the waiting run current, so it is not read as stalled or replaced', async () => {
    budgetLeft = Infinity;
    await cv(await person('Lina Haddad'), 'Wrote load tests for a payments service.');
    await drain();
    expect((await start(qa)).started).toBe(true);
    const sent = await relay();
    await admin.execute(
      sql`update assessment.match_run set updated_at = ${new Date(NOW.getTime() - 70 * 60_000).toISOString()} where finished_at is null`,
    );
    modelOut = true;
    const consumer = createConsumer({ slots: limiter(3), db: app, queue: EVIDENCE_QUEUE, handlers, now: () => NOW });
    for (const body of sent)
      await consumer.handle({
        body,
        deliveryCount: 1,
        complete: async () => undefined,
        abandon: async () => undefined,
        deadLetter: async () => undefined,
      } satisfies Delivery);
    modelOut = false;
    const [run] = await admin.execute(sql`select updated_at from assessment.match_run where finished_at is null`);
    expect(new Date(run?.updated_at as string)).toEqual(NOW);
    await consume(sent);
    await drain();
  });

  // SAFETY: mutation check: removed the finishedAt filter from touchRun -> this test failed
  it('leaves a finished run on its own day', async () => {
    // A check left queued by a run that stopped, whose mapping is now waiting out an outage.
    const [check] = await admin.execute(sql`
      update assessment.match_check set state = 'queued' where (workspace_id, job_id, candidate_id) in (
        select c.workspace_id, c.job_id, c.candidate_id from assessment.match_check c
          join assessment.match_run r on r.id = c.run_id where r.finished_at is not null limit 1)
      returning workspace_id, job_id, candidate_id, run_id`);
    const read = () => admin.execute(sql`select updated_at from assessment.match_run where id = ${check?.run_id}`);
    const [run] = await read();
    await withWorkspace(app, check?.workspace_id as string, (tx) =>
      createMatchReads(() => new Date(NOW.getTime() + 86_400_000)).waitingForModel(
        tx,
        check?.workspace_id as string,
        check?.job_id as string,
        check?.candidate_id as string,
      ),
    );
    const [after] = await read();
    expect(after?.updated_at).toEqual(run?.updated_at);
  });
});

describe('Scenario: other workspaces', () => {
  // SAFETY: mutation check: disabled row level security on assessment.match_run -> this failed
  it('reads no run of another workspace with the repository filter removed', async () => {
    for (const table of ['match_run', 'match_check'])
      expect(
        await withWorkspace(app, other, (tx) =>
          tx.execute(sql`select count(*) as n from assessment.${sql.identifier(table)}`),
        ),
      ).toMatchObject([{ n: '0' }]);
  });
});
