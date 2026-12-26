import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { AiUnavailable, type AiClient } from '@credalent/ai';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates } from '@credalent/candidates/composition';
import { createDb, type Db } from '@credalent/db';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence, readJobEvidenceAsSystem } from '@credalent/evidence/composition';
import { createApplicationReads } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { seedDemo } from '@credalent/seed';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLAN_MARKER, putOnPlus } from './plusFixture.ts';

// AIV-P4-002 against real PostgreSQL as aivera_app: the seeded Senior AI Engineer job is assessed twice, first with
// everyone on Free, then with three candidates on Plus, and a recruiter reads the same thing both times. The seed ranks
// 10 candidates with Sara at 75 up to 100 (docs/00-product/personas.md), not the ticket's older 64 and 68 up to 84.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const NOW = new Date('2026-11-18T05:00:00.000Z');
const ON_PLUS = ['Sara Al Qahtani', 'Huda Al Mansoori', 'Maria Santos'];
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaceId: string;
let free: Awaited<ReturnType<typeof recruiterReads>>;
let withPlus: Awaited<ReturnType<typeof recruiterReads>>;
let plans: (string | undefined)[];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

// The modules are built here, not by the web app: that its wiring passes no plan in is `candidate-plan-candidate-only`'s
// to prove (boundaries.test.ts).
/** Everything the ranking, a profile, the comparison and a decision pack are made of, as the recruiter reads it. */
async function recruiterReads() {
  const audit = createAudit(app);
  const workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit);
  const evidence = createEvidence(workspaces, audit);
  const candidates = createCandidates(workspaces);
  // No model answers, so the explanation is the template; what it would have been asked is kept to compare.
  const asked: string[] = [];
  const ai: Pick<AiClient, 'generateStructured'> = {
    generateStructured: async ({ task, system, prompt, sources, identifiers }) => {
      asked.push(JSON.stringify({ task, system, prompt, sources, identifiers }));
      throw new AiUnavailable(task, 'no model in this test');
    },
  };
  const explain = {
    ai,
    approvedRubric: createApprovedRubricReads().approvedRubric,
    evidence: (ctx: WorkspaceContext, candidateId: string, jobId: string) =>
      evidence.listEvidenceForCandidate(ctx, candidateId, jobId),
    identifiersOf: async (ctx: WorkspaceContext, candidateId: string) => {
      const person = await candidates.getPerson(ctx, candidateId);
      return person ? { names: [person.displayName], emails: person.emails, phones: person.phones } : undefined;
    },
  };
  const assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    undefined,
    createApplicationReads().candidatesForJobs,
    explain,
    undefined,
    undefined,
    explain,
    undefined,
    readJobEvidenceAsSystem,
  );
  const decisions = createDecisions(workspaces, jobs, assessment, audit);
  const [user] = await admin.execute<{ id: string }>(sql`select id from identity.user where email = 'ap@example.com'`);
  const inWorkspace = <T>(work: (ctx: WorkspaceContext) => Promise<T>) =>
    workspaces.withWorkspace({ userId: user?.id ?? '' }, workspaceId, work);

  const { jobId, people, ranking, ...lists } = await inWorkspace(async (ctx) => {
    const job = (await jobs.listJobs(ctx)).find((j) => j.title === 'Senior AI Engineer');
    if (!job) throw new Error('the seed created Senior AI Engineer');
    const ranked = await assessment.listRanking(ctx, job.id);
    if (ranked.status !== 'ranked') throw new Error('the seed ranked Senior AI Engineer');
    return {
      jobId: job.id,
      people: await candidates.listPeople(ctx),
      ranking: ranked.rows,
      skills: await assessment.listSkillScores(ctx, job.id),
      matrix: await assessment.evidenceByCompetency(ctx, job.id),
      packs: await Promise.all((await decisions.listPacks(ctx, job.id)).map((p) => decisions.getPack(ctx, p.id))),
    };
  });
  const profiles = [];
  for (const { candidateId } of ranking)
    profiles.push({
      ...(await inWorkspace(async (ctx) => ({
        assessment: await assessment.getLatestAssessment(ctx, candidateId, jobId),
        evidence: await evidence.listEvidenceForCandidate(ctx, candidateId, jobId),
      }))),
      explanation: await assessment.explainRanking(inWorkspace, candidateId, jobId),
    });
  const compared = ranking.slice(0, 3).map((r) => r.candidateId);
  const tradeoffs = await inWorkspace((ctx) => assessment.compareTradeoffs(ctx, jobId, compared));

  // Each run stores new results and packs: a candidate's id reads as their name, any other by order of appearance.
  const names = new Map(people.map((p) => [p.id, p.displayName]));
  const nameOf = (id: string) => {
    if (!names.has(id)) names.set(id, `id ${names.size}`);
    return names.get(id) ?? '';
  };
  return {
    jobId,
    idOf: new Map(people.map((p) => [p.displayName, p.id])),
    asked,
    resultIds: profiles.map((p) => p.assessment?.id),
    rows: ranking.map((r) => [r.rank, nameOf(r.candidateId), r.backedScore, r.upperBound]),
    text: JSON.stringify({ people, ranking, ...lists, profiles, tradeoffs }, null, 1).replace(UUID, nameOf),
  };
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  workspaceId = await seedDemo(app, { appEnv: 'local', now: NOW });
  free = await recruiterReads();

  plans = [];
  for (const name of ON_PLUS)
    plans.push(await putOnPlus(app, NOW, { workspaceId, candidateId: free.idOf.get(name) ?? '', jobId: free.jobId }));
  // Every score and pack is dropped, so the seed assesses all of them again with the three on Plus.
  const audit = createAudit(app);
  const workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit);
  const assessment = createAssessment(workspaces, audit, jobs);
  const [user] = await admin.execute<{ id: string }>(sql`select id from identity.user where email = 'ap@example.com'`);
  await workspaces.withWorkspace({ userId: user?.id ?? '' }, workspaceId, async (ctx) => {
    await createDecisions(workspaces, jobs, assessment, audit).purgeSyntheticPacks(ctx);
    await assessment.purgeSyntheticAssessments(ctx);
  });
  await seedDemo(app, { appEnv: 'local', now: NOW });
  withPlus = await recruiterReads();
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Paying never changes how recruiters rank you (AIV-P4-002)', () => {
  // SAFETY: mutation check: recordAssessment adding 5 to the backed score of the three on Plus -> this test failed
  it('Scenario: The ranking is identical with and without Plus', () => {
    // The second run is a real one: three candidates have Plus, and no result of the first run is left.
    expect(plans).toEqual(['plus', 'plus', 'plus']);
    expect(free.resultIds).toHaveLength(10);
    expect(withPlus.resultIds.filter((id) => free.resultIds.includes(id))).toEqual([]);

    expect(free.rows[0]).toEqual([1, 'Sara Al Qahtani', 75, 100]);
    expect(free.rows.map(([, name]) => name)).toEqual(expect.arrayContaining(ON_PLUS));
    expect(withPlus.rows).toEqual(free.rows);
    // Byte for byte: scores, claim ranges, ranks, explanations, evidence, the comparison and the pack.
    expect(withPlus.text).toBe(free.text);
    // And the model is asked the same thing, so an AI-written explanation has nothing to differ on.
    expect(free.asked.length).toBeGreaterThan(0);
    expect(withPlus.asked).toEqual(free.asked);
  });

  // The pages themselves cannot add it: boundaries.test.ts, `candidate-plan-candidate-only` and the recruiter copy check.
  // SAFETY: mutation check: rank() putting `plan: 'plus'` on every row -> this test failed
  it('Scenario: Recruiter screens never show the plan', () => {
    expect(withPlus.text).toContain('Round 2 shortlist: Senior AI Engineer');
    expect(withPlus.text).not.toMatch(PLAN_MARKER);
  });
});
