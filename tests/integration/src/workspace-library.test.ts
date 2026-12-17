import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { SOURCE_KINDS } from '@credalent/evidence';
import {
  LibraryError,
  nameKey,
  POLICY_KINDS,
  type CatalogueEditor,
  type DefinitionInput,
  type JobsContract,
  type WorkspaceLibrary,
} from '@credalent/jobs';
import { createCatalogueEditor, createJobs, createLibrary } from '@credalent/jobs/composition';
import { ForbiddenError, type Role, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-559: the workspace library on real PostgreSQL, as aivera_app (ADR-004, ADR-005). Synthetic cast only: Northwind
// Recruiting and Contoso Talent, with synthetic people.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const NORA = '0190d4a2-0000-7000-8000-00000000b591'; // admin, Northwind Recruiting
const RANA = '0190d4a2-0000-7000-8000-00000000b592'; // recruiter, Northwind Recruiting
const HEAD = '0190d4a2-0000-7000-8000-00000000b593'; // hiring owner, granted one job at Northwind Recruiting
const CARO = '0190d4a2-0000-7000-8000-00000000b594'; // admin, Contoso Talent
const PIA = '0190d4a2-0000-7000-8000-00000000a001'; // platform operator
const NOW = new Date('2026-12-17T09:00:00.000Z');
const PACK = 'payments_fintech';
const IDEMPOTENT = 'Idempotent payment APIs and retries';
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
let grantedJob: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const asNora = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(NORA, northwind, fn);
const asRana = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(RANA, northwind, fn);
const asHead = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(HEAD, northwind, fn);
const asCaro = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(CARO, contoso, fn);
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
      error instanceof LibraryError ? error.code : error instanceof ForbiddenError ? '403' : Promise.reject(error),
  );

const skill = (patch: Partial<DefinitionInput> = {}): DefinitionInput => ({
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
  ...patch,
});
const override = (patch: Partial<DefinitionInput> = {}): DefinitionInput =>
  skill({
    mode: 'overrides',
    key: 'vector_search',
    name: 'Vector search',
    category: null,
    levels: [null, null, null, null, null],
    ...patch,
  });
const competencyOverride = (patch: Partial<DefinitionInput> = {}): DefinitionInput => ({
  kind: 'competency',
  mode: 'overrides',
  packKey: PACK,
  key: nameKey(IDEMPOTENT),
  name: IDEMPOTENT,
  category: null,
  description: null,
  levels: [null, null, null, null, null],
  indicators: null,
  negativeIndicators: null,
  aliases: null,
  ...patch,
});
const count = async () =>
  (
    await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from audit.entry where workspace_id = ${northwind} and action like 'library.%'`,
    )
  )[0]?.n;
const read = () => asNora((ctx) => library.getLibrary(ctx));
const readContoso = () => asCaro((ctx) => library.getLibrary(ctx));
/** The platform catalogue's rows, to show a workspace's save leaves them as they were. */
const platformRows = () =>
  admin
    .execute(sql`select 'skill' as t, * from jobs.catalogue_skill order by version, key`)
    .then(async (skills) => [
      ...skills,
      ...(await admin.execute(
        sql`select 'comp' as t, * from jobs.catalogue_pack_competency order by version, pack_key, position`,
      )),
    ]);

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
  grantedJob = (
    await asNora((ctx) =>
      jobs.createJob(ctx, {
        title: 'Applied AI engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    )
  ).id;
  await asNora((ctx) => workspaces.grantJobAccess(ctx, { userId: HEAD, jobId: grantedJob }));
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Scenario: Add a private skill', () => {
  it('it appears in my library marked as private to this workspace, and can be selected on my jobs', async () => {
    await asNora((ctx) => library.saveDefinition(ctx, skill()));
    const entry = (await read()).skills.find((s) => s.key === 'northwind_scoring');
    expect(entry).toMatchObject({ origin: 'new', name: 'Northwind scoring rubric', category: 'method', orphan: false });
    expect(entry?.definition.source.description).toBe('workspace');
    // The platform's skills are in the same read, so a job picks from both.
    expect((await read()).skills.some((s) => s.origin === 'platform' && s.key === 'vector_search')).toBe(true);
  });

  it('a skill key the platform already uses, or one used twice, is refused', async () => {
    expect(await code(asNora((ctx) => library.saveDefinition(ctx, skill({ key: 'vector_search' }))))).toBe('key_taken');
    expect(await code(asNora((ctx) => library.saveDefinition(ctx, skill())))).toBe('key_taken');
  });

  it('editing keeps the stored identity: a posted key or mode is ignored', async () => {
    const id = (await read()).skills.find((s) => s.key === 'northwind_scoring')?.definitionId;
    const saved = await asNora((ctx) =>
      library.saveDefinition(ctx, skill({ id: id ?? '', key: 'other_key', description: 'Edited.' })),
    );
    expect(saved).toMatchObject({ id, key: 'northwind_scoring', mode: 'new', description: 'Edited.' });
  });
});

describe('Scenario: Two workspaces are isolated', () => {
  const TABLES = ['library_definition', 'role_template', 'workspace_library'] as const;
  let northwindSkillId: string;
  let northwindTemplateId: string;

  beforeAll(async () => {
    northwindSkillId = (await read()).skills.find((s) => s.key === 'northwind_scoring')?.definitionId ?? '';
    await asCaro((ctx) =>
      library.saveDefinition(
        ctx,
        skill({
          key: 'contoso_panel',
          name: 'Contoso panel format',
          description: 'Runs a panel on the Contoso format.',
        }),
      ),
    );
    northwindTemplateId = (
      await asNora((ctx) =>
        library.saveTemplate(ctx, {
          name: 'Northwind template',
          seniority: null,
          competencies: [
            {
              source: 'platform',
              packKey: PACK,
              key: nameKey(IDEMPOTENT),
              levelNeeded: 3,
              weightPercent: 100,
              type: 'mandatory',
            },
          ],
          skills: [],
        }),
      )
    ).id;
    await asCaro((ctx) =>
      library.saveTemplate(ctx, {
        name: 'Contoso template',
        seniority: null,
        competencies: [
          {
            source: 'platform',
            packKey: PACK,
            key: nameKey(IDEMPOTENT),
            levelNeeded: 3,
            weightPercent: 100,
            type: 'mandatory',
          },
        ],
        skills: [],
      }),
    );
  });

  it("a Contoso admin lists skills and sees no Northwind row; a direct read of Northwind's skill by id is 404", async () => {
    const keys = (await readContoso()).skills.filter((s) => s.origin === 'new').map((s) => s.key);
    expect(keys).toEqual(['contoso_panel']);
    expect(await asCaro((ctx) => library.getDefinition(ctx, { id: northwindSkillId }))).toBeNull();
    expect(await code(asCaro((ctx) => library.deleteDefinition(ctx, northwindSkillId)))).toBe('not_found');
    expect(await asCaro((ctx) => library.getTemplate(ctx, northwindTemplateId))).toBeNull();
    // Nothing of Northwind's reaches Contoso's resolved library, which is all a job or an AI call for Contoso reads.
    expect(JSON.stringify(await readContoso())).not.toContain('Northwind');
  });

  // RLS alone: no WHERE clause, in Contoso's scope, reaches none of Northwind's rows in any new table.
  // SAFETY: mutation check: made each tenant policy USING (true) in migration 0041 -> this test failed for all three tables (it saw Northwind's rows); dropping the policies instead denies every read, so every other test failed
  it.each(TABLES)('with no filter, row-level security leaves Contoso only its own rows in jobs.%s', async (table) => {
    const mine = await withWorkspace(app, contoso, (tx) =>
      tx.execute(sql.raw(`select workspace_id from jobs.${table}`)),
    );
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => r['workspace_id'] === contoso)).toBe(true);
    // A write with no filter reaches none of Northwind's rows either.
    const changed = await withWorkspace(app, contoso, (tx) =>
      tx.execute(
        sql.raw(`update jobs.${table} set updated_by = '${CARO}' where workspace_id = '${northwind}' returning 1`),
      ),
    );
    expect(changed).toHaveLength(0);
  });

  // The repository filter alone: the same contract on the superuser connection, which row-level security skips.
  // SAFETY: mutation check: removed the workspace_id filter from libraryStore.definitions, templates and library -> this test failed (the superuser read saw Northwind's rows)
  it('with row-level security out of the way, the repository filter alone returns only the workspace asked for', async () => {
    const onAdmin = createLibrary(
      createWorkspaces(
        admin,
        createAudit(admin, () => NOW),
      ),
      createAudit(admin, () => NOW),
      () => NOW,
    );
    const w = createWorkspaces(
      admin,
      createAudit(admin, () => NOW),
    );
    const seen = await w.withWorkspace({ userId: CARO }, contoso, (ctx) => onAdmin.getLibrary(ctx));
    expect(seen.skills.filter((s) => s.origin === 'new').map((s) => s.key)).toEqual(['contoso_panel']);
    expect(seen.templates.map((t) => t.name)).toEqual(['Contoso template']);
    expect(seen.revision).toBe((await readContoso()).revision);
  });

  // SAFETY: mutation check: removed the three FORCE ROW LEVEL SECURITY statements from migration 0041 -> this test failed
  it('every new table has its policy forced (aivera_app owns none, so FORCE is what binds the owner)', async () => {
    const rows = await admin.execute<{ name: string; rls: boolean; forced: boolean }>(sql`
      select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'jobs' and c.relname in ('library_definition', 'role_template', 'workspace_library') order by 1`);
    expect([...rows]).toEqual(TABLES.map((name) => ({ name, rls: true, forced: true })));
  });
});

describe('Scenario Outline: Deterministic inheritance, in the library read', () => {
  it('extends adds the workspace text to the platform text, overrides replaces it, and none leaves it', async () => {
    const platform = (await read()).skills.find((s) => s.key === 'vector_search')?.definition.description ?? '';
    expect(platform).not.toBe('');
    await asNora((ctx) => library.saveDefinition(ctx, override({ mode: 'extends', description: 'Northwind adds B.' })));
    const extended = (await read()).skills.find((s) => s.key === 'vector_search');
    expect(extended).toMatchObject({ origin: 'extends' });
    expect(extended?.definition.description).toBe(`${platform}\n\nNorthwind adds B.`);
    expect(extended?.definition.source.description).toBe('workspace');
    // Contoso has defined nothing: it reads the platform text, from the platform.
    const other = (await readContoso()).skills.find((s) => s.key === 'vector_search');
    expect(other?.definition.description).toBe(platform);
    expect(other?.definition.source.description).toBe('platform');
    // Changing the mode of the same definition is not possible; remove it and override instead.
    const id = extended?.definitionId ?? '';
    await asNora((ctx) => library.deleteDefinition(ctx, id));
    await asNora((ctx) => library.saveDefinition(ctx, override({ description: 'B' })));
    expect((await read()).skills.find((s) => s.key === 'vector_search')?.definition.description).toBe('B');
  });
});

describe('Scenario: Platform definitions are read-only', () => {
  it('a workspace can only add an override, and the platform rows are unchanged for everyone', async () => {
    const before = await platformRows();
    await asNora((ctx) =>
      library.saveDefinition(ctx, override({ description: 'Changed by Northwind.' })).catch(() => null),
    );
    await asNora((ctx) => library.saveDefinition(ctx, competencyOverride({ description: 'Northwind meaning.' })));
    expect(await platformRows()).toEqual(before);
    const catalogueSkill = (await editor.getEditor()).published.skills.find((s) => s.key === 'vector_search');
    expect(catalogueSkill?.description).not.toBe('Changed by Northwind.');
    expect((await readContoso()).skills.find((s) => s.key === 'vector_search')?.definition.description).toBe(
      catalogueSkill?.description,
    );
  });

  it('the workspace cannot override an entry the platform does not offer', async () => {
    expect(await code(asNora((ctx) => library.saveDefinition(ctx, override({ key: 'no_such_skill' }))))).toBe(
      'platform_not_found',
    );
  });
});

describe('Scenario: An override cannot weaken a safety rule', () => {
  beforeAll(async () => {
    // The seeded catalogue has no negative indicators yet: an operator publishes one.
    const published = (await editor.getEditor()).published;
    const entry = published.packs.find((p) => p.key === PACK)?.competencies.find((c) => c.name === IDEMPOTENT);
    if (!entry) throw new Error('the payments pack has the idempotency competency');
    await editor.live.saveDraftCompetency(PIA, {
      version: published.version,
      revision: 0,
      packKey: PACK,
      position: entry.position,
      name: entry.name,
      meaning: entry.meaning,
      evidence: entry.evidence,
      levels: {
        1: entry.levels[1],
        2: entry.levels[2] ?? 'Two',
        3: entry.levels[3],
        4: entry.levels[4] ?? 'Four',
        5: entry.levels[5],
      },
      indicators: [...entry.indicators],
      negativeIndicators: ['A retried charge is applied twice'],
      appliesTo: [...entry.appliesTo],
      core: [...entry.core],
      levelNeeded: entry.levelNeeded === 2 ? 2 : 3,
    });
  });

  it('removing the negative indicators is refused with "Negative indicators cannot be removed", and nothing is saved', async () => {
    const before = await read();
    const id = before.competencies.find((c) => c.name === IDEMPOTENT)?.definitionId ?? undefined;
    const attempt = () =>
      asNora((ctx) => library.saveDefinition(ctx, competencyOverride({ id, negativeIndicators: [] })));
    await expect(attempt()).rejects.toThrow('Negative indicators cannot be removed');
    expect(await code(attempt())).toBe('negative_indicators');
    expect((await read()).revision).toBe(before.revision);
  });

  it('keeping them and adding one is saved, and the resolved definition shows both', async () => {
    const id = (await read()).competencies.find((c) => c.name === IDEMPOTENT)?.definitionId ?? undefined;
    await asNora((ctx) =>
      library.saveDefinition(
        ctx,
        competencyOverride({
          id,
          negativeIndicators: ['A retried charge is applied twice', 'Keys are reused across payments'],
        }),
      ),
    );
    const resolved = (await read()).competencies.find((c) => c.name === IDEMPOTENT);
    expect(resolved?.definition.negativeIndicators).toEqual([
      'A retried charge is applied twice',
      'Keys are reused across payments',
    ]);
  });
});

/** Saves the workspace's own wording for a platform competency of the test pack. */
const save = (name: string, mode: 'overrides' | 'extends') =>
  asNora((ctx) =>
    library.saveDefinition(
      ctx,
      competencyOverride({ key: nameKey(name), name, mode, description: 'Northwind wording B.' }),
    ),
  );

describe('Scenario: Role template starts a job', () => {
  it('a platform competency in a template carries the workspace wording, and A + B when it extends', async () => {
    const pack = (await editor.getEditor()).published.packs.find((p) => p.key === PACK);
    const [overridden, extended] = [pack?.competencies.at(-1)?.name ?? '', pack?.competencies.at(-2)?.name ?? ''];
    let n = 0;
    const draftOf = async (name: string) => {
      const template = await asNora((ctx) =>
        library.saveTemplate(ctx, {
          name: `Wording ${++n}`,
          seniority: null,
          competencies: [
            {
              source: 'platform',
              packKey: PACK,
              key: nameKey(name),
              levelNeeded: 3,
              weightPercent: 100,
              type: 'mandatory',
            },
          ],
          skills: [],
        }),
      );
      return (await as(RANA, northwind, (ctx) => library.templateDraft(ctx, template.id)))?.competencies[0]
        ?.evidenceExpected;
    };
    const platformText = await draftOf(extended);
    await save(overridden, 'overrides');
    await save(extended, 'extends');
    expect(await draftOf(overridden)).toBe('Northwind wording B.');
    const joined = await draftOf(extended);
    expect(joined).toContain('Northwind wording B.');
    expect(joined).not.toBe(platformText);
  });

  it('a template with six competencies becomes six draft rows, and nothing is approved', async () => {
    const pack = (await editor.getEditor()).published.packs.find((p) => p.key === PACK);
    const six = (pack?.competencies ?? []).slice(0, 6);
    expect(six).toHaveLength(6);
    const template = await asNora((ctx) =>
      library.saveTemplate(ctx, {
        name: 'Applied AI engineer, Senior',
        seniority: { track: 'individual', level: 'senior' },
        competencies: six.map((c) => ({
          source: 'platform' as const,
          packKey: PACK,
          key: nameKey(c.name),
          levelNeeded: 4,
          weightPercent: 15,
          type: 'mandatory' as const,
        })),
        skills: [{ source: 'workspace', key: 'northwind_scoring', levelNeeded: 3 }],
      }),
    );
    // A recruiter starts a job from it: the draft is read, nothing is written.
    const before = await admin.execute(sql`select count(*)::int as n from jobs.job where workspace_id = ${northwind}`);
    const draft = await as(RANA, northwind, (ctx) => library.templateDraft(ctx, template.id));
    expect(draft?.competencies).toHaveLength(6);
    expect(draft?.competencies[0]).toMatchObject({ weightPercent: 15, levelNeeded: 4, type: 'mandatory' });
    expect(draft?.competencies.every((c) => c.evidenceExpected.length > 0)).toBe(true);
    expect(draft?.skipped).toBe(0);
    expect(await admin.execute(sql`select count(*)::int as n from jobs.job where workspace_id = ${northwind}`)).toEqual(
      before,
    );
    const approved = await admin.execute(
      sql`select count(*)::int as n from jobs.rubric_version where status = 'approved' and workspace_id = ${northwind}`,
    );
    expect(approved[0]?.['n']).toBe(0);
  });

  it('a template that names something not offered, or a private skill of another workspace, is refused', async () => {
    const entry = {
      source: 'platform' as const,
      packKey: PACK,
      key: nameKey(IDEMPOTENT),
      levelNeeded: 3,
      weightPercent: 100,
      type: 'mandatory' as const,
    };
    const named = (skills: { source: 'platform' | 'workspace'; key: string; levelNeeded: number }[]) =>
      asNora((ctx) => library.saveTemplate(ctx, { name: 'Bad', seniority: null, competencies: [entry], skills }));
    expect(await code(named([{ source: 'platform', key: 'no_such_skill', levelNeeded: 2 }]))).toBe('template_ref');
    expect(await code(named([{ source: 'workspace', key: 'contoso_panel', levelNeeded: 2 }]))).toBe('template_ref');
  });

  it('a private skill a template names cannot be deleted while it does', async () => {
    const id = (await read()).skills.find((s) => s.key === 'northwind_scoring')?.definitionId ?? '';
    expect(await code(asNora((ctx) => library.deleteDefinition(ctx, id)))).toBe('in_use');
  });
});

describe('Scenario: Roles', () => {
  it('a recruiter without admin rights is refused with 403 when they create a definition, a template or a policy', async () => {
    expect(await code(asRana((ctx) => library.saveDefinition(ctx, skill({ key: 'rana_skill' }))))).toBe('403');
    expect(await code(asRana((ctx) => library.savePolicy(ctx, { askByDefault: [], neverAsk: [] })))).toBe('403');
    expect(await code(asRana((ctx) => library.deleteTemplate(ctx, '0190d4a2-0000-7000-8000-000000000000')))).toBe(
      '403',
    );
    // They read it, to start a job from a template.
    expect((await asRana((ctx) => library.getLibrary(ctx))).templates.length).toBeGreaterThan(0);
  });

  // SAFETY: mutation check: added hiring_owner to library.read -> this test failed (modules/workspaces context.test.ts matrix fails too)
  it('a hiring owner granted one job cannot read the library at all', async () => {
    expect(await code(asHead((ctx) => library.getLibrary(ctx)))).toBe('403');
    expect(
      await code(asHead((ctx) => library.getDefinition(ctx, { kind: 'skill', packKey: '', key: 'vector_search' }))),
    ).toBe('403');
    expect(await code(asHead((ctx) => library.templateDraft(ctx, '0190d4a2-0000-7000-8000-000000000000')))).toBe('403');
  });
});

describe('The library revision, the evidence policy and the audit trail', () => {
  it('a job pins the library revision it is created under; a job made before any save pins none', async () => {
    const early = await as(CARO, contoso, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Early job',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    );
    const { revision } = await readContoso();
    expect(revision).toBeGreaterThan(0);
    const pinned = (id: string, ws: string, user: string) =>
      as(
        user,
        ws,
        async ({ tx }) =>
          (await tx.execute<{ r: number | null }>(sql`select library_revision as r from jobs.job where id = ${id}`))[0]
            ?.r,
      );
    expect(await pinned(early.id, contoso, CARO)).toBe(revision);
    const first = (await asNora((ctx) => jobs.getJob(ctx, grantedJob)))?.libraryRevision;
    expect(first).toBeNull();
    const next = await asCaro((ctx) =>
      library.saveDefinition(
        ctx,
        skill({ key: 'contoso_second', name: 'Contoso second', description: 'Contoso second.' }),
      ),
    );
    expect(next.key).toBe('contoso_second');
    expect((await readContoso()).revision).toBe((revision ?? 0) + 1);
    expect(await pinned(early.id, contoso, CARO)).toBe(revision);
  });

  it('the policy always refuses proprietary code and confidential material, and no kind is asked and refused at once', async () => {
    const saved = await asNora((ctx) =>
      library.savePolicy(ctx, { askByDefault: ['repository', 'document'], neverAsk: ['interview_note'] }),
    );
    expect(saved).toEqual({
      askByDefault: ['repository', 'document'],
      neverAsk: ['proprietary_code', 'confidential_material', 'interview_note'],
    });
    expect((await read()).policy).toEqual(saved);
    expect(await code(asNora((ctx) => library.savePolicy(ctx, { askByDefault: ['cv'], neverAsk: ['cv'] })))).toBe(
      'invalid',
    );
    expect((await readContoso()).policy.askByDefault).toEqual([]);
  });

  it("the policy's kinds are the evidence module's source kinds", () => {
    expect([...POLICY_KINDS]).toEqual([...SOURCE_KINDS]);
  });

  // SAFETY: mutation check: removed the audit call from `saved` -> this test failed (no library.* entries)
  it('every save is audited with its actor, and each entry carries the revision its save counted', async () => {
    const entries = await admin.execute<{
      action: string;
      actor_id: string;
      subject_type: string;
      after: Record<string, unknown> | null;
    }>(
      sql`select action, actor_id, subject_type, after from audit.entry where workspace_id = ${northwind} and action like 'library.%' order by seq`,
    );
    const actions = entries.map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'library.definition_created',
        'library.definition_edited',
        'library.definition_deleted',
        'library.template_created',
        'library.policy_changed',
      ]),
    );
    expect(entries.every((e) => e.actor_id === NORA)).toBe(true);
    // A save and its audit entry commit together: each entry's revision matches a counted save.
    const revisions = entries.map((e) => Number(e.after?.['revision']));
    expect(revisions).toEqual([...revisions].toSorted((a, b) => a - b));
    expect(new Set(revisions).size).toBe(revisions.length);
    expect(revisions.at(-1)).toBe((await read()).revision);
  });

  it('a refused save writes no audit entry and does not count', async () => {
    const before = (await read()).revision;
    const audited = await count();
    await code(asNora((ctx) => library.saveDefinition(ctx, skill({ key: 'vector_search' }))));
    expect((await read()).revision).toBe(before);
    expect(await count()).toBe(audited);
  });
});
