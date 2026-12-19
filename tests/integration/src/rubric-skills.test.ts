import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import {
  JobError,
  type CatalogueEditor,
  type Competency,
  type JobsContract,
  type SkillRequirement,
  type WorkspaceLibrary,
} from '@credalent/jobs';
import { createCatalogueEditor, createJobs, createLibrary } from '@credalent/jobs/composition';
import { ForbiddenError, type Role, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-560: skill requirements on the job rubric, on real PostgreSQL as aivera_app (ADR-004, ADR-005). Synthetic cast
// only: Northwind Recruiting and Contoso Talent, with synthetic people and skills.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const NORA = '0190d4a2-0000-7000-8000-0000000560a1'; // admin, Northwind Recruiting
const RANA = '0190d4a2-0000-7000-8000-0000000560a2'; // recruiter, Northwind Recruiting
const HEAD = '0190d4a2-0000-7000-8000-0000000560a3'; // hiring owner of the Applied AI job
const RAMI = '0190d4a2-0000-7000-8000-0000000560a4'; // interviewer granted the Applied AI job
const OTTO = '0190d4a2-0000-7000-8000-0000000560a5'; // hiring owner granted the Platform job only
const CARO = '0190d4a2-0000-7000-8000-0000000560a6'; // admin, Contoso Talent
const PIA = '0190d4a2-0000-7000-8000-00000000a001'; // platform operator
const NOW = new Date('2026-12-17T09:00:00.000Z');
const LEVELS = ['Names it.', 'Uses it with help.', 'Uses it alone.', 'Leads its use.', 'Sets the standard.'];

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let library: WorkspaceLibrary;
let editor: CatalogueEditor;
let northwind: string;
let contoso: string;
let appliedAi: string;
let platform: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const asNora = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(NORA, northwind, fn);
const asRana = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(RANA, northwind, fn);
const addMember = (workspaceId: string, userId: string, role: Role) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) =>
      error instanceof JobError ? error.code : error instanceof ForbiddenError ? '403' : Promise.reject(error),
  );

const competencies = (): Competency[] =>
  [
    ['Retrieval design', 20],
    ['Evaluation', 50],
    ['Cost and reliability', 30],
  ].map(([name, weightPercent]) => ({
    name: String(name),
    evidenceExpected: 'A repository, a document or a reference',
    weightPercent: Number(weightPercent),
    levelNeeded: 3,
    type: 'mandatory',
    origin: 'from_description',
  }));
const requirement = (patch: Partial<SkillRequirement> = {}): SkillRequirement => ({
  skillKey: 'vector_search',
  source: 'platform',
  competencies: ['Retrieval design'],
  levelNeeded: 4,
  type: 'mandatory',
  weightPercent: null,
  ...patch,
});
const save = (
  jobId: string,
  skills?: SkillRequirement[],
  more: { base?: { versionId: string; revision: number } } = {},
) =>
  asRana((ctx) =>
    jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships.',
      competencies: competencies(),
      ...(skills && { skills }),
      ...more,
    }),
  );
const approve = (versionId: string, revision: number) =>
  asRana((ctx) => jobs.approveRubric(ctx, versionId, 'Synthetic: approved for the test.', { revision }));
const skillsOf = async (jobId: string, version: number) =>
  (await asRana((ctx) => jobs.listRubricSkills(ctx, jobId)))
    ?.map((v, i, all) => ({ ...v, number: all.length - i }))
    .find((v) => v.number === version);
const competencyTotal = (jobId: string) =>
  asNora(
    async (ctx) =>
      (
        await ctx.tx.execute<{ total: number }>(sql`select sum(c.weight_percent)::int as total from jobs.competency c
        join jobs.rubric_version v on v.id = c.rubric_version_id where v.job_id = ${jobId} and v.status = 'approved'`)
      )[0]?.total,
  );
const published = async () => (await editor.getEditor()).published;
/** A read as a member of the workspace, so its job scope is set as the app sets it; the policies bind it. */
const rows = <T extends Record<string, unknown>>(workspaceId: string, query: ReturnType<typeof sql>) =>
  as(workspaceId === northwind ? NORA : CARO, workspaceId, async (ctx) => [...(await ctx.tx.execute<T>(query))]);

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
  library = createLibrary(workspaces, audit, () => NOW);
  editor = createCatalogueEditor(app, audit, () => NOW);
  const make = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  northwind = await make('Northwind Recruiting', NORA);
  contoso = await make('Contoso Talent', CARO);
  await addMember(northwind, RANA, 'recruiter');
  await addMember(northwind, HEAD, 'hiring_owner');
  await addMember(northwind, RAMI, 'interviewer');
  await addMember(northwind, OTTO, 'hiring_owner');
  const create = (title: string, hiringOwnerUserId?: string) =>
    asRana((ctx) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        description: `${title}, synthetic demo job.`,
        synthetic: true,
        ...(hiringOwnerUserId && { hiringOwnerUserId }),
      }),
    );
  appliedAi = (await create('Applied AI engineer', HEAD)).id;
  platform = (await create('Platform engineer')).id;
  await asNora((ctx) => workspaces.grantJobAccess(ctx, { userId: RAMI, jobId: appliedAi }));
  await asNora((ctx) => workspaces.grantJobAccess(ctx, { userId: OTTO, jobId: platform }));
  await asNora((ctx) =>
    library.saveDefinition(ctx, {
      kind: 'skill',
      mode: 'new',
      packKey: '',
      key: 'northwind_scoring',
      name: 'Northwind scoring rubric',
      category: 'method',
      description: 'Scores a panel interview on the Northwind sheet.',
      levels: LEVELS,
      indicators: null,
      negativeIndicators: null,
      aliases: null,
    }),
  );
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Scenario: Add a required skill', () => {
  it('shows under its competency, with the level and type, and the competency weights still total 100', async () => {
    const v1 = await save(appliedAi, [requirement()]);
    const shown = await skillsOf(appliedAi, 1);
    expect(shown?.skills).toMatchObject([
      {
        skillKey: 'vector_search',
        competencies: ['Retrieval design'],
        levelNeeded: 4,
        type: 'mandatory',
        pinned: false,
      },
    ]);
    expect(shown?.skills[0]?.levelText).not.toBe('');
    await approve(v1.id, v1.revision);
    expect(await competencyTotal(appliedAi)).toBe(100);
  });

  // AIV-P1-696: a skill the recruiter kept under two competencies on Add a job is one requirement with both, and the
  // creation's audit entry names its key.
  it('saves a skill under two competencies once, with both, and job.created names its key', async () => {
    const { job, rubricVersion } = await asRana((ctx) =>
      jobs.createJobWithDraftRubric(ctx, {
        title: 'Retrieval engineer',
        jobType: 'ai_llm_engineering',
        description: 'Retrieval engineer, synthetic demo job.',
        synthetic: true,
        competencies: competencies(),
        skills: [requirement({ competencies: ['Retrieval design', 'Evaluation'], type: 'desirable', levelNeeded: 3 })],
      }),
    );
    expect((await skillsOf(job.id, 1))?.skills).toMatchObject([
      { skillKey: 'vector_search', competencies: ['Retrieval design', 'Evaluation'] },
    ]);
    expect(await audit.listFor(northwind, { type: 'job', id: job.id })).toMatchObject([
      { action: 'job.created', after: { rubricVersionId: rubricVersion.id, skillKeys: 'vector_search' } },
    ]);
  });

  it('a skill sits under at least one competency of this rubric, once, at a level 1 to 5', async () => {
    expect(await code(save(appliedAi, [requirement({ competencies: [] })]))).toBe('skill_competency');
    expect(await code(save(appliedAi, [requirement({ competencies: ['Not in this rubric'] })]))).toBe(
      'skill_competency',
    );
    expect(await code(save(appliedAi, [requirement(), requirement()]))).toBe('skill_duplicate');
    expect(await code(save(appliedAi, [requirement({ levelNeeded: 6 })]))).toBe('skill_level');
    expect(await code(save(appliedAi, [requirement({ skillKey: 'not_a_skill' })]))).toBe('skill_unknown');
  });
});

describe('Scenario: Skill weights are separate', () => {
  it('50, 30 and 20 are saved; 60, 30 and 20 are refused with "Skill weights must total 100"', async () => {
    const three = (a: number, b: number, c: number) => [
      requirement({ weightPercent: a }),
      requirement({ skillKey: 'prompt_design', weightPercent: b }),
      requirement({ skillKey: 'retrieval_reranking', weightPercent: c }),
    ];
    const error = await save(platform, three(60, 30, 20)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(JobError);
    expect((error as JobError).message).toBe('Skill weights must total 100');
    expect(
      await code(
        save(platform, [requirement({ weightPercent: 100 }), requirement({ skillKey: 'retrieval_reranking' })]),
      ),
    ).toBe('skill_weights_mixed');
    const saved = await save(platform, three(50, 30, 20));
    const view = await skillsOf(platform, 1);
    expect(view?.skills.map((s) => s.weightPercent)).toEqual([50, 30, 20]);
    expect(saved.status).toBe('draft');
  });

  // SAFETY: mutation check: dropped the rubric_skill_weights_total_check trigger in migration 0042 -> this test failed (60, 30 and 20 were stored)
  it('the database refuses weights that do not total 100 even when the application is bypassed', async () => {
    const [version] = await rows<{ id: string }>(
      northwind,
      sql`select id from jobs.rubric_version where job_id = ${platform} and status = 'draft'`,
    );
    await expect(
      asNora((ctx) =>
        ctx.tx.execute(
          sql`update jobs.rubric_skill set weight_percent = 60 where rubric_version_id = ${version?.id ?? ''} and position = 0`,
        ),
      ),
    ).rejects.toThrow(/rubric_skill_weights_total_check/);
  });
});

describe('Scenario: Existing rubric without skills', () => {
  it('reads and approves as before, with no skills and the competencies it had', async () => {
    const job = (
      await asRana((ctx) =>
        jobs.createJob(ctx, {
          title: 'Data engineer',
          jobType: 'ai_llm_engineering',
          description: 'Synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    const v1 = await save(job);
    await approve(v1.id, v1.revision);
    const approved = await asRana((ctx) => jobs.getApprovedRubric(ctx, job));
    expect(approved?.competencies.map((c) => c.weightPercent)).toEqual([20, 50, 30]);
    expect((await skillsOf(job, 1))?.skills).toEqual([]);
    expect(await asRana((ctx) => jobs.previewSkillUpgrade(ctx, job))).toBeNull();
    const [stored] = await rows<{ n: number }>(
      northwind,
      sql`select count(*)::int as n from jobs.rubric_skill where rubric_version_id = ${v1.id}`,
    );
    expect(stored?.n).toBe(0);
  });
});

describe('Scenario: A snapshot is pinned on approval', () => {
  let versionId: string;

  it('approving stores the skills, their level text and the catalogue version, audited', async () => {
    const job = (
      await asRana((ctx) =>
        jobs.createJob(ctx, {
          title: 'Search engineer',
          jobType: 'ai_llm_engineering',
          description: 'Synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    const v1 = await save(job, [
      requirement({ weightPercent: 70 }),
      requirement({
        skillKey: 'northwind_scoring',
        source: 'workspace',
        competencies: ['Evaluation'],
        levelNeeded: 2,
        type: 'desirable',
        weightPercent: 30,
      }),
    ]);
    versionId = v1.id;
    await approve(v1.id, v1.revision);
    const stored = await rows<{
      skill_key: string;
      snapshot: { name: string; levelText: string; source: string } | null;
    }>(
      northwind,
      sql`select skill_key, snapshot from jobs.rubric_skill where rubric_version_id = ${v1.id} order by position`,
    );
    expect(stored.map((r) => r.snapshot?.name)).toEqual(['Vector search', 'Northwind scoring rubric']);
    expect(stored[1]?.snapshot).toMatchObject({ levelText: LEVELS[1], source: 'workspace' });
    const [version] = await rows<{ catalogue_version: number; library_revision: number | null }>(
      northwind,
      sql`select catalogue_version, library_revision from jobs.rubric_version where id = ${v1.id}`,
    );
    expect(version).toEqual({ catalogue_version: (await published()).version, library_revision: expect.any(Number) });
    const entry = (await audit.listFor(northwind, { type: 'rubric_version', id: v1.id })).find(
      (e) => e.action === 'rubric.approved',
    );
    expect(entry?.after).toMatchObject({
      skillRequirements: 2,
      catalogueVersion: (await published()).version,
      skillSnapshot: 'vector_search/4=Vector search; northwind_scoring/2=Northwind scoring rubric',
    });
  });

  // SAFETY: mutation check: dropped the rubric_skill_version_frozen_check trigger in migration 0042 -> this test failed (the approved version's level was changed)
  it("an approved version's skills cannot be changed, and editing them makes a new draft that needs its own approval", async () => {
    await expect(
      asNora((ctx) =>
        ctx.tx.execute(sql`update jobs.rubric_skill set level_needed = 1 where rubric_version_id = ${versionId}`),
      ),
    ).rejects.toThrow(/rubric_skill_version_frozen_check/);
    const job =
      (
        await rows<{ job_id: string }>(northwind, sql`select job_id from jobs.rubric_version where id = ${versionId}`)
      )[0]?.job_id ?? '';
    const next = await save(job, [requirement({ levelNeeded: 5 })]);
    expect(next).toMatchObject({ version: 2, status: 'draft' });
    expect((await skillsOf(job, 1))?.skills[0]?.levelNeeded).toBe(4);
    expect((await skillsOf(job, 2))?.skills[0]).toMatchObject({ levelNeeded: 5, pinned: false });
    expect((await asRana((ctx) => jobs.getApprovedRubric(ctx, job)))?.version).toBe(1);
    expect(next.changeNote).toContain('Skill requirements changed.');
  });

  it('a skill that left the library before approval stops the approval, and nothing is approved', async () => {
    const job = (
      await asRana((ctx) =>
        jobs.createJob(ctx, {
          title: 'Ranking engineer',
          jobType: 'ai_llm_engineering',
          description: 'Synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    const v1 = await save(job, [requirement({ skillKey: 'northwind_scoring', source: 'workspace' })]);
    const id =
      (await asNora((ctx) => library.getLibrary(ctx))).skills.find((s) => s.key === 'northwind_scoring')
        ?.definitionId ?? '';
    await asNora((ctx) => library.deleteDefinition(ctx, id));
    expect(await code(approve(v1.id, v1.revision))).toBe('skill_unknown');
    expect(await asRana((ctx) => jobs.getApprovedRubric(ctx, job))).toBeNull();
    await asNora((ctx) =>
      library.saveDefinition(ctx, {
        kind: 'skill',
        mode: 'new',
        packKey: '',
        key: 'northwind_scoring',
        name: 'Northwind scoring rubric',
        category: 'method',
        description: 'Scores a panel interview on the Northwind sheet.',
        levels: LEVELS,
        indicators: null,
        negativeIndicators: null,
        aliases: null,
      }),
    );
  });
});

describe('Scenario: Master data changes do not move an approved rubric', () => {
  let job: string;

  // SAFETY: mutation check: viewSkills read live master data for an approved version instead of its snapshot -> this test failed (it showed "Vector retrieval")
  it('a skill renamed in a newer catalogue version still shows its old name; the upgrade previews the rename', async () => {
    job = (
      await asRana((ctx) =>
        jobs.createJob(ctx, {
          title: 'Retrieval engineer',
          jobType: 'ai_llm_engineering',
          description: 'Synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    const v1 = await save(job, [requirement()]);
    await approve(v1.id, v1.revision);
    const before = (await published()).version;
    const current = (await published()).skills.find((s) => s.key === 'vector_search');
    if (!current) throw new Error('vector_search is not seeded');
    await editor.live.saveDraftSkill(PIA, {
      version: before,
      revision: 0,
      adding: false,
      key: 'vector_search',
      name: 'Vector retrieval',
      category: current.category,
      description: current.description,
      levels: current.levels,
      aliases: current.aliases.map((a) => ({ alias: a.alias, context: a.context })),
      links: current.links.map((l) => ({ ...l })),
    });
    expect((await published()).version).toBe(before + 1);
    expect((await skillsOf(job, 1))?.skills[0]).toMatchObject({ name: 'Vector search', pinned: true });
    const preview = await asRana((ctx) => jobs.previewSkillUpgrade(ctx, job));
    expect(preview).toMatchObject({ fromVersion: before, toVersion: before + 1 });
    expect(preview?.changes).toContainEqual({
      kind: 'renamed',
      key: 'vector_search',
      from: 'Vector search',
      to: 'Vector retrieval',
    });
  });

  // SAFETY: mutation check: dropped the `catalogue.version !== toVersion` comparison in confirmSkillUpgrade -> this test failed (the stale confirm made a draft)
  it('a confirm of an older preview is refused when a newer catalogue version was published since; nothing is written', async () => {
    const previewed = (await asRana((ctx) => jobs.previewSkillUpgrade(ctx, job)))?.toVersion ?? 0;
    const current = (await published()).skills.find((s) => s.key === 'vector_search');
    if (!current) throw new Error('vector_search is not seeded');
    await editor.live.saveDraftSkill(PIA, {
      version: previewed,
      revision: 0,
      adding: false,
      key: 'vector_search',
      name: current.name,
      category: current.category,
      description: `${current.description} (revised)`,
      levels: current.levels,
      aliases: current.aliases.map((a) => ({ alias: a.alias, context: a.context })),
      links: current.links.map((l) => ({ ...l })),
    });
    expect((await published()).version).toBe(previewed + 1);
    const versionsBefore = (await asRana((ctx) => jobs.listRubricVersions(ctx, job)))?.length;
    expect(await code(asRana((ctx) => jobs.confirmSkillUpgrade(ctx, job, previewed, 'Synthetic: old preview.')))).toBe(
      'skill_upgrade_stale',
    );
    expect((await asRana((ctx) => jobs.listRubricVersions(ctx, job)))?.length).toBe(versionsBefore);
  });

  it('nothing changes until confirmed with a reason; confirming makes a new draft on the new version, audited', async () => {
    const latest = (await published()).version;
    const versionsBefore = await asRana((ctx) => jobs.listRubricVersions(ctx, job));
    expect(await code(asRana((ctx) => jobs.confirmSkillUpgrade(ctx, job, latest, '   ')))).toBe('reason');
    expect((await asRana((ctx) => jobs.listRubricVersions(ctx, job)))?.length).toBe(versionsBefore?.length);
    const draft = await asRana((ctx) =>
      jobs.confirmSkillUpgrade(ctx, job, latest, 'Synthetic: use the newer catalogue.'),
    );
    expect(draft).toMatchObject({ version: 2, status: 'draft', catalogueVersion: (await published()).version });
    // The approved version stays in force, on its own pin; the draft shows the new name until it is approved.
    expect((await skillsOf(job, 1))?.skills[0]?.name).toBe('Vector search');
    expect((await skillsOf(job, 2))?.skills[0]?.name).toBe('Vector retrieval');
    expect((await asRana((ctx) => jobs.getApprovedRubric(ctx, job)))?.version).toBe(1);
    const entry = (await audit.listFor(northwind, { type: 'rubric_version', id: draft.id })).at(-1);
    expect(entry).toMatchObject({
      action: 'rubric.skills_upgraded',
      note: 'Synthetic: use the newer catalogue.',
      after: { skillUpgradeFrom: expect.any(Number), skillUpgradeTo: (await published()).version },
    });
    expect(await code(asRana((ctx) => jobs.confirmSkillUpgrade(ctx, job, latest, 'Synthetic: again.')))).toBe(
      'skill_upgrade_open',
    );
    // Approved, it pins the new name and version.
    await approve(draft.id, draft.revision);
    expect((await skillsOf(job, 2))?.skills[0]).toMatchObject({ name: 'Vector retrieval', pinned: true });
    expect(await asRana((ctx) => jobs.previewSkillUpgrade(ctx, job))).toBeNull();
  });
});

describe('Scenario: Interviewers cannot edit', () => {
  // SAFETY: mutation check: added 'interviewer' to rubric.edit's roles -> this test failed (the interviewer's save went through)
  it('an interviewer granted this job, and a hiring owner, are refused with 403 on any skill change', async () => {
    const change = (userId: string) =>
      as(userId, northwind, (ctx) =>
        jobs.saveRubric(ctx, appliedAi, {
          successStatement: 'Ships.',
          competencies: competencies(),
          skills: [requirement({ levelNeeded: 2 })],
        }),
      );
    expect(await code(change(RAMI))).toBe('403');
    expect(await code(change(HEAD))).toBe('403');
    expect(await code(as(RAMI, northwind, (ctx) => jobs.previewSkillUpgrade(ctx, appliedAi)))).toBe('403');
    expect(
      await code(as(RAMI, northwind, (ctx) => jobs.confirmSkillUpgrade(ctx, appliedAi, 1, 'Synthetic reason.'))),
    ).toBe('403');
  });

  it("but they may read the skills of a job they are granted, and no other job's", async () => {
    expect((await as(RAMI, northwind, (ctx) => jobs.listRubricSkills(ctx, appliedAi)))?.length).toBeGreaterThan(0);
    expect(await as(RAMI, northwind, (ctx) => jobs.listRubricSkills(ctx, platform))).toBeNull();
    expect(await as(OTTO, northwind, (ctx) => jobs.listRubricSkills(ctx, appliedAi))).toBeNull();
  });
});

describe('Scenario: Two workspaces are isolated', () => {
  it("a skill private to Northwind cannot be required in Contoso's rubric", async () => {
    const job = (
      await as(CARO, contoso, (ctx) =>
        jobs.createJob(ctx, {
          title: 'Contoso engineer',
          jobType: 'ai_llm_engineering',
          description: 'Synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    const attempt = as(CARO, contoso, (ctx) =>
      jobs.saveRubric(ctx, job, {
        successStatement: 'Ships.',
        competencies: competencies(),
        skills: [requirement({ skillKey: 'northwind_scoring', source: 'workspace' })],
      }),
    );
    expect(await code(attempt)).toBe('skill_unknown');
    await as(CARO, contoso, (ctx) =>
      jobs.saveRubric(ctx, job, { successStatement: 'Ships.', competencies: competencies(), skills: [requirement()] }),
    );
  });

  // RLS alone: no WHERE clause, in Contoso's scope, reaches none of Northwind's rows.
  // SAFETY: mutation check: made rubric_skill_tenant_isolation USING (true) in migration 0042 -> this test failed (Contoso saw Northwind's rows)
  it('with no filter, row-level security leaves Contoso only its own rows, for reads and writes', async () => {
    const mine = await rows<{ workspace_id: string }>(contoso, sql`select workspace_id from jobs.rubric_skill`);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => r.workspace_id === contoso)).toBe(true);
    const changed = await rows(
      contoso,
      sql`update jobs.rubric_skill set level_needed = 1 where workspace_id = ${northwind} returning 1`,
    );
    expect(changed).toHaveLength(0);
    // A write for another workspace is refused by the policy's check, whichever rubric version it names.
    const refused = await as(CARO, contoso, (ctx) =>
      ctx.tx
        .execute(sql`insert into jobs.rubric_skill (id, workspace_id, rubric_version_id, position, skill_key, source, competencies, level_needed, type)
        select gen_random_uuid(), ${northwind}, id, 9, 'x_y_z', 'platform', array['a'], 3, 'desirable' from jobs.rubric_version limit 1`),
    ).then(
      () => 'written',
      (error: Error) => error.message,
    );
    // 42501: insufficient_privilege, which is what a failed row-level security check reports.
    expect(refused).toMatch(/\(42501\)/);
  });

  it("with row-level security out of the way, a Northwind job asked for in Contoso's scope reads nothing", async () => {
    const w = createWorkspaces(
      admin,
      createAudit(admin, () => NOW),
    );
    const onAdmin = createJobs(
      w,
      createAudit(admin, () => NOW),
      () => NOW,
    );
    expect(
      await w.withWorkspace({ userId: CARO }, contoso, (ctx) => onAdmin.listRubricSkills(ctx, appliedAi)),
    ).toBeNull();
  });

  // SAFETY: mutation check: removed the FORCE ROW LEVEL SECURITY statement from migration 0042 -> this test failed
  it('the new table has its policy enabled and forced (FORCE is what binds the owner)', async () => {
    const [row] = await admin.execute<{ rls: boolean; forced: boolean }>(sql`
      select c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'jobs' and c.relname = 'rubric_skill'`);
    expect(row).toEqual({ rls: true, forced: true });
  });
});
