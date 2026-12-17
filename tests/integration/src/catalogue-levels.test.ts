import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { CatalogueEditor, Competency, JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createCatalogueEditor, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-557: five proficiency levels on every competency (migrations 0037 and 0038), read through the catalogue editor
// and the jobs contract on real PostgreSQL as aivera_app. A published version never changes (ADR-013 point 4).
// Synthetic cast only.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000c557'; // admin
const PIA = '0190d4a2-0000-7000-8000-00000000a001'; // platform operator
const NOW = new Date('2026-12-16T09:00:00.000Z');
const PACK = 'payments_fintech';
const IDEMPOTENT = 'Idempotent payment APIs and retries';
const QA_STARTERS = [
  'Test automation design',
  'Defect finding and reporting',
  'CI and release quality',
  'Test strategy and risk',
];

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let editor: CatalogueEditor;
let workspace: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: ALEX }, workspace, fn);
const published = async () => (await editor.getEditor()).published;
const idempotent = async () =>
  (await published()).packs.find((p) => p.key === PACK)?.competencies.find((c) => c.name === IDEMPOTENT);
/** Every stored row of a version's competencies, hints and job types, for "reads unchanged". */
const readVersion = async (version: number) => [
  ...(await admin.execute(
    sql`select * from jobs.catalogue_pack_competency where version = ${version} order by pack_key, position`,
  )),
  ...(await admin.execute(
    sql`select * from jobs.catalogue_regional_hint where version = ${version} order by pack_key, region, position`,
  )),
  ...(await admin.execute(sql`select * from jobs.catalogue_job_type where version = ${version} order by position`)),
];
const rubricCompetency = (version: number): Competency => ({
  name: IDEMPOTENT,
  evidenceExpected: 'Code with idempotency keys and retry tests',
  weightPercent: 100,
  levelNeeded: 3,
  type: 'desirable',
  origin: 'domain_pack',
  packKey: PACK,
  packVersion: version,
});

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  editor = createCatalogueEditor(app, audit, () => NOW);
  workspace = (
    await workspaces.createWorkspace({
      name: 'Levels Co',
      company: 'Levels Co',
      hiringFocus: 'software_engineering',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Proficiency framework and competency anchors', () => {
  it('Scenario: Five levels with words: the published version describes all five for every competency and hint', async () => {
    const latest = await published();
    // Version 3 (migration 0038) published the five levels; versions after it, the skills catalogue (AIV-P1-558) among them, copy them.
    const [five] = await admin.execute<{ reason: string }>(
      sql`select reason from jobs.catalogue_version where version = 3`,
    );
    expect(five?.reason).toContain('Five proficiency levels');
    const entries = latest.packs.flatMap((p) => [...p.competencies, ...p.hints]);
    expect(entries.length).toBeGreaterThan(90);
    for (const entry of entries) {
      expect(Object.keys(entry.levels), entry.name).toEqual(['1', '2', '3', '4', '5']);
      expect(entry.levels[2]?.length, entry.name).toBeGreaterThan(10);
      expect(entry.levels[4]?.length, entry.name).toBeGreaterThan(10);
    }
  });

  it('Scenario: Empty anchors are named: the QA family has anchors for its four starters, other families none', async () => {
    const jobTypes = (await published()).jobTypes;
    expect(Object.keys(jobTypes.find((t) => t.key === 'qa_test_automation')?.codeAnchors ?? {}).toSorted()).toEqual(
      [...QA_STARTERS].toSorted(),
    );
    expect(
      jobTypes.filter((t) => t.key !== 'qa_test_automation').every((t) => Object.keys(t.codeAnchors).length === 0),
    ).toBe(true);
  });

  it('Scenario: A published version is immutable: an older version reads unchanged after the next is published', async () => {
    const before = await published();
    // Version 2 was published before the five levels (version 3, migration 0038), and never changes.
    const older = 2;
    const olderBefore = await readVersion(older);
    // The older version, published before the five levels, has no level 2 or 4.
    expect(olderBefore.every((row) => row['level_2' as never] === undefined || row['level_2' as never] === null)).toBe(
      true,
    );
    const latestBefore = await readVersion(before.version);

    // A job created now pins the latest version and reads its level 2 and 4 descriptions.
    const created = await as((ctx) =>
      jobs.createJobWithDraftRubric(ctx, {
        title: 'Payments Engineer',
        jobType: 'software_engineering',
        description: 'Synthetic.',
        synthetic: true,
        competencies: [rubricCompetency(before.version)],
      }),
    );
    expect(created.rubricVersion.catalogueVersion).toBe(before.version);
    const guideAt = async () =>
      (await as((ctx) => jobs.competencyGuidesFor(ctx, created.rubricVersion.id)))[0]?.guide.levels;
    expect(Object.keys((await guideAt()) ?? {})).toEqual(['1', '2', '3', '4', '5']);

    // Version N+1 edits the competency's level 2 and 4.
    const entry = await idempotent();
    if (!entry) throw new Error('the payments pack has the idempotency competency');
    await editor.live.saveDraftCompetency(PIA, {
      version: before.version,
      revision: 0,
      packKey: PACK,
      position: entry.position,
      name: entry.name,
      meaning: entry.meaning,
      evidence: entry.evidence,
      levels: {
        1: entry.levels[1],
        2: 'Changed in the next version',
        3: entry.levels[3],
        4: 'Changed again',
        5: entry.levels[5],
      },
      indicators: ['Retries carry a key'],
      negativeIndicators: ['A retried charge is applied twice'],
      appliesTo: [...entry.appliesTo],
      core: [...entry.core],
      levelNeeded: entry.levelNeeded === 2 ? 2 : 3,
    });
    const after = await published();
    expect(after.version).toBe(before.version + 1);
    expect((await idempotent())?.levels[2]).toBe('Changed in the next version');

    // SAFETY: mutation check: edited the previous version's level_2 in place (the freeze trigger lifted) -> this test failed
    expect(await readVersion(older)).toEqual(olderBefore);
    expect(await readVersion(before.version)).toEqual(latestBefore);
    // The job pinned to version N still shows its old descriptions; a new job pins N+1.
    expect((await guideAt())?.[2]).toBe(entry.levels[2]);
    const next = await as((ctx) =>
      jobs.createJobWithDraftRubric(ctx, {
        title: 'Payments Engineer 2',
        jobType: 'software_engineering',
        description: 'Synthetic.',
        synthetic: true,
        competencies: [rubricCompetency(after.version)],
      }),
    );
    expect(next.rubricVersion.catalogueVersion).toBe(after.version);
    const [nextGuide] = await as((ctx) => jobs.competencyGuidesFor(ctx, next.rubricVersion.id));
    expect(nextGuide?.guide.levels?.[2]).toBe('Changed in the next version');
    expect(nextGuide?.guide.indicators).toEqual(['Retries carry a key']);
  });

  it('Scenario: A save with four levels is refused', async () => {
    const entry = await idempotent();
    if (!entry) throw new Error('the payments pack has the idempotency competency');
    const { 4: _four, ...four } = entry.levels;
    await expect(
      editor.live.saveDraftCompetency(PIA, {
        version: (await published()).version,
        revision: 0,
        packKey: PACK,
        position: entry.position,
        name: entry.name,
        meaning: entry.meaning,
        evidence: entry.evidence,
        levels: four as never,
        indicators: [],
        negativeIndicators: [],
        appliesTo: [...entry.appliesTo],
        core: [...entry.core],
        levelNeeded: 3,
      }),
    ).rejects.toThrow();
  });

  it('Scenario: The worker reads the same guides, with the job scope lifted', async () => {
    const [job] = await as((ctx) => jobs.listJobs(ctx));
    if (!job) throw new Error('a job exists');
    const rubrics = await as((ctx) => jobs.listRubricVersions(ctx, job.id));
    const version = rubrics?.[0];
    if (!version) throw new Error('the job has a rubric');
    await as((ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { revision: 0 }));
    const guides = await withWorkspace(app, workspace, (tx) =>
      createApprovedRubricReads().rubricGuides(tx, workspace, job.id),
    );
    expect([...guides.values()].map((g) => g.levels?.[3])).toEqual([expect.any(String)]);
  });
});
