import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import {
  CatalogueImportError,
  catalogueFile,
  catalogueFileSchema,
  type CatalogueEditor,
  type CatalogueFile,
  type CatalogueReads,
} from '@credalent/jobs';
import { createCatalogueEditor, createCatalogueReads } from '@credalent/jobs/composition';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-567 (#1616): import and export of the platform catalogue, on real PostgreSQL through the jobs contract as
// server/operator.ts calls it. Synthetic operator and catalogue text.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const NOW = new Date('2026-12-25T09:00:00.000Z');
const REASON = 'Sync from test';
const LEVELS = {
  1: 'Follows a release checklist someone else wrote.',
  2: 'Writes release notes with help.',
  3: 'Writes clear release notes alone.',
  4: 'Sets the release note format for a team.',
  5: 'Sets release communication across teams.',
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
const entries = async () => (await audit.listPlatformEntries({})).entries;
type WholeFile = { [K in keyof CatalogueFile]-?: NonNullable<CatalogueFile[K]> };
const exported = async () => catalogueFile(await published(), 'all') as WholeFile;

/** The exported catalogue with two definitions added, one changed and one archived. */
const changed = async () => {
  const file = await exported();
  const [edited, archived] = file.skills.filter((k) => k.state === 'published');
  if (!edited || !archived) throw new Error('the seed has two published skills');
  return {
    edited: edited.key,
    archived: archived.key,
    file: {
      ...file,
      families: [
        ...file.families,
        { key: 'release_management', label: 'Release management', state: 'published' as const },
      ],
      competencies: [
        ...file.competencies,
        {
          key: 'release_notes_writing',
          name: 'Release notes writing',
          meaning: 'Tells users what changed in a release and what they must do.',
          evidence: 'Published release notes, changelog history',
          levels: LEVELS,
          indicators: [],
          negativeIndicators: [],
          state: 'published' as const,
        },
      ],
      skills: file.skills.map((k) =>
        k.key === edited.key
          ? { ...k, description: `${k.description} Checked in the sync.` }
          : k.key === archived.key
            ? { ...k, state: 'archived' as const }
            : k,
      ),
    },
  };
};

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

describe('Feature: Import and export the platform catalogue', () => {
  it('Scenario Outline: Export the catalogue as JSON: the version, and only the scope asked for', async () => {
    const catalogue = await published();
    const all = catalogueFile(catalogue, 'all');
    expect(all).toMatchObject({ kind: 'credalent.catalogue', version: catalogue.version, scope: 'all' });
    expect(all.competencies).toHaveLength(catalogue.competencies.length);
    expect(all.packs?.flatMap((p) => p.competencies)).toHaveLength(
      catalogue.packs.flatMap((p) => p.competencies).length,
    );
    for (const scope of ['competencies', 'jobTypes'] as const) {
      const file = catalogueFile(catalogue, scope);
      expect(Object.keys(file).toSorted()).toEqual(['kind', 'scope', 'version', scope].toSorted());
      expect(file.version).toBe(catalogue.version);
    }
    // Definitions only: nothing says who published the version, and a file is its own valid input.
    expect(JSON.stringify(all)).not.toContain(catalogue.publishedBy ?? PIA);
    expect(catalogueFileSchema.parse(JSON.parse(JSON.stringify(all)))).toEqual(all);
  });

  it('a file exported from this catalogue changes nothing when imported back', async () => {
    const before = await published();
    expect(await editor.live.previewCatalogueImport(PIA, { version: before.version, file: await exported() })).toEqual(
      [],
    );
    await expect(
      editor.live.importCatalogue(PIA, {
        version: before.version,
        revision: 0,
        reason: REASON,
        file: await exported(),
      }),
    ).rejects.toMatchObject({ code: 'no_changes' });
    expect(await published()).toEqual(before);
  });

  // SAFETY: mutation check: removed `if (preview) throw new CatalogueImportPreview(changes)` -> this test failed (the preview published a version)
  it('Scenario: Import is previewed before it changes anything', async () => {
    const before = await published();
    const log = await entries();
    const { file, edited, archived } = await changed();
    const changes = await editor.live.previewCatalogueImport(PIA, { version: before.version, file });
    expect(changes.map((c) => [c.group, c.kind, c.id]).toSorted()).toEqual(
      [
        ['families', 'added', 'release_management'],
        ['platformCompetencies', 'added', 'release_notes_writing'],
        ['skills', 'edited', edited],
        ['skills', 'retired', archived],
      ].toSorted(),
    );
    expect(await published()).toEqual(before);
    expect(await entries()).toEqual(log);
  });

  it('Scenario: Confirming an import saves one new version, audited with the reason', async () => {
    const before = await published();
    const { file, edited, archived } = await changed();
    const changes = await editor.live.importCatalogue(PIA, {
      version: before.version,
      revision: 0,
      reason: REASON,
      file,
    });
    expect(changes).toHaveLength(4);
    const after = await published();
    expect(after.version).toBe(before.version + 1);
    expect(after.families.find((f) => f.key === 'release_management')).toMatchObject({ state: 'published' });
    expect(after.competencies.find((c) => c.key === 'release_notes_writing')).toMatchObject({ levels: LEVELS });
    expect(after.skills.find((k) => k.key === edited)?.description).toMatch(/Checked in the sync\.$/);
    expect(after.skills.find((k) => k.key === archived)?.state).toBe('archived');
    // The version before is as it was, and the file now matches the catalogue.
    expect(await reads.getPublishedCatalogue()).not.toEqual(before);
    expect(catalogueFile(after, 'all')).toEqual({ ...file, version: after.version });
    expect((await entries())[0]).toMatchObject({
      action: 'catalogue.published',
      actorId: PIA,
      note: REASON,
      after: {
        catalogueVersion: before.version + 1,
        publishedVersion: before.version,
        added: 2,
        edited: 1,
        retired: 1,
      },
    });
  });

  // SAFETY: mutation check: caught the refused entry in `save` and went on -> this test failed (the family was published)
  it('Scenario: A failure part-way saves none of them, and names the entry and the rule', async () => {
    const before = await published();
    const log = await entries();
    const file = await exported();
    const [skill] = file.skills.filter((k) => k.state === 'published');
    if (!skill) throw new Error('the catalogue has a published skill');
    const broken = {
      ...file,
      families: [...file.families, { key: 'saved_first', label: 'Saved first', state: 'published' as const }],
      skills: file.skills.map((k) =>
        k.key === skill.key
          ? {
              ...k,
              links: [
                ...k.links,
                { packKey: null, competency: 'No such competency', importance: 3, role: 'supporting' as const },
              ],
            }
          : k,
      ),
    };
    const refused = await editor.live
      .importCatalogue(PIA, { version: before.version, revision: 0, reason: REASON, file: broken })
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CatalogueImportError);
    expect(refused).toMatchObject({ group: 'skills', entry: skill.key, code: 'link_target' });
    expect(await published()).toEqual(before);
    expect(await entries()).toEqual(log);
  });

  it('every family of definitions: job types keep their order, a kit arrives with its competency and hint, links survive an edit', async () => {
    const before = await published();
    const file = await exported();
    const jobType = file.jobTypes.find((t) => t.state === 'published');
    const competency = file.competencies.find(
      (c) =>
        c.state === 'published' &&
        file.skills.some((k) => k.links.some((l) => l.packKey === null && l.competency === c.name)),
    );
    const kit = file.packs.find((p) => p.state === 'published' && p.competencies.some((c) => c.state === 'published'));
    const kitCompetency = kit?.competencies.find((c) => c.state === 'published');
    const deprecated = file.skills.find((k) => k.state === 'published');
    if (!jobType || !competency || !kit || !kitCompetency || !deprecated)
      throw new Error('the seed has these definitions');
    const linksTo = (catalogue: {
      skills: readonly { links: readonly { packKey: string | null; competency: string }[] }[];
    }) =>
      catalogue.skills.flatMap((k) => k.links.filter((l) => l.packKey === null && l.competency === competency.name))
        .length;
    const newJobType = (key: string, label: string) => ({ ...jobType, key, label, family: null });
    const kitEntry = {
      name: 'Parcel routing rules',
      meaning: 'Designs the rules that route parcels between depots.',
      evidence: 'Routing rule sets and their test cases',
      levels: LEVELS,
      indicators: [],
      negativeIndicators: [],
      appliesTo: [jobType.key],
      levelNeeded: 3,
      state: 'published' as const,
    };
    const changes = await editor.live.importCatalogue(PIA, {
      version: before.version,
      revision: 0,
      reason: REASON,
      file: {
        ...file,
        jobTypes: [
          ...file.jobTypes.map((t) =>
            t.key === jobType.key ? { ...t, evidence: `${t.evidence}, checked in the sync` } : t,
          ),
          newJobType('parcel_operations', 'Parcel operations'),
          newJobType('depot_planning', 'Depot planning'),
        ],
        competencies: file.competencies.map((c) =>
          c.key === competency.key ? { ...c, meaning: `${c.meaning} Checked in the sync.` } : c,
        ),
        regions: [...file.regions, { key: 'oman', label: 'Oman', state: 'published' as const }],
        packs: [
          ...file.packs.map((p) =>
            p.key === kit.key
              ? {
                  ...p,
                  competencies: p.competencies.map((c) =>
                    c.name === kitCompetency.name ? { ...c, levels: LEVELS, meaning: `${c.meaning} Checked.` } : c,
                  ),
                }
              : p,
          ),
          {
            key: 'parcel_logistics',
            label: 'Parcel logistics',
            state: 'published' as const,
            competencies: [{ ...kitEntry, core: [] }],
            hints: [{ ...kitEntry, name: 'Oman customs paperwork', region: 'oman' }],
          },
        ],
        skills: file.skills.map((k) => (k.key === deprecated.key ? { ...k, state: 'deprecated' as const } : k)),
      },
    });
    const after = await published();
    expect(after.version).toBe(before.version + 1);
    // The edited job type keeps its place; the two new ones follow in the file's order.
    const order = (catalogue: typeof after) =>
      catalogue.jobTypes.filter((t) => t.state !== 'archived').map((t) => t.key);
    expect(order(after)).toEqual([...order(before), 'parcel_operations', 'depot_planning']);
    expect(changes.some((c) => c.group === 'jobTypes' && c.id === 'order')).toBe(false);
    expect(after.jobTypes.find((t) => t.key === jobType.key)?.evidence.en).toMatch(/checked in the sync$/);
    // A platform competency edit keeps the skills linked to it.
    expect(after.competencies.find((c) => c.key === competency.key)?.meaning).toMatch(/Checked in the sync\.$/);
    expect(linksTo(after)).toBe(linksTo(before));
    expect(linksTo(before)).toBeGreaterThan(0);
    // A kit competency is found by its name, a new kit arrives whole, and a state move that is not an archive is applied.
    const kitAfter = after.packs.find((p) => p.key === kit.key);
    expect(kitAfter?.competencies).toHaveLength(kit.competencies.length);
    expect(kitAfter?.competencies.find((c) => c.name === kitCompetency.name)?.meaning).toMatch(/Checked\.$/);
    expect(after.packs.find((p) => p.key === 'parcel_logistics')).toMatchObject({
      state: 'published',
      competencies: [{ name: 'Parcel routing rules' }],
      hints: [{ name: 'Oman customs paperwork', region: 'oman' }],
    });
    expect(after.regions.find((r) => r.key === 'oman')?.state).toBe('published');
    expect(after.skills.find((k) => k.key === deprecated.key)?.state).toBe('deprecated');
    expect(catalogueFile(after, 'all').packs).toEqual(catalogueFile(after, 'packs').packs);
  });

  it('a repeated key, or a name a kit holds twice, is refused before anything is saved', async () => {
    const before = await published();
    const file = await exported();
    const [family] = file.families;
    const kit = file.packs.find((p) => p.competencies.length > 0);
    const [first] = kit?.competencies ?? [];
    if (!family || !kit || !first) throw new Error('the catalogue has a family and a kit with a competency');
    const attempt = (patch: Partial<typeof file>) =>
      editor.live
        .importCatalogue(PIA, { version: before.version, revision: 0, reason: REASON, file: { ...file, ...patch } })
        .catch((error: unknown) => error);
    expect(await attempt({ families: [...file.families, { ...family, label: 'Said twice' }] })).toMatchObject({
      group: 'families',
      entry: family.key,
      code: 'key_taken',
    });
    expect(
      await attempt({
        packs: file.packs.map((p) =>
          p.key === kit.key
            ? { ...p, competencies: [...p.competencies, { ...first, name: ` ${first.name.toUpperCase()}` }] }
            : p,
        ),
      }),
    ).toMatchObject({ group: 'packs', code: 'name_taken' });
    expect(await published()).toEqual(before);
  });

  it('a kit with an archived competency and a live one of the same name still takes its own export; a draft job type keeps its place', async () => {
    // The kit's history: a competency archived, then added again under the same name with a reason.
    const start = await editor.getEditor();
    const kit = start.published.packs.find(
      (p) => p.state === 'published' && p.competencies.some((c) => c.state === 'published'),
    );
    const old = kit?.competencies.find((c) => c.state === 'published');
    const [first] = start.published.jobTypes.filter((t) => t.state === 'published');
    if (!kit || !old || !first) throw new Error('the catalogue has a published kit, competency and job type');
    await editor.live.setEntryState(PIA, {
      version: start.published.version,
      revision: 0,
      entry: 'competency',
      packKey: kit.key,
      position: old.position,
      to: 'archived',
      reason: 'Replaced by a clearer definition',
    });
    await editor.live.saveDraftCompetency(PIA, {
      version: start.published.version + 1,
      revision: 0,
      packKey: kit.key,
      position: null,
      name: old.name,
      meaning: 'The same competency, defined again after a review.',
      evidence: 'Synthetic evidence for the second definition',
      levels: LEVELS,
      indicators: [],
      negativeIndicators: [],
      appliesTo: [...old.appliesTo],
      core: [],
      levelNeeded: 3,
      duplicateReason: 'The archived one is kept for history',
    });
    // A draft job type placed first, not last.
    await editor.live.saveDraftJobType(PIA, {
      version: start.published.version + 2,
      revision: 0,
      adding: true,
      key: 'night_operations',
      label: 'Night operations',
      evidence: 'Shift handovers and incident records',
      competencies: first.defaults.map((d) => ({ ...d })),
      position: 0,
      draft: true,
    });

    const before = await published();
    const file = await exported();
    expect(await editor.live.previewCatalogueImport(PIA, { version: before.version, file })).toEqual([]);
    const changes = await editor.live.previewCatalogueImport(PIA, {
      version: before.version,
      file: {
        ...file,
        jobTypes: file.jobTypes.map((t) =>
          t.key === 'night_operations' ? { ...t, evidence: `${t.evidence}, by shift` } : t,
        ),
        packs: file.packs.map((p) =>
          p.key === kit.key
            ? {
                ...p,
                competencies: p.competencies.map((c) =>
                  c.name === old.name && c.state !== 'archived' ? { ...c, evidence: `${c.evidence}, reviewed` } : c,
                ),
              }
            : p,
        ),
      },
    });
    // A competency another environment has archived arrives archived (so a skill of the file that links to it fits),
    // once: importing the same file again adds nothing. Alone it is not a change, so it rides with a job type's edit.
    const arriving = {
      ...file,
      jobTypes: file.jobTypes.map((t) =>
        t.key === 'night_operations' ? { ...t, evidence: `${t.evidence}, by shift` } : t,
      ),
      packs: file.packs.map((p) =>
        p.key === kit.key
          ? {
              ...p,
              competencies: [
                ...p.competencies,
                {
                  name: 'Fax routing',
                  meaning: 'Routes inbound faxes to the right desk.',
                  evidence: 'Routing tables kept for the record',
                  levels: LEVELS,
                  indicators: [],
                  negativeIndicators: [],
                  appliesTo: [...old.appliesTo],
                  core: [],
                  levelNeeded: 3,
                  state: 'archived' as const,
                },
              ],
            }
          : p,
      ),
    };
    await editor.live.importCatalogue(PIA, { version: before.version, revision: 0, reason: REASON, file: arriving });
    const arrived = await published();
    expect(
      arrived.packs.find((p) => p.key === kit.key)?.competencies.filter((c) => c.name === 'Fax routing'),
    ).toMatchObject([{ state: 'archived' }]);
    expect(await editor.live.previewCatalogueImport(PIA, { version: arrived.version, file: arriving })).toEqual([]);
    // The live competency is the one edited, the archived one is left alone, and the job type does not move.
    expect(changes.map((c) => [c.group, c.kind, c.fields.map((f) => f.field)])).toEqual(
      expect.arrayContaining([
        ['jobTypes', 'edited', ['evidence']],
        ['competencies', 'edited', ['evidence']],
      ]),
    );
    expect(changes).toHaveLength(2);
  });

  it('a file from a catalogue that has moved on is refused as stale', async () => {
    const { version } = await published();
    await expect(
      editor.live.previewCatalogueImport(PIA, { version: version - 1, file: await exported() }),
    ).rejects.toMatchObject({ code: 'stale' });
  });
});
