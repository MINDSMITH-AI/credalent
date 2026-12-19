import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { offeredJobTypes, type CatalogueEditor, type CatalogueReads, type JobsContract } from '@credalent/jobs';
import { createCatalogueEditor, createCatalogueReads, createJobs } from '@credalent/jobs/composition';
import { addLeadershipJobTypes, LEADERSHIP_JOB_TYPES } from '@credalent/seed/job-types';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-483: the leadership job types, published as the console publishes them (one live save each), on real
// PostgreSQL. The catalogue is platform data with no workspace, so no tenant policy applies to it. Synthetic operator,
// workspace and job text only.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const ALEX = '0190d4a2-0000-7000-8000-00000000a483';
const NOW = new Date('2026-12-13T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let editor: CatalogueEditor;
let reads: CatalogueReads;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let workspaceId: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: ALEX }, workspaceId, fn);
const competency = {
  name: 'Lead and grow a team',
  evidenceExpected: 'Team plans and references',
  weightPercent: 100,
  levelNeeded: 4,
  type: 'mandatory',
  origin: 'added_by_recruiter',
} as const;
const newJob = (title: string, jobType: string) =>
  as((ctx) =>
    jobs.createJobWithDraftRubric(ctx, {
      title,
      jobType,
      description: `${title}, synthetic job.`,
      synthetic: true,
      competencies: [competency],
    }),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const audit = createAudit(app, () => NOW);
  editor = createCatalogueEditor(app, audit, () => NOW);
  reads = createCatalogueReads(app);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  workspaceId = (
    await workspaces.createWorkspace({
      name: 'Leadership Studio',
      company: 'Leadership Studio',
      hiringFocus: 'product_management',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Leadership roles have job types of their own', () => {
  let before: number;
  let earlierJob: Awaited<ReturnType<typeof newJob>>;

  beforeAll(async () => {
    before = (await reads.getPublishedCatalogue()).version;
    // A job that exists before the catalogue changes.
    earlierJob = await newJob('VP of Product (earlier)', 'product_management');
    expect(await addLeadershipJobTypes(editor, reads, PIA)).toEqual([
      'engineering_management',
      'product_owner',
      'product_technology_leadership',
    ]);
  });

  it('Scenario Outline: The new job types are offered, each with its evidence and default competencies, in its place', async () => {
    const published = await reads.getPublishedCatalogue();
    const offered = offeredJobTypes(published);
    for (const { key, label, evidence, competencies, after } of LEADERSHIP_JOB_TYPES) {
      const index = offered.findIndex((t) => t.key === key);
      expect(offered[index]).toMatchObject({
        label: { en: label },
        evidence: { en: evidence },
        // AIV-P1-683: the defaults as saved, and their platform competencies' names as starters.
        defaults: competencies,
        starterCompetencies: competencies.map((d) => published.competencies.find((c) => c.key === d.competency)?.name),
      });
      expect(offered[index - 1]?.key).toBe(after);
    }
    expect(offered.find((t) => t.key === 'engineering_management')?.evidence.en).toContain('incident reviews you led');
    // AIV-P1-556: each is a role in its family, saved with it in the same version.
    expect(offered.find((t) => t.key === 'engineering_management')?.family).toBe('engineering');
    expect(offered.find((t) => t.key === 'product_owner')?.family).toBe('product');
    expect(offered.find((t) => t.key === 'product_owner')?.evidence.en).toContain('testable acceptance criteria');
    expect(offered.find((t) => t.key === 'product_technology_leadership')?.evidence.en).toContain('strategy documents');
  });

  it('Scenario: The catalogue change is versioned and audited: one version per job type, with its date and operator', async () => {
    const { rows } = await editor.listVersions(1);
    expect(rows.slice(0, 3).map((r) => [r.version, r.publishedBy, r.publishedAt, r.reason])).toEqual(
      [before + 3, before + 2, before + 1].map((version) => [version, PIA, NOW, 'Saved in master data']),
    );
    expect(rows.slice(0, 3).map((r) => r.counts)).toEqual(Array(3).fill(expect.objectContaining({ added: 1 })));
  });

  it('Scenario: Jobs that already exist keep the job type and version they were created with', async () => {
    const [kept] = (await as((ctx) => jobs.listRubricVersions(ctx, earlierJob.job.id))) ?? [];
    expect([kept?.catalogueVersion, (await as((ctx) => jobs.getJob(ctx, earlierJob.job.id)))?.jobType]).toEqual([
      before,
      'product_management',
    ]);
    // A job added now can be an engineering management job, on the version that offers it.
    const later = await newJob('Engineering Manager, Platform', 'engineering_management');
    expect(later.rubricVersion.catalogueVersion).toBe(before + 3);
  });

  // SAFETY: mutation check: addLeadershipJobTypes skipped the "already held" check -> this test failed (key_taken)
  it('running the seed again publishes nothing', async () => {
    expect(await addLeadershipJobTypes(editor, reads, PIA)).toEqual([]);
    expect((await reads.getPublishedCatalogue()).version).toBe(before + 3);
  });
});
