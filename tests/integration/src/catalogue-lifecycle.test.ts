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
  competencyUseKey,
  mergeUse,
  packForJobType,
  type CatalogueEditor,
  type DraftCompetencyInput,
  type EntryState,
} from '@credalent/jobs';
import { createCatalogueEditor, createCatalogueUsage } from '@credalent/jobs/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-555: the lifecycle of a master data definition, duplicate warnings and where definitions are used, on real
// PostgreSQL through the jobs contract as server/operator.ts calls it. Synthetic operators and text only.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const NOW = new Date('2026-12-16T09:00:00.000Z');
const REASON = 'Replaced by a clearer definition';
const PACK = 'payments_fintech';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let editor: CatalogueEditor;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const published = async () => (await editor.getEditor()).published;
const outcome = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) => (error instanceof CatalogueError ? error.code : Promise.reject(error)),
  );
const competencyInput = (version: number, name: string, extra: Partial<DraftCompetencyInput> = {}) => ({
  version,
  revision: 0,
  packKey: PACK,
  position: null,
  name,
  meaning: 'Sends one request at a time and says what changed.',
  evidence: 'A merged change with its review thread.',
  levels: {
    1: 'Follows a recipe.',
    2: 'Works alone with guidance',
    3: 'Works alone.',
    4: 'Leads the hard cases',
    5: 'Teaches others.',
  },
  indicators: [],
  negativeIndicators: [],
  appliesTo: ['software_engineering'],
  core: [],
  levelNeeded: 2 as const,
  ...extra,
});
const addCompetency = async (name: string, extra: Partial<DraftCompetencyInput> = {}) => {
  await editor.live.saveDraftCompetency(PIA, competencyInput((await published()).version, name, extra));
  const found = (await published()).packs.find((p) => p.key === PACK)?.competencies.find((c) => c.name === name);
  if (!found) throw new Error('competency not saved');
  return found;
};
const move = async (position: number, to: EntryState, reason = REASON) =>
  editor.live.setEntryState(PIA, {
    version: (await published()).version,
    revision: 0,
    entry: 'competency',
    packKey: PACK,
    position,
    to,
    reason,
  });
const stateOf = async (position: number) =>
  (await published()).packs.find((p) => p.key === PACK)?.competencies.find((c) => c.position === position)?.state;
const entries = async () => (await audit.listPlatformEntries({})).entries;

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
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Scenario Outline: A definition moves through its lifecycle', () => {
  it.each([
    ['draft', 'published'],
    ['published', 'deprecated'],
    ['deprecated', 'archived'],
  ] as const)('%s to %s: a new version, and an audit entry with the operator and the reason', async (from, to) => {
    const name = `Lifecycle ${from}`;
    const entry = await addCompetency(name, from === 'draft' ? { draft: true } : {});
    // Walk to the starting state through the allowed moves.
    if (from === 'deprecated') await move(entry.position, 'deprecated');
    expect(await stateOf(entry.position)).toBe(from === 'draft' ? 'draft' : from);
    const before = (await published()).version;

    await move(entry.position, to);

    const after = await published();
    expect(after.version).toBe(before + 1);
    expect(after.reason).toBe(REASON);
    expect(await stateOf(entry.position)).toBe(to);
    const [publishedEntry, changedEntry] = await entries();
    expect(publishedEntry).toMatchObject({ action: 'catalogue.published', actorId: PIA, note: REASON });
    expect(changedEntry).toMatchObject({
      action: 'catalogue.entry_edited',
      actorId: PIA,
      note: REASON,
      after: { fromState: from, toState: to },
    });
  });

  // SAFETY: mutation check: removed the `canMoveEntry` check from setEntryState -> this test failed (an archived entry came back)
  it('refuses a move the lifecycle does not allow, changing nothing', async () => {
    const entry = await addCompetency('Lifecycle refused');
    await move(entry.position, 'archived');
    const version = (await published()).version;
    expect(await outcome(move(entry.position, 'published'))).toBe('bad_state');
    expect(await outcome(move(entry.position, 'deprecated'))).toBe('bad_state');
    expect((await published()).version).toBe(version);
    const live = await addCompetency('Lifecycle refused too');
    expect(await outcome(move(live.position, 'draft'))).toBe('bad_state');
  });

  it('needs a reason of at least ten characters', async () => {
    const entry = await addCompetency('Lifecycle reason');
    await expect(move(entry.position, 'deprecated', 'too short')).rejects.toThrow();
    expect(await stateOf(entry.position)).toBe('published');
  });
});

describe('Scenario: Drafts, deprecated and archived entries are offered as the lifecycle says', () => {
  it('a draft and an archived competency are not suggested; a deprecated one still is, flagged', async () => {
    const draft = await addCompetency('Offered draft', { draft: true });
    const deprecated = await addCompetency('Offered deprecated');
    const archived = await addCompetency('Offered archived');
    await move(deprecated.position, 'deprecated');
    await move(archived.position, 'archived');
    const view = packForJobType(await published(), PACK, 'software_engineering');
    const suggested = [...(view?.core ?? []), ...(view?.more ?? [])];
    expect(suggested.map((c) => c.name)).not.toContain(draft.name);
    expect(suggested.map((c) => c.name)).not.toContain(archived.name);
    expect(suggested.find((c) => c.name === deprecated.name)).toMatchObject({ state: 'deprecated' });
    // A deprecated entry still reads as before: the published version keeps it whole.
    expect(
      (await published()).packs
        .find((p) => p.key === PACK)
        ?.competencies.find((c) => c.position === deprecated.position),
    ).toMatchObject({ name: deprecated.name, evidence: deprecated.evidence });
  });
});

describe('Scenario: Duplicate warning', () => {
  it('warns "Looks like" the existing definition, and goes on only with a reason', async () => {
    await addCompetency('Prompt engineering');
    const version = (await published()).version;
    const duplicate = (extra: Partial<DraftCompetencyInput> = {}) =>
      editor.live.saveDraftCompetency(PIA, competencyInput(version, 'Prompt Engineering ', extra));
    const refused = await duplicate().catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CatalogueError);
    expect(refused).toMatchObject({
      code: 'duplicate',
      field: 'name',
      duplicateOf: 'Prompt engineering',
      duplicateIn: PACK,
    });
    expect((await published()).version).toBe(version);
    // Within one kit the same name is never taken twice: skill links name a kit competency by its kit and name (AIV-P1-686).
    expect(await outcome(duplicate({ duplicateReason: 'A separate skill for hiring assistants' }))).toBe('name_taken');
    await duplicate({ duplicateReason: 'A separate skill for hiring assistants', packKey: 'telecom' });
    expect((await published()).version).toBe(version + 1);
    expect((await entries())[1]).toMatchObject({
      action: 'catalogue.entry_added',
      note: 'A separate skill for hiring assistants',
    });
  });

  it('does not warn when an entry is saved under its own name', async () => {
    const entry = await addCompetency('Own name unchanged');
    const version = (await published()).version;
    await editor.live.saveDraftCompetency(PIA, {
      ...competencyInput(version, entry.name, { evidence: 'Changed evidence text.' }),
      position: entry.position,
    });
    expect((await published()).version).toBe(version + 1);
  });
});

const seedJob = async (w: string, n: number, jobType: string, packed: string[]) => {
  const job = `0190d4a2-0000-7000-8000-0000000c${w.slice(-2)}${String(n).padStart(2, '0')}`;
  const rubric = `0190d4a2-0000-7000-8000-0000000d${w.slice(-2)}${String(n).padStart(2, '0')}`;
  await app.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${w}, true), set_config('app.job_scope', 'all', true)`);
    await tx.execute(sql`insert into jobs.job (id, workspace_id, title, job_type, description, stage, published,
      synthetic, created_by, created_at)
      values (${job}, ${w}, ${`Secret title ${n}`}, ${jobType}, 'Synthetic demo job.', 'defining_rubric', false, true, ${w}, now())`);
    await tx.execute(sql`insert into jobs.rubric_version (id, workspace_id, job_id, version, status, success_statement,
      created_by, created_at) values (${rubric}, ${w}, ${job}, 1, 'draft', 'Synthetic.', ${w}, now())`);
    for (const [position, name] of packed.entries())
      await tx.execute(sql`insert into jobs.competency (id, workspace_id, rubric_version_id, name, evidence_expected,
        weight_percent, level_needed, type, origin, pack_key, pack_version, position)
        values (${`0190d4a2-0000-7000-8000-0000000e${w.slice(-2)}${n}${position}`}, ${w}, ${rubric}, ${name},
        'Synthetic.', ${100 / packed.length}, 3, 'desirable', 'domain_pack', ${PACK}, 1, ${position})`);
  });
};

describe('Scenario: Usage shows counts, not names', () => {
  const WS = ['0190d4a2-0000-7000-8000-00000000b001', '0190d4a2-0000-7000-8000-00000000b002'];
  beforeAll(async () => {
    await seedJob(WS[0] ?? '', 1, 'software_engineering', ['Ledger and double-entry accounting']);
    await seedJob(WS[0] ?? '', 2, 'software_engineering', [
      ' LEDGER and  double-entry accounting',
      'Our bespoke payroll quirks',
    ]);
    await seedJob(WS[1] ?? '', 1, 'sales', ['Ledger and double-entry accounting']);
  });

  // The repository's workspace filter is the first layer and row-level security the second: removing the filter alone
  // leaves this test green (RLS still isolates), so the name filter is the mutation-checked part (catalogue-usage.test.ts).
  it('counts jobs per workspace inside withWorkspace and adds them up, with no name, title or text', async () => {
    const reads = createCatalogueUsage(app);
    const perWorkspace = await Promise.all(WS.map((w) => reads.workspaceUse(w, [])));
    expect(perWorkspace[0]?.jobTypes).toEqual({ software_engineering: 2 });
    expect(perWorkspace[1]?.jobTypes).toEqual({ sales: 1 });
    const total = mergeUse(perWorkspace, await published());
    expect(total.jobTypes).toEqual({
      software_engineering: { workspaces: 1, jobs: 2 },
      sales: { workspaces: 1, jobs: 1 },
    });
    expect(total.packs[PACK]).toEqual({ workspaces: 2, jobs: 3 });
    expect(total.competencies[competencyUseKey(PACK, 'Ledger and double-entry accounting')]).toEqual({
      workspaces: 2,
      jobs: 3,
    });
    const text = JSON.stringify(total);
    expect(text).not.toContain('Secret title');
    expect(text).not.toContain('bespoke');
    for (const w of WS) expect(text).not.toContain(w);
  });
});

const edit = async (position: number, extra: Partial<DraftCompetencyInput>, name = 'Edited draft entry') =>
  editor.live.saveDraftCompetency(PIA, {
    ...competencyInput((await published()).version, name, { evidence: `Evidence ${Math.random()}` }),
    position,
    ...extra,
  });

describe('Scenario: Add as draft, and a draft entry published in the same save (AIV-P1-568)', () => {
  const PUBLISH_REASON = 'Ready for every workspace';

  it('"Add as draft" stores state draft with the operator, time and reason in the audit log', async () => {
    const entry = await addCompetency('Added as draft', { draft: true, reason: 'Starting this one now' });
    expect(await stateOf(entry.position)).toBe('draft');
    expect((await published()).reason).toBe('Starting this one now');
    const [publishedEntry, added] = await entries();
    expect(publishedEntry).toMatchObject({
      action: 'catalogue.published',
      actorId: PIA,
      note: 'Starting this one now',
    });
    expect(added).toMatchObject({ action: 'catalogue.entry_added', actorId: PIA });
    // Workspaces cannot see it: it is not offered as a suggestion.
    const view = packForJobType(await published(), PACK, 'software_engineering');
    expect([...(view?.core ?? []), ...(view?.more ?? [])].map((c) => c.name)).not.toContain('Added as draft');
  });

  it('saving a draft entry keeps it a draft (draft: true, or no flag); draft: false publishes it in the same save, audited', async () => {
    const entry = await addCompetency('Edited draft entry', { draft: true });
    await edit(entry.position, { draft: true });
    expect(await stateOf(entry.position)).toBe('draft');
    await edit(entry.position, {});
    expect(await stateOf(entry.position)).toBe('draft');

    const before = (await published()).version;
    await edit(entry.position, { draft: false, reason: PUBLISH_REASON });
    expect(await stateOf(entry.position)).toBe('published');
    expect((await published()).version).toBe(before + 1);
    expect((await published()).reason).toBe(PUBLISH_REASON);
    const [publishedEntry, edited] = await entries();
    expect(publishedEntry).toMatchObject({ action: 'catalogue.published', note: PUBLISH_REASON });
    expect(edited).toMatchObject({
      action: 'catalogue.entry_edited',
      actorId: PIA,
      after: { fromState: 'draft', toState: 'published' },
    });
  });

  // SAFETY: mutation check: made savedState publish a published entry too (dropped the `before?.state === 'draft'` test) -> this test failed
  it('draft: false on an entry that is not a draft changes no state and audits no move', async () => {
    const entry = await addCompetency('Published stays published');
    await move(entry.position, 'deprecated');
    await edit(entry.position, { draft: false }, 'Published stays published');
    expect(await stateOf(entry.position)).toBe('deprecated');
    expect((await entries())[1]?.after).not.toHaveProperty('fromState', 'draft');
  });
});

describe('Scenario: Change state of a region or regional hint (AIV-P1-568)', () => {
  it('moves a published region to deprecated in a new version with an audit entry', async () => {
    const before = await published();
    const region = before.regions.find((r) => r.state === 'published');
    if (!region) throw new Error('no published region');
    await editor.live.setEntryState(PIA, {
      version: before.version,
      revision: 0,
      entry: 'region',
      region: region.key,
      to: 'deprecated',
      reason: REASON,
    });
    const after = await published();
    expect(after.version).toBe(before.version + 1);
    expect(after.regions.find((r) => r.key === region.key)?.state).toBe('deprecated');
    expect((await entries())[1]).toMatchObject({ action: 'catalogue.entry_edited', actorId: PIA, note: REASON });
  });

  it('moves a regional hint along its lifecycle the same way', async () => {
    const before = await published();
    const pack = before.packs.find((p) => p.hints.some((h) => h.state === 'published'));
    const hint = pack?.hints.find((h) => h.state === 'published');
    if (!pack || !hint) throw new Error('no published hint');
    await editor.live.setEntryState(PIA, {
      version: before.version,
      revision: 0,
      entry: 'regionalHint',
      packKey: pack.key,
      region: hint.region,
      position: hint.position,
      to: 'deprecated',
      reason: REASON,
    });
    const moved = (await published()).packs
      .find((p) => p.key === pack.key)
      ?.hints.find((h) => h.region === hint.region && h.position === hint.position);
    expect(moved?.state).toBe('deprecated');
    expect((await published()).version).toBe(before.version + 1);
  });
});
