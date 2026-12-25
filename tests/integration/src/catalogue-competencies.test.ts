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
  offeredJobTypes,
  type CatalogueEditor,
  type CatalogueReads,
  type DraftJobTypeInput,
  type DraftPlatformCompetencyInput,
  type DraftSkillInput,
} from '@credalent/jobs';
import { createCatalogueEditor, createCatalogueReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-683 (#1688): platform competencies and job type defaults in the catalogue, on real PostgreSQL through the jobs
// contract as server/operator.ts calls it (every save live at once). Synthetic operators, workspace and catalogue text.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const RIYA = '0190d4a2-0000-7000-8000-00000000a1e2';
const NOW = new Date('2026-12-19T09:00:00.000Z');
const REASON = 'Ops roles need it for on-call work';
const LEVELS = {
  1: 'Follows a rollout plan someone else wrote.',
  2: 'Ships a feature behind a flag with help.',
  3: 'Rolls out and rolls back features alone.',
  4: 'Designs rollout stages and kill switches for a team.',
  5: 'Sets rollout practice across teams.',
};

let container: StartedPostgreSqlContainer;
let app: Db;
let admin: Db;
let audit: AuditContract;
let editor: CatalogueEditor;
let reads: CatalogueReads;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const published = () => reads.getPublishedCatalogue();
const outcome = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) => (error instanceof CatalogueError ? error.code : Promise.reject(error)),
  );
const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const entries = async () => (await audit.listPlatformEntries({})).entries;

/** A save of `competency` as published, with `patch` on top: what the editor's form posts. */
const saveCompetency = async (
  patch: Partial<Omit<DraftPlatformCompetencyInput, 'version' | 'revision'>> & { key: string },
) => {
  const catalogue = await published();
  const current = catalogue.competencies.find((c) => c.key === patch.key);
  const links = catalogue.skills.flatMap((s) =>
    s.links
      .filter((l) => l.packKey === null && current && nameKey(l.competency) === nameKey(current.name))
      .map((l) => ({ skill: s.key, importance: l.importance, role: l.role })),
  );
  return editor.live.saveDraftPlatformCompetency(PIA, {
    version: catalogue.version,
    revision: 0,
    adding: !current,
    name: current?.name ?? '',
    meaning: current?.meaning ?? '',
    evidence: current?.evidence ?? '',
    levels: current?.levels ?? LEVELS,
    indicators: [...(current?.indicators ?? [])],
    negativeIndicators: [...(current?.negativeIndicators ?? [])],
    skills: links,
    ...patch,
  });
};

/** A save of the job type as published with `competencies` as its defaults. */
const saveDefaults = async (key: string, competencies: DraftJobTypeInput['competencies']) => {
  const catalogue = await published();
  const position = catalogue.jobTypes.findIndex((t) => t.key === key);
  const jobType = catalogue.jobTypes[position];
  if (!jobType) throw new Error(`the seed has the job type ${key}`);
  return editor.live.saveDraftJobType(PIA, {
    version: catalogue.version,
    revision: 0,
    adding: false,
    key,
    label: jobType.label.en,
    evidence: jobType.evidence.en,
    competencies,
    position,
  });
};
const setState = async (competency: string, to: 'archived' | 'deprecated' | 'published') =>
  editor.live.setEntryState(PIA, {
    version: (await published()).version,
    revision: 0,
    entry: 'platformCompetency',
    competency,
    to,
    reason: 'No longer asked for by recruiters',
  });
/** A save of the skill as published, with a new description and `added` links: what the skill editor posts. */
const resaveSkill = async (key: string, description: string, added: DraftSkillInput['links'] = []) => {
  const catalogue = await published();
  const skill = catalogue.skills.find((s) => s.key === key);
  if (!skill) throw new Error(`the seed has the skill ${key}`);
  return editor.live.saveDraftSkill(PIA, {
    version: catalogue.version,
    revision: 0,
    adding: false,
    key,
    name: skill.name,
    category: skill.category,
    description,
    levels: skill.levels,
    aliases: skill.aliases.map(({ alias, context }) => ({ alias, context })),
    links: [...skill.links.map((l) => ({ ...l })), ...added],
  });
};
const required = (competency: string, weightPercent: number) =>
  ({ competency, weightPercent, levelNeeded: 3, type: 'mandatory' }) as const;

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
  reads = createCatalogueReads(app);
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Master data redesign with a competency catalogue', () => {
  let seeded: Awaited<ReturnType<typeof published>>;
  let workspaces: ReturnType<typeof createWorkspaces>;
  let jobs: ReturnType<typeof createJobs>;
  let ws: string;
  let rubricBefore: unknown;
  let jobId: string;
  const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: RIYA }, ws, fn);

  beforeAll(async () => {
    seeded = await published();
    // A job whose rubric is approved before any master data change in this file.
    workspaces = createWorkspaces(app, audit);
    jobs = createJobs(workspaces, audit, () => NOW);
    ws = (
      await workspaces.createWorkspace({
        name: 'Demo',
        company: 'Demo',
        hiringFocus: 'devops_sre',
        synthetic: true,
        creatorUserId: RIYA,
      })
    ).id;
    const { job } = await as((ctx) =>
      jobs.createJobWithDraftRubric(ctx, {
        title: 'Site Reliability Engineer',
        jobType: 'devops_sre',
        description: 'Synthetic.',
        synthetic: true,
        competencies: [
          {
            name: 'Incident response',
            evidenceExpected: 'Incident reviews',
            weightPercent: 100,
            levelNeeded: 4,
            type: 'mandatory',
            origin: 'added_by_recruiter',
          },
        ],
      }),
    );
    jobId = job.id;
    const [open] = (await as((ctx) => jobs.listRubricVersions(ctx, jobId))) ?? [];
    await as((ctx) => jobs.approveRubric(ctx, open?.id ?? '', 'Synthetic: approved for the test.'));
    rubricBefore = await as((ctx) => jobs.listRubricVersions(ctx, jobId));
  });

  it('the seed: version 6 holds a competency for every starter, defaults totalling 100, five levels each', async () => {
    // Version 6 (0049, AIV-P1-720) adds the base catalogue on top of version 5's platform competencies; version 7 (0053) the fallback job type.
    expect(seeded.version).toBe(7);
    const byName = new Map(seeded.competencies.map((c) => [nameKey(c.name), c]));
    const byKey = new Map(seeded.competencies.map((c) => [c.key, c]));
    for (const t of offeredJobTypes(seeded)) {
      for (const starter of t.starterCompetencies)
        expect(byName.has(nameKey(starter)), `${t.key}: ${starter}`).toBe(true);
      expect(
        t.defaults.reduce((sum, d) => sum + d.weightPercent, 0),
        t.key,
      ).toBe(100);
      expect(
        t.defaults.map((d) => byKey.get(d.competency)?.name),
        t.key,
      ).toEqual(t.starterCompetencies);
    }
    for (const c of seeded.competencies) {
      expect(c.state, c.key).toBe('published');
      expect(
        Object.values(c.levels).filter((l) => l.trim() !== ''),
        c.key,
      ).toHaveLength(5);
    }
    const platformLinks = seeded.skills.flatMap((s) => s.links.filter((l) => l.packKey === null));
    expect(platformLinks.length).toBeGreaterThan(0);
    for (const l of platformLinks) expect(byName.has(nameKey(l.competency)), l.competency).toBe(true);
  });

  it('Scenario: Create and publish a competency with five levels', async () => {
    const before = (await published()).version;
    await saveCompetency({
      key: 'feature_flag_rollout',
      name: 'Feature flag rollout',
      meaning: 'Releases changes gradually behind flags and rolls them back safely.',
      evidence: 'Flag configuration history, rollout plans, rollback records',
      levels: LEVELS,
      skills: [
        { skill: 'prometheus', importance: 3, role: 'supporting' },
        { skill: 'post_incident_review', importance: 4, role: 'fundamental' },
      ],
      reason: REASON,
    });
    const after = await published();
    expect(after.version).toBe(before + 1);
    expect(after.competencies.find((c) => c.key === 'feature_flag_rollout')).toMatchObject({
      name: 'Feature flag rollout',
      levels: LEVELS,
      state: 'published',
    });
    const linksOf = (skill: string) => after.skills.find((s) => s.key === skill)?.links;
    expect(linksOf('prometheus')).toContainEqual({
      packKey: null,
      competency: 'Feature flag rollout',
      importance: 3,
      role: 'supporting',
    });
    expect(linksOf('post_incident_review')).toContainEqual({
      packKey: null,
      competency: 'Feature flag rollout',
      importance: 4,
      role: 'fundamental',
    });
    const [last, added] = await entries();
    expect(added).toMatchObject({
      action: 'catalogue.entry_added',
      actorId: PIA,
      after: { catalogueVersion: before + 1, entry: 'platformCompetency', competency: 'feature_flag_rollout' },
    });
    expect(last).toMatchObject({
      action: 'catalogue.published',
      actorId: PIA,
      note: REASON,
      after: { catalogueVersion: before + 1, publishedVersion: before, added: 1 },
    });
  });

  // SAFETY: mutation check: dropped the platform competencies from assertSkillFits's no-pack targets -> this test failed (link_target)
  // SAFETY: mutation check: dropped `!wasKept(l) &&` from assertSkillFits -> this test failed (link_target after the archive)
  it('a skill linked to a competency no job type has is saved again, and keeps the link once that is archived', async () => {
    const link = { packKey: null, competency: 'Feature flag rollout', importance: 3, role: 'supporting' };
    // A competency no job type has and no skill links yet, linked from the skill's side.
    await saveCompetency({
      key: 'chaos_experiments',
      name: 'Chaos experiments',
      meaning: 'Injects controlled failures to prove a system recovers.',
      evidence: 'Experiment plans, game day reports',
      skills: [],
    });
    const chaos = { packKey: null, competency: 'Chaos experiments', importance: 2, role: 'supporting' } as const;
    expect(await outcome(resaveSkill('prometheus', 'Collects and queries metrics from services.', [chaos]))).toBe('ok');
    expect(await outcome(setState('feature_flag_rollout', 'archived'))).toBe('ok');
    expect(await outcome(resaveSkill('prometheus', 'Collects, stores and queries metrics.'))).toBe('ok');
    const prometheus = (await published()).skills.find((s) => s.key === 'prometheus');
    expect(prometheus).toMatchObject({ description: 'Collects, stores and queries metrics.' });
    expect(prometheus?.links).toContainEqual(link);
    expect(prometheus?.links).toContainEqual(chaos);
  });

  it('Scenario: Renaming a competency carries its links', async () => {
    const before = await published();
    const sre = (v: typeof before) => v.jobTypes.find((t) => t.key === 'devops_sre');
    await saveCompetency({ key: 'incident_response', name: 'Incident handling' });
    const after = await published();
    expect(after.version).toBe(before.version + 1);
    expect(sre(after)?.starterCompetencies).toEqual(
      sre(before)?.starterCompetencies.map((n) => (n === 'Incident response' ? 'Incident handling' : n)),
    );
    expect(sre(after)?.starterCompetencies).toContain('Incident handling');
    // Same weight, level and Required/Desired: defaults name the competency by key.
    expect(sre(after)?.defaults).toEqual(sre(before)?.defaults);
    const incidentLinks = (v: typeof before) =>
      v.skills.find((s) => s.key === 'incident_management')?.links.filter((l) => l.packKey === null);
    expect(incidentLinks(after)).toEqual(
      incidentLinks(before)?.map((l) =>
        l.competency === 'Incident response' ? { ...l, competency: 'Incident handling' } : l,
      ),
    );
    // The version before is frozen (ADR-013 point 4).
    const earlier = (await editor.getVersion(before.version))?.version;
    expect(earlier && sre(earlier)?.starterCompetencies).toContain('Incident response');
    expect(earlier?.competencies.find((c) => c.key === 'incident_response')?.name).toBe('Incident response');
  });

  it('Scenario: A rubric approved before the change is untouched', async () => {
    expect(await as((ctx) => jobs.listRubricVersions(ctx, jobId))).toEqual(rubricBefore);
    const [approved] = (await as((ctx) => jobs.listRubricVersions(ctx, jobId))) ?? [];
    expect(approved).toMatchObject({ status: 'approved', catalogueVersion: seeded.version });
    expect(approved?.competencies.map((c) => c.name)).toEqual(['Incident response']);
  });

  it.each<[string, Parameters<typeof saveCompetency>[0], string]>([
    ['another competency has the name', { key: 'alerting_design', name: 'Observability' }, 'name_taken'],
    ['a rename takes another competency’s name', { key: 'incident_response', name: ' observability ' }, 'name_taken'],
    // SAFETY: mutation check: removed assertFairCompetency from saveDraftPlatformCompetency -> this case and the next failed (ok)
    ['it names an employer', { key: 'contoso_work', name: 'Worked at Contoso' }, 'fairness_employer'],
    [
      'its meaning asks where someone is from',
      { key: 'regional_hiring', name: 'Regional hiring', meaning: 'Must be a UAE national.' },
      'fairness_origin',
    ],
    [
      'it links a skill that is not in the catalogue',
      {
        key: 'alerting_design',
        name: 'Alerting design',
        skills: [{ skill: 'no_such_skill', importance: 3, role: 'supporting' }],
      },
      'link_target',
    ],
  ])('Scenario Outline: A save is refused when %s, and nothing is published', async (_case, patch, code) => {
    const before = await published();
    expect(
      await outcome(
        saveCompetency({
          meaning: 'Designs alerts that wake people only for real user impact.',
          evidence: 'Alert rules, paging history',
          ...patch,
        }),
      ),
    ).toBe(code);
    expect(await published()).toEqual(before);
  });

  it('a skill that is archived is not linked: link_target, nothing published', async () => {
    const { version } = await published();
    await editor.live.setEntryState(PIA, {
      version,
      revision: 0,
      entry: 'skill',
      skill: 'distributed_tracing',
      to: 'archived',
      reason: 'Merged into another skill for the test',
    });
    const before = await published();
    expect(
      await outcome(
        saveCompetency({
          key: 'alerting_design',
          name: 'Alerting design',
          meaning: 'Designs alerts that wake people only for real user impact.',
          evidence: 'Alert rules, paging history',
          skills: [{ skill: 'distributed_tracing', importance: 3, role: 'supporting' }],
        }),
      ),
    ).toBe('link_target');
    expect(await published()).toEqual(before);
  });

  // SAFETY: mutation check: removed the weights_total throw from defaultNames -> this test failed (ok)
  it('Scenario: Job type weights must total 100%', async () => {
    const defaults = [
      { competency: 'infrastructure_as_code', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
      { competency: 'incident_response', weightPercent: 25, levelNeeded: 4, type: 'mandatory' },
      { competency: 'observability', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
      { competency: 'automation_and_tooling', weightPercent: 15, levelNeeded: 3, type: 'desirable' },
      { competency: 'reliability_and_operations', weightPercent: 10, levelNeeded: 2, type: 'desirable' },
    ] as const;
    await saveDefaults('devops_sre', [...defaults]);
    const saved = await published();
    const sre = saved.jobTypes.find((t) => t.key === 'devops_sre');
    expect(sre?.defaults).toEqual(defaults);
    expect(sre?.starterCompetencies).toEqual([
      'Infrastructure as code',
      'Incident handling',
      'Observability',
      'Automation and tooling',
      'Reliability and operations',
    ]);
    const short = defaults.map((d) => (d.weightPercent === 10 ? { ...d, weightPercent: 5 } : d));
    expect(await outcome(saveDefaults('devops_sre', short))).toBe('weights_total');
    expect(await published()).toEqual(saved);
  });

  // SAFETY: mutation check: removed the competency_in_use throw from setEntryState -> this test failed (ok)
  // SAFETY: mutation check: refused every move but `to !== 'deprecated'` (deprecated back to published) -> this test failed (competency_in_use)
  it('Scenario: Archiving a competency still in use is refused', async () => {
    const before = await published();
    expect(await outcome(setState('observability', 'archived'))).toBe('competency_in_use');
    expect(await published()).toEqual(before);
    // Deprecating keeps it offered to the job types that have it.
    expect(await outcome(setState('observability', 'deprecated'))).toBe('ok');
    const state = async () => (await published()).competencies.find((c) => c.key === 'observability')?.state;
    expect(await state()).toBe('deprecated');
    // Back to published while in use; archiving it is still refused.
    expect(await outcome(setState('observability', 'published'))).toBe('ok');
    expect(await state()).toBe('published');
    expect(await outcome(setState('observability', 'archived'))).toBe('competency_in_use');
    expect(await outcome(setState('observability', 'deprecated'))).toBe('ok');
    // Removed from every job type that has it first, then archived: while one still has it, archiving is refused.
    await saveDefaults('devops_sre', [
      required('infrastructure_as_code', 40),
      required('incident_response', 30),
      required('automation_and_tooling', 30),
    ]);
    expect(await outcome(setState('observability', 'archived'))).toBe('competency_in_use');
    await saveDefaults('cloud_platform_engineering', [
      required('cloud_architecture', 40),
      required('infrastructure_as_code', 30),
      required('container_orchestration', 30),
    ]);
    expect(await outcome(setState('observability', 'archived'))).toBe('ok');
    expect(await state()).toBe('archived');
  });
});

// AIV-P1-686 (#1695): the industry kit competency editor saves its skill links with the kit's pack key.
type Link = { skill: string; importance: number; role: 'fundamental' | 'supporting' };
/** A published competency of a published kit, with its position in the live version. */
const kitCompetency = async () => {
  const { version } = await published();
  const [row] = await admin.execute<{ pack_key: string; position: number }>(sql`
    select c.pack_key, c.position from jobs.catalogue_pack_competency c
      join jobs.catalogue_pack p on p.version = c.version and p.key = c.pack_key
    where c.version = ${version} and c.state = 'published' and p.state = 'published'
    order by c.pack_key, c.position limit 1`);
  if (!row) throw new Error('the seed has a published kit with a published competency');
  return { packKey: row.pack_key, position: row.position };
};
const nameAt = async (at: { packKey: string; position: number }, version: number) => {
  const [row] = await admin.execute<{ name: string }>(sql`select name from jobs.catalogue_pack_competency
    where version = ${version} and pack_key = ${at.packKey} and position = ${at.position}`);
  if (!row) throw new Error('the kit competency is in every version after the seed');
  return row.name;
};
/** The kit competency's links as stored in `version`. */
const kitLinks = async (at: { packKey: string; position: number }, version: number): Promise<Link[]> => [
  ...(await admin.execute<Link>(sql`select skill_key as skill, importance, role from jobs.catalogue_skill_link
    where version = ${version} and pack_key = ${at.packKey}
      and competency_key = ${nameKey(await nameAt(at, version))} order by skill_key`)),
];
/** A save of the kit competency as published, with `patch` on top: what the kit competency form posts. */
const saveKitCompetency = async (
  at: { packKey: string; position: number },
  patch: { name?: string; skills?: Link[] },
) => {
  const catalogue = await published();
  const name = await nameAt(at, catalogue.version);
  const current = catalogue.packs.find((p) => p.key === at.packKey)?.competencies.find((c) => c.name === name);
  if (!current) throw new Error('the published catalogue holds the kit competency');
  return editor.live.saveDraftCompetency(PIA, {
    version: catalogue.version,
    revision: 0,
    ...at,
    name,
    meaning: current.meaning,
    evidence: current.evidence,
    // A version published before the five levels has no 2 or 4; the form asks for them.
    levels: { ...LEVELS, ...Object.fromEntries(Object.entries(current.levels).filter(([, text]) => text)) },
    indicators: [...current.indicators],
    negativeIndicators: [...current.negativeIndicators],
    appliesTo: [...current.appliesTo],
    core: [...current.core],
    levelNeeded: current.levelNeeded === 2 ? 2 : 3,
    reason: REASON,
    ...patch,
  });
};
const prometheus = { skill: 'prometheus', importance: 4, role: 'fundamental' as const };

describe('AIV-P1-686: skill links on an industry kit competency', () => {
  it('Scenario: Link a skill, rename, remove: each publish is a new version and the one before is unchanged', async () => {
    const at = await kitCompetency();
    const start = (await published()).version;
    const existing = await kitLinks(at, start);
    const linked = [...existing.filter((l) => l.skill !== 'prometheus'), prometheus].toSorted((a, b) =>
      a.skill.localeCompare(b.skill),
    );

    // Link: saved with the kit's pack key, audited, a new version live.
    await saveKitCompetency(at, { skills: linked });
    expect((await published()).version).toBe(start + 1);
    expect(await kitLinks(at, start + 1)).toEqual(linked);
    const [publishedEntry, edited] = await entries();
    expect(edited).toMatchObject({
      action: 'catalogue.entry_edited',
      actorId: PIA,
      after: { catalogueVersion: start + 1, entry: 'competency', ...at },
    });
    expect(publishedEntry).toMatchObject({ action: 'catalogue.published', actorId: PIA, note: REASON });

    // A save that names no links keeps them, and a rename carries them along.
    await saveKitCompetency(at, { name: `${await nameAt(at, start)} for kits` });
    expect(await kitLinks(at, start + 2)).toEqual(linked);

    // Remove: the new version has no such link; the versions before are as they were.
    await saveKitCompetency(at, { skills: linked.filter((l) => l.skill !== 'prometheus') });
    expect((await published()).version).toBe(start + 3);
    expect((await kitLinks(at, start + 3)).map((l) => l.skill)).not.toContain('prometheus');
    expect(await kitLinks(at, start + 2)).toEqual(linked);
    expect(await kitLinks(at, start)).toEqual(existing);
  });

  // SAFETY: mutation check: removed `assertLinkable(draft, input.skills ?? [])` from saveDraftCompetency -> this test failed
  it('Scenario: An archived or unknown skill, a repeated link and an importance out of bounds are refused; nothing is published', async () => {
    const at = await kitCompetency();
    const before = await published();
    const archived = before.skills.find((s) => s.state === 'archived');
    if (!archived) throw new Error('an earlier test archived a skill');
    const save = (skills: Link[]) => outcome(saveKitCompetency(at, { skills }));
    expect(await save([{ skill: archived.key, importance: 3, role: 'supporting' }])).toBe('link_target');
    expect(await save([{ skill: 'no_such_skill', importance: 3, role: 'supporting' }])).toBe('link_target');
    expect(await save([prometheus, prometheus])).toBe('link_twice');
    // Links name a kit competency by its kit and name, so a second one in the kit cannot take the name.
    const taken = before.packs.find((p) => p.key === at.packKey)?.competencies.find((c) => c.state === 'published');
    expect(
      await outcome(
        editor.live.saveDraftCompetency(PIA, {
          version: before.version,
          revision: 0,
          packKey: at.packKey,
          position: null,
          name: `  ${taken?.name.toUpperCase()}`,
          meaning: 'A second competency under a name the kit already has.',
          evidence: 'Synthetic evidence',
          levels: LEVELS,
          indicators: [],
          negativeIndicators: [],
          appliesTo: [...(taken?.appliesTo ?? [])],
          core: [],
          levelNeeded: 3,
          duplicateReason: 'The operator insists on the same name',
          reason: REASON,
        }),
      ),
    ).toBe('name_taken');
    for (const importance of [0, 6])
      await expect(saveKitCompetency(at, { skills: [{ ...prometheus, importance }] })).rejects.toThrow();
    expect(await published()).toEqual(before);
  });

  it('a skill at its limit of 30 links gains no more from a competency editor, and says so', async () => {
    const at = await kitCompetency();
    const catalogue = await published();
    const skill = catalogue.skills.find((k) => k.key === 'prometheus');
    if (!skill) throw new Error('the seed has the skill prometheus');
    const free = catalogue.competencies.filter(
      (c) =>
        c.state === 'published' &&
        !skill.links.some((l) => l.packKey === null && nameKey(l.competency) === nameKey(c.name)),
    );
    const added = free
      .slice(0, 30 - skill.links.length)
      .map((c) => ({ packKey: null, competency: c.name, importance: 2, role: 'supporting' as const }));
    expect(skill.links.length + added.length).toBe(30);
    await resaveSkill(skill.key, `${skill.description} Linked widely for the test.`, added);
    const before = await published();
    const links = await kitLinks(at, before.version);
    expect(links.map((l) => l.skill)).not.toContain('prometheus');
    expect(await outcome(saveKitCompetency(at, { skills: [...links, prometheus] }))).toBe('link_limit');
    expect(await published()).toEqual(before);
  });
});
