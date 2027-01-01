import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createApplicationReads, createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { Action, WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P2-119 "A request is a preview" on PostgreSQL: the web app's own preview over the real modules, as
// aivera_app. Only the request context is stood in for. Synthetic cast only (personas.md).

const wired = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('@/server/workspace', () => ({
  workspaceAction:
    (action: Action, handler: (ctx: WorkspaceContext, input: unknown) => Promise<unknown>) => (input: unknown) =>
      (wired['run'] as (a: Action, h: typeof handler, i: unknown) => Promise<unknown>)(action, handler, input),
}));
vi.mock('@/server/assessment', () => ({ getAssessment: () => wired['assessment'] }));
vi.mock('@/server/decisions', () => ({ getDecisions: () => wired['decisions'] }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => wired['evidence'] }));
vi.mock('@/server/intake', () => ({ getIntake: () => wired['intake'] }));
vi.mock('@/server/jobs', () => ({ getApprovedRubricReads: () => wired['rubrics'] }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
// The app's own preview, imported by path as web-pools.test.ts does: this package does not typecheck apps/web.
type Preview = {
  status: string;
  people?: { candidateId: string; name: string; competencies: { id: string }[] }[];
};
const loadGapPreview = async (input: { jobId: string }): Promise<Preview> => {
  const path = join(import.meta.dirname, '../../../apps/web/src/features/job-evidence/services/gapRequests.ts');
  const web = (await import(/* @vite-ignore */ path)) as { loadGapPreview(i: { jobId: string }): Promise<Preview> };
  return web.loadGapPreview(input);
};
const AYESHA = '0190d4a2-0000-7000-8000-00000000f3e1'; // Ayesha Perera, the workspace's creator: an admin
const NOW = new Date('2026-12-21T09:00:00.000Z');

let pg: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let w1: string;
let job: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: AYESHA }, w1, fn);
const stored = () =>
  withWorkspace(app, w1, async (tx) => {
    const [row] = await tx.execute<{ requests: number; items: number; audit: number }>(sql`select
      (select count(*)::int from evidence.request) as requests,
      (select count(*)::int from evidence.request_item) as items,
      (select count(*)::int from audit.entry) as audit`);
    return row;
  });

beforeAll(async () => {
  pg = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(pg.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  const applied = createCandidateJobResolver(jobs);
  const rubrics = createApprovedRubricReads();
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit, () => NOW);
  evidence = createEvidence(workspaces, audit, () => NOW, applied, undefined, undefined, rubrics.approvedRubric);
  assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    applied,
    createApplicationReads().candidatesForJobs,
  );
  Object.assign(wired, {
    assessment,
    decisions: createDecisions(workspaces, jobs, assessment, audit, () => NOW),
    evidence,
    intake,
    rubrics,
    run: (action: Action, handler: (ctx: WorkspaceContext, input: unknown) => Promise<unknown>, input: unknown) =>
      as(async (ctx) => {
        await workspaces.authorize(ctx, action);
        return handler(ctx, input);
      }),
  });
  w1 = (
    await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: AYESHA,
    })
  ).id;
  await as(async (ctx) => {
    job = (
      await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        hiringOwnerUserId: null,
        description: 'Senior AI Engineer, synthetic demo job.',
        synthetic: true,
      })
    ).id;
    const saved = await jobs.saveRubric(ctx, job, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'Retrieval and evaluation',
          evidenceExpected: 'An eval set.',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    const rubric = await rubrics.approvedRubric(ctx.tx, w1, job);
    if (!rubric) throw new Error('not approved');
    const { personId } = await intake.receiveApplication(ctx, {
      jobId: job,
      person: {
        displayName: 'Maria Santos',
        identifiers: [{ type: 'email', value: 'maria.santos@example.com' }],
        synthetic: true,
      },
      source: 'linkedin',
    });
    await assessment.assessCandidate(ctx, {
      candidateId: personId,
      jobId: job,
      rubric: { versionId: rubric.id, competencies: rubric.competencies },
      evidence: [],
    });
  });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await pg?.stop();
});

describe('Feature: Draft evidence requests for every unmet mandatory competency on a job', () => {
  // SAFETY: mutation check: called createDraftRequests from the preview (gapRequests.ts) -> this test failed (a draft,
  // its item and an audit row were written)
  it('Scenario: A request is a preview: opening it writes no draft, request item or audit row', async () => {
    const before = await stored();
    const preview = await loadGapPreview({ jobId: job });
    expect(preview).toMatchObject({ status: 'ready', people: [{ name: 'Maria Santos' }] });
    expect(await stored()).toEqual(before);
    // And drafting does write, so the counts above can move.
    const [person] = preview.people ?? [];
    const picks = [
      {
        candidateId: person?.candidateId ?? '',
        competencyIds: person?.competencies.map((c) => c.id) ?? [],
        skillIds: [],
      },
    ];
    await as((ctx) => evidence.createDraftRequests(ctx, job, picks));
    expect(await stored()).toMatchObject({ requests: (before?.requests ?? 0) + 1 });
  });
});
