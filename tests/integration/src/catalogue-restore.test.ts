import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import {
  CatalogueError,
  catalogueFile,
  isOffered,
  JobError,
  mergeUse,
  offeredJobTypes,
  packForJobType,
  type CatalogueEditor,
  type Competency,
  type EntryState,
  type EntryStateInput,
  type SkillRequirement,
} from '@credalent/jobs';
import {
  createCatalogueEditor,
  createCatalogueReads,
  createCatalogueUsage,
  createJobs,
  createLibrary,
} from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-244: an archived master data entry comes back as a draft, on real PostgreSQL. A job made from the entries, its
// approved scoring guide and a stored score never change. Synthetic cast and text only (QA Blue Falcon).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const RIYA = '0190d4a2-0000-7000-8000-000000002441';
const NOW = new Date('2026-12-30T09:00:00.000Z');
const REASON = 'Archived by mistake yesterday';
const LEVELS = { 1: 'Names it.', 2: 'With help.', 3: 'Alone.', 4: 'Leads.', 5: 'Sets the bar.' };

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let editor: CatalogueEditor;
let jobs: ReturnType<typeof createJobs>;
let library: ReturnType<typeof createLibrary>;
let workspaces: ReturnType<typeof createWorkspaces>;
let falcon: string;
let other: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const published = async () => (await editor.getEditor()).published;
const at = async () => ({ version: (await published()).version, revision: 0 });
const outcome = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) =>
      error instanceof CatalogueError || error instanceof JobError ? error.code : Promise.reject(error),
  );
type Target = EntryStateInput extends infer I
  ? I extends unknown
    ? Omit<I, 'version' | 'revision' | 'to' | 'reason'>
    : never
  : never;
const move = async (target: Target, to: EntryState) =>
  editor.live.setEntryState(PIA, { ...(await at()), ...target, to, reason: REASON } as EntryStateInput);
const entries = async () => (await audit.listPlatformEntries({})).entries;

const TARGETS = {
  jobType: { entry: 'jobType', jobTypeKey: 'falcon_engineer' },
  platformCompetency: { entry: 'platformCompetency', competency: 'falcon_operations' },
  skill: { entry: 'skill', skill: 'falcon_scripting' },
  family: { entry: 'family', family: 'falcon_family' },
  pack: { entry: 'pack', packKey: 'falcon_kit' },
  competency: { entry: 'competency', packKey: 'falcon_kit', position: 0 },
} satisfies Record<string, Target>;

const stateOf = async (kind: keyof typeof TARGETS) => {
  const c = await published();
  const pack = c.packs.find((p) => p.key === 'falcon_kit');
  return {
    jobType: c.jobTypes.find((t) => t.key === 'falcon_engineer'),
    platformCompetency: c.competencies.find((x) => x.key === 'falcon_operations'),
    skill: c.skills.find((x) => x.key === 'falcon_scripting'),
    family: c.families.find((x) => x.key === 'falcon_family'),
    pack,
    competency: pack?.competencies[0],
  }[kind]?.state;
};

/** Whether a new job is offered the entry: what Add a job, the kit suggestions and the AI's inputs read. */
const offered = async (kind: keyof typeof TARGETS) => {
  const c = await published();
  const suggestions = packForJobType(c, 'falcon_kit', 'falcon_engineer');
  return {
    jobType: offeredJobTypes(c).some((t) => t.key === 'falcon_engineer'),
    platformCompetency: c.competencies.filter(isOffered).some((x) => x.key === 'falcon_operations'),
    // The library's picker; Add a job filters the published skills the same way (new/page.tsx), and the server refuses
    // one below. Platform competencies and families have no picker function of their own.
    skill: (await as(falcon, (ctx) => library.getLibrary(ctx))).skills.some((x) => x.key === 'falcon_scripting'),
    family: c.families.filter(isOffered).some((x) => x.key === 'falcon_family'),
    pack: suggestions !== null,
    competency: [...(suggestions?.core ?? []), ...(suggestions?.more ?? [])].some((x) => x.name === 'Falcon handling'),
  }[kind];
};

const rows = async (table: string) =>
  (await admin.execute<{ row: string }>(sql`select t::text as row from ${sql.raw(table)} t order by 1`)).map(
    (r) => r.row,
  );
/** Every row the job, its approved scoring guide and its score are made of, as the superuser reads them. */
const snapshot = async () => {
  return Promise.all(
    ['jobs.job', 'jobs.rubric_version', 'jobs.competency', 'jobs.rubric_skill', 'assessment.result'].map(rows),
  );
};

const competencies: Competency[] = [
  {
    name: 'Falcon operations',
    evidenceExpected: 'Run books',
    weightPercent: 60,
    levelNeeded: 3,
    type: 'mandatory',
    origin: 'from_description',
  },
  {
    name: 'Falcon handling',
    evidenceExpected: 'A reference',
    weightPercent: 40,
    levelNeeded: 3,
    type: 'desirable',
    origin: 'domain_pack',
    packKey: 'falcon_kit',
    packVersion: 1,
  },
];
const skill: SkillRequirement = {
  skillKey: 'falcon_scripting',
  source: 'platform',
  competencies: ['Falcon operations'],
  levelNeeded: 3,
  type: 'mandatory',
  weightPercent: null,
};
// Without the kit competency, so a refusal is the job type's or the skill's and not the archived kit's.
const plain = { competencies: competencies.slice(0, 1).map((c) => ({ ...c, weightPercent: 100 })), skills: [] };
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: RIYA }, workspaceId, fn);
const newJob = (workspaceId: string, extra: { competencies?: Competency[]; skills?: SkillRequirement[] } = {}) =>
  as(workspaceId, (ctx) =>
    jobs.createJobWithDraftRubric(ctx, {
      title: 'Falcon engineer',
      jobType: 'falcon_engineer',
      description: 'Synthetic demo job.',
      synthetic: true,
      competencies,
      skills: [skill],
      ...extra,
    }),
  );

const save = async () => ({ ...(await at()), draft: false });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  audit = createAudit(app, () => NOW);
  editor = createCatalogueEditor(app, audit, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  library = createLibrary(workspaces, audit, () => NOW);

  const definition = { levels: LEVELS, indicators: [], negativeIndicators: [] };
  await editor.live.saveDraftFamily(PIA, { ...(await save()), adding: true, key: 'falcon_family', label: 'Falconry' });
  await editor.live.saveDraftPlatformCompetency(PIA, {
    ...(await save()),
    ...definition,
    adding: true,
    key: 'falcon_operations',
    name: 'Falcon operations',
    meaning: 'Keeps the service running.',
    evidence: 'Run books',
    skills: [],
  });
  await editor.live.saveDraftSkill(PIA, {
    ...(await save()),
    adding: true,
    key: 'falcon_scripting',
    name: 'Falcon scripting',
    category: 'technical',
    description: 'Writes the automation.',
    levels: LEVELS,
    aliases: [],
    links: [{ packKey: null, competency: 'Falcon operations', importance: 3, role: 'fundamental' }],
  });
  await editor.live.saveDraftJobType(PIA, {
    ...(await save()),
    adding: true,
    key: 'falcon_engineer',
    label: 'Falcon engineer',
    evidence: 'Run books and reviews',
    family: 'falcon_family',
    competencies: [{ competency: 'falcon_operations', weightPercent: 100, levelNeeded: 3, type: 'mandatory' }],
    position: 0,
  });
  await editor.live.saveDraftPack(PIA, {
    ...(await save()),
    previousKey: null,
    key: 'falcon_kit',
    label: 'Falcon kit',
  });
  await editor.live.saveDraftCompetency(PIA, {
    ...(await save()),
    ...definition,
    packKey: 'falcon_kit',
    position: null,
    name: 'Falcon handling',
    meaning: 'Handles one bird at a time.',
    evidence: 'A reference',
    appliesTo: ['falcon_engineer'],
    core: ['falcon_engineer'],
    levelNeeded: 3,
    skills: [],
  });

  const make = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'several',
        synthetic: true,
        creatorUserId: RIYA,
      })
    ).id;
  falcon = await make('QA Blue Falcon');
  other = await make('Northwind Recruiting');
  for (const workspaceId of [falcon, other]) {
    const { job } = await newJob(workspaceId);
    const [open] = (await as(workspaceId, (ctx) => jobs.listRubricVersions(ctx, job.id))) ?? [];
    await as(workspaceId, (ctx) => jobs.approveRubric(ctx, open?.id ?? '', 'Synthetic: approved for the test.'));
    // A stored score of a synthetic candidate, citing one evidence item.
    await admin.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id, rubric_version_id,
      backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence, competencies, assessed_at)
      values (gen_random_uuid(), ${workspaceId}, gen_random_uuid(), ${job.id}, ${open?.id ?? ''}, 60, 80, 1, 1, '[]',
      'Medium', ${'[{"proven":{"level":3,"itemIds":["synthetic"]},"claimItemIds":[]}]'}::jsonb, now())`);
  }
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

const positionIn = async (name: string) => {
  const pack = (await published()).packs.find((p) => p.key === 'hawk_kit');
  return pack?.competencies.find((c) => c.name === name)?.position ?? -1;
};

const coreTarget = async (name: string) =>
  ({ entry: 'competency', packKey: 'hawk_kit', position: await positionIn(name) }) as const;

describe('Feature: Restore archived master data', () => {
  // A competency job types use is archived after them; a kit's competency is left as it is under its archived kit.
  const ARCHIVE = ['competency', 'jobType', 'platformCompetency', 'skill', 'pack', 'family'] as const;
  let before: string[][];

  it('Scenario: The usage counts, per workspace under row-level security, with no name or title', async () => {
    const reads = createCatalogueUsage(app);
    const names = ['Falcon operations'];
    const total = mergeUse(
      await Promise.all([falcon, other].map((w) => reads.workspaceUse(w, names))),
      await published(),
    );
    const both = { workspaces: 2, jobs: 2 };
    expect(total.skills['falcon_scripting']).toEqual(both);
    expect(total.platformCompetencies['falcon_operations']).toEqual(both);
    expect(total.families['falcon_family']).toEqual(both);
    expect(JSON.stringify(total)).not.toMatch(/Blue Falcon|Falcon engineer|Synthetic/);
    // One workspace's read counts its own jobs only.
    expect((await reads.workspaceUse(falcon, names)).skills['falcon_scripting']).toBe(1);
    // Only the catalogue names asked for come out, never another name a recruiter typed.
    expect((await reads.workspaceUse(falcon, names)).platformCompetencies).toEqual({ 'falcon operations': 1 });
    expect((await reads.workspaceUse(falcon, [])).platformCompetencies).toEqual({});
  });

  // SAFETY: mutation check: removed `current` from the skill count -> this test failed (the old version still counted)
  it('Scenario: A job counts what its current rubric holds, not what an older version held', async () => {
    const reads = createCatalogueUsage(app);
    const uses = async () => await reads.workspaceUse(other, ['Falcon operations']);
    const [job] = await admin.execute<{ id: string }>(sql`select id from jobs.job where workspace_id = ${other}`);
    const jobId = job?.id ?? '';
    const draft = await as(other, (ctx) => jobs.saveRubric(ctx, jobId, { successStatement: 'Ships.', ...plain }));
    // The approved version is still in force while the next one is a draft.
    expect((await uses()).skills).toEqual({ falcon_scripting: 1 });
    await as(other, (ctx) => jobs.approveRubric(ctx, draft.id, 'Synthetic: approved.', { revision: draft.revision }));
    const after = await uses();
    expect(after.skills).toEqual({});
    expect(after.packs).toEqual({});
    expect(after.competencies).toEqual({});
    expect(after.platformCompetencies).toEqual({ 'falcon operations': 1 });
  });

  // SAFETY: mutation check: `isOffered` also true for 'archived' -> this test and the next failed; for 'draft' -> the next failed
  it('Scenario: Archived entries are not offered, and existing jobs never change', async () => {
    before = await snapshot();
    expect(before[4]).toHaveLength(2);
    for (const kind of ARCHIVE) {
      expect(await offered(kind), kind).toBe(true);
      await move(TARGETS[kind], 'archived');
      expect(await offered(kind), kind).toBe(false);
    }
    expect(await outcome(newJob(falcon, plain))).toBe('job_type');
    expect(await snapshot()).toEqual(before);
  });

  // SAFETY: mutation check: removed the `assertStands` call from setEntryState -> this test failed
  // SAFETY: mutation check: ENTRY_TRANSITIONS.archived also ['draft', 'published', 'deprecated'] -> this test failed
  it('Scenario: Restore as a draft only, refused while what it rests on is gone, each in a new audited version', async () => {
    const refused = async (kind: keyof typeof TARGETS, to: EntryState, code: string) => {
      const version = (await published()).version;
      expect(await outcome(move(TARGETS[kind], to)), `${kind} to ${to}`).toBe(code);
      expect((await published()).version).toBe(version);
    };
    const restore = async (kind: keyof typeof TARGETS) => {
      await refused(kind, 'published', 'bad_state');
      await refused(kind, 'deprecated', 'bad_state');
      const version = (await published()).version;
      await move(TARGETS[kind], 'draft');
      expect((await published()).version).toBe(version + 1);
      expect(await stateOf(kind)).toBe('draft');
      expect(await offered(kind), kind).toBe(false);
      const [last, change] = await entries();
      expect(last).toMatchObject({ action: 'catalogue.published', actorId: PIA, note: REASON });
      expect(change).toMatchObject({
        action: 'catalogue.entry_edited',
        actorId: PIA,
        note: REASON,
        after: { fromState: 'archived', toState: 'draft' },
      });
    };

    // A page saved from an older version restores nothing.
    const old = { version: (await published()).version - 1, revision: 0, ...TARGETS.family };
    expect(await outcome(editor.live.setEntryState(PIA, { ...old, to: 'draft', reason: REASON }))).toBe('stale');
    await refused('jobType', 'draft', 'restore_family');
    await refused('competency', 'draft', 'restore_kit');
    await restore('family');
    await refused('jobType', 'draft', 'default_competency');
    await restore('platformCompetency');
    await restore('skill');
    await restore('jobType');
    await restore('pack');
    await restore('competency');
    // A restored draft is offered to no new job, and publishing one checks again what it rests on.
    expect(await outcome(newJob(falcon, plain))).toBe('job_type');
    await refused('jobType', 'published', 'restore_family');
    await move(TARGETS.family, 'published');
    await refused('jobType', 'published', 'default_competency');
    expect(await snapshot()).toEqual(before);

    await move(TARGETS.platformCompetency, 'published');
    await move(TARGETS.jobType, 'published');
    // The skill is still a draft: a new job may not require it.
    expect(await outcome(newJob(falcon, { ...plain, skills: [skill] }))).toBe('skill_unknown');
    expect(await snapshot()).toEqual(before);
  });

  // SAFETY: mutation check: removed `from === 'archived'` from the import's move -> this test failed (the file restored it)
  it('Scenario: An import never brings an archived entry back', async () => {
    await move(TARGETS.skill, 'archived');
    const reads = createCatalogueReads(app);
    const file = catalogueFile(await reads.getPublishedCatalogue(), 'all') as ReturnType<typeof catalogueFile>;
    const skills = (file as { skills: { key: string; state: EntryState }[] }).skills;
    for (const state of ['draft', 'published'] as const) {
      const asked = skills.map((k) => (k.key === 'falcon_scripting' ? { ...k, state } : k));
      const { version } = await published();
      expect(
        await editor.live.previewCatalogueImport(PIA, { version, file: { ...file, skills: asked } as typeof file }),
      ).toEqual([]);
    }
    expect(await stateOf('skill')).toBe('archived');
  });

  // SAFETY: mutation check: removed the region and hint refusal from setEntryState -> this test failed
  it('Scenario: A retired region is not restored', async () => {
    const region = (await published()).regions.find((r) => r.state === 'published');
    if (!region) throw new Error('no published region');
    const target = { entry: 'region', region: region.key } as const;
    await move(target, 'archived');
    expect(await outcome(move(target, 'draft'))).toBe('bad_state');
  });

  it('Scenario: The limit of 4 default suggestions per job type holds on restore and on publish', async () => {
    const add = async (name: string, draft = false) =>
      editor.live.saveDraftCompetency(PIA, {
        ...(await at()),
        draft,
        packKey: 'hawk_kit',
        position: null,
        name,
        meaning: 'One thing at a time.',
        evidence: 'A merged change.',
        levels: LEVELS,
        indicators: [],
        negativeIndicators: [],
        appliesTo: ['sales'],
        core: ['sales'],
        levelNeeded: 2,
        skills: [],
      });
    await editor.live.saveDraftPack(PIA, {
      ...(await at()),
      draft: false,
      previousKey: null,
      key: 'hawk_kit',
      label: 'Hawk kit',
    });
    await add('Falcon core archived');
    await move(await coreTarget('Falcon core archived'), 'archived');
    await add('Falcon core draft', true);
    for (const n of [1, 2, 3, 4]) await add(`Falcon core ${n}`);
    expect(await outcome(move(await coreTarget('Falcon core archived'), 'draft'))).toBe('core_limit');
    expect(await outcome(move(await coreTarget('Falcon core draft'), 'published'))).toBe('core_limit');
  });
});

const restoreDraft = async (targets: readonly Target[]) => {
  for (const target of targets) await move(target, 'draft');
};
const set = <E extends { key: string; state: EntryState }>(list: readonly E[], to: Record<string, EntryState> = {}) =>
  list.map((e) => ({ ...e, state: to[e.key] ?? e.state }));
/** The whole catalogue as an export, with the states `states` names changed, imported as one version. */
const importStates = async (states: {
  families?: Record<string, EntryState>;
  competencies?: Record<string, EntryState>;
  jobTypes?: Record<string, EntryState>;
  kit?: Record<string, EntryState>;
  /** A job type's changed content, saved by the import before its state moves. */
  evidence?: Record<string, string>;
}) => {
  const catalogue = await createCatalogueReads(app).getPublishedCatalogue();
  const file = catalogueFile(catalogue, 'all') as unknown as Record<string, { key: string; state: EntryState }[]> & {
    packs: { key: string; competencies: { name: string; state: EntryState }[] }[];
    version: number;
  };
  return editor.live.importCatalogue(PIA, {
    version: file.version,
    revision: 0,
    reason: REASON,
    file: {
      ...file,
      families: set(file['families'] ?? [], states.families),
      competencies: set(file['competencies'] ?? [], states.competencies),
      jobTypes: set(file['jobTypes'] ?? [], states.jobTypes).map((t) => ({
        ...t,
        ...(states.evidence?.[t.key] && { evidence: states.evidence[t.key] }),
      })),
      packs: file.packs.map((p) => ({
        ...p,
        competencies: p.competencies.map((c) => ({ ...c, state: states.kit?.[c.name] ?? c.state })),
      })),
    } as never,
  });
};

const scoutStates = async () => {
  const c = await published();
  return [
    c.families.find((f) => f.key === 'scout_family')?.state,
    c.competencies.find((x) => x.key === 'scout_skill')?.state,
    c.jobTypes.find((t) => t.key === 'scout_engineer')?.state,
  ];
};
const form = async () => ({
  ...(await save()),
  adding: false,
  key: 'scout_engineer',
  label: 'Scout engineer',
  evidence: 'Field notes',
  competencies: [{ competency: 'scout_skill', weightPercent: 100, levelNeeded: 3, type: 'mandatory' as const }],
  position: 0,
});

const skillForm = async (key: string, adding: boolean, duplicateReason?: string) => ({
  ...(await save()),
  adding,
  key,
  name: 'Tracking prey',
  category: 'technical' as const,
  description: 'Follows the trail.',
  levels: LEVELS,
  aliases: [],
  links: [],
  ...(duplicateReason && { duplicateReason }),
});
describe('Feature: Publishing restored entries', () => {
  const family = { entry: 'family', family: 'scout_family' } as const;
  const competency = { entry: 'platformCompetency', competency: 'scout_skill' } as const;
  const jobType = { entry: 'jobType', jobTypeKey: 'scout_engineer' } as const;
  beforeAll(async () => {
    await editor.live.saveDraftFamily(PIA, { ...(await save()), adding: true, key: 'scout_family', label: 'Scouting' });
    await editor.live.saveDraftPlatformCompetency(PIA, {
      ...(await save()),
      adding: true,
      key: 'scout_skill',
      name: 'Scouting ahead',
      meaning: 'Looks first.',
      evidence: 'Field notes',
      levels: LEVELS,
      indicators: [],
      negativeIndicators: [],
      skills: [],
    });
    await editor.live.saveDraftJobType(PIA, { ...(await form()), adding: true, family: 'scout_family' });
    for (const target of [jobType, competency, family]) await move(target, 'archived');
  });

  // SAFETY: mutation check: removed the `assertStands` call from saveDraftJobType -> this test failed (it went live)
  it('Scenario: Saving a restored job type refuses an archived or draft family, as the state change does', async () => {
    await restoreDraft([family, competency, jobType]);
    await move(competency, 'published');
    await move(family, 'archived');
    // The form leaves a family that is not offered out of what it sends.
    expect(await outcome(editor.live.saveDraftJobType(PIA, await form()))).toBe('restore_family');
    await move(family, 'draft');
    expect(await outcome(editor.live.saveDraftJobType(PIA, await form()))).toBe('restore_family');
    expect(await outcome(move(jobType, 'published'))).toBe('restore_family');
    expect((await scoutStates())[2]).toBe('draft');
    for (const target of [jobType, competency, family]) await move(target, 'archived');
  });

  // SAFETY: mutation check: restored the import's old order of state moves -> this test and "archives a kit competency before it publishes another" failed
  it('Scenario: An import publishes a restored family and competency before the job type that needs them', async () => {
    await restoreDraft([family, competency, jobType]);
    // A refused import names what is in the way.
    await expect(importStates({ jobTypes: { scout_engineer: 'published' } })).rejects.toMatchObject({
      code: 'restore_family',
      blockedBy: 'Scouting',
    });
    await importStates({
      families: { scout_family: 'published' },
      competencies: { scout_skill: 'published' },
      jobTypes: { scout_engineer: 'published' },
      evidence: { scout_engineer: 'Field notes and maps' },
    });
    expect(await scoutStates()).toEqual(['published', 'published', 'published']);
    const saved = (await published()).jobTypes.find((t) => t.key === 'scout_engineer');
    expect(saved?.evidence.en).toBe('Field notes and maps');
  });

  it('Scenario: An import archives a competency with the job type that uses it, never one a live job type needs', async () => {
    await expect(importStates({ competencies: { scout_skill: 'archived' } })).rejects.toMatchObject({
      code: 'competency_in_use',
    });
    await importStates({ competencies: { scout_skill: 'archived' }, jobTypes: { scout_engineer: 'archived' } });
    expect(await scoutStates()).toEqual(['published', 'archived', 'archived']);
  });

  it('Scenario: An import archives a kit competency before it publishes another, so the end state is checked', async () => {
    await importStates({ kit: { 'Falcon core 1': 'archived', 'Falcon core draft': 'published' } });
    const kit = (await published()).packs.find((p) => p.key === 'hawk_kit');
    expect(kit?.competencies.find((c) => c.name === 'Falcon core draft')?.state).toBe('published');
    expect(kit?.competencies.find((c) => c.name === 'Falcon core 1')?.state).toBe('archived');
  });

  // SAFETY: mutation check: removed the skill branch of assertStands -> this test failed (two live skills read the same)
  // SAFETY: mutation check: removed the publish check from saveDraftSkill -> this test failed
  it('Scenario: A restored skill is not published while a live one reads the same', async () => {
    await editor.live.saveDraftSkill(PIA, await skillForm('tracking_first', true));
    const first = { entry: 'skill', skill: 'tracking_first' } as const;
    await move(first, 'archived');
    // Retyped under a new key, with the reason the duplicate warning asks for; then the original comes back.
    await editor.live.saveDraftSkill(PIA, await skillForm('tracking_second', true, 'Archived by mistake'));
    await move(first, 'draft');
    const refusal = await move(first, 'published').catch((error: unknown) => error);
    expect(refusal).toMatchObject({ code: 'live_duplicate', blockedBy: 'Tracking prey' });
    const bySave = await editor.live
      .saveDraftSkill(PIA, await skillForm('tracking_first', false))
      .catch((e: unknown) => e);
    expect(bySave).toMatchObject({ code: 'duplicate', duplicateOf: 'Tracking prey' });
    await editor.live.saveDraftSkill(PIA, await skillForm('tracking_first', false, 'A separate skill after all'));
    expect((await published()).skills.find((k) => k.key === 'tracking_first')?.state).toBe('published');
  });
});
