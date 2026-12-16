import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { CatalogueError, type CatalogueEditor } from '@credalent/jobs';
import { createCatalogueEditor } from '@credalent/jobs/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-136: a master data save is live at once, on real PostgreSQL through the jobs contract as server/operator.ts
// calls it. Synthetic operators and catalogue text only.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const NOW = new Date('2026-12-07T09:00:00.000Z');
const REASON = 'Archived after review';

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
const addRegion = (version: number, key: string, label: string) =>
  editor.live.saveDraftRegion(PIA, { version, revision: 0, previousKey: null, key, label });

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

describe('Feature: a master data save is live at once', () => {
  it('publishes a new version with the change, no draft left, audited last', async () => {
    const before = await published();
    await addRegion(before.version, 'eu', 'EU');
    const { published: after, draft } = await editor.getEditor();
    expect(draft).toBeNull();
    expect(after.version).toBe(before.version + 1);
    expect(after.regions.map((r) => r.key)).toContain('eu');
    const [entry] = (await audit.listPlatformEntries({})).entries;
    expect(entry).toMatchObject({
      action: 'catalogue.published',
      actorId: PIA,
      note: 'Saved in master data',
      after: { catalogueVersion: before.version + 1 },
    });
  });

  it('refuses a save made on an older page, changing nothing', async () => {
    const { version } = await published();
    expect(await outcome(addRegion(version - 1, 'gcc', 'GCC'))).toBe('stale');
    expect((await published()).version).toBe(version);
  });

  // SAFETY: mutation check: removed the `published.version !== input.version` check in catalogue-live.ts -> this test failed; so did removing `lockCatalogue` (a unique violation)
  it('of two saves from the same page, one wins and the other is stale', async () => {
    const { version } = await published();
    const results = await Promise.all([
      outcome(addRegion(version, 'oman', 'Oman')),
      outcome(addRegion(version, 'qatar', 'Qatar')),
    ]);
    expect(results.toSorted()).toEqual(['ok', 'stale']);
  });

  // SAFETY: mutation check: removed `assertFairRegion(input)` from saveDraftRegion -> this test failed (ok)
  it('keeps the fairness check: a refused save publishes nothing', async () => {
    const { version } = await published();
    expect(await outcome(addRegion(version, 'uae_r', 'UAE residents'))).toBe('fairness_region');
    const view = await editor.getEditor();
    expect([view.published.version, view.draft]).toEqual([version, null]);
  });

  it('archiving is soft: the entry stays, marked archived, even one just added', async () => {
    const { version } = await published();
    await editor.live.setEntryState(PIA, {
      version,
      revision: 0,
      entry: 'region',
      region: 'eu',
      to: 'archived',
      reason: REASON,
    });
    expect((await published()).regions.find((r) => r.key === 'eu')).toMatchObject({ state: 'archived' });
  });

  it('a save that changes nothing adds no version', async () => {
    const before = await published();
    const [ksa] = before.regions.filter((r) => r.key === 'ksa');
    if (!ksa) throw new Error('no ksa');
    const same = { version: before.version, revision: 0, previousKey: 'ksa', key: 'ksa', label: ksa.label.en };
    expect(await outcome(editor.live.saveDraftRegion(PIA, same))).toBe('no_changes');
    expect((await published()).version).toBe(before.version);
  });

  // Jobs and rubrics resolve a stored key against the published version, so a deleted entry must stay in it, whole.
  it('a deleted pack and job type keep their labels and entries for the jobs that use them', async () => {
    const before = await published();
    const pack = before.packs[0];
    await editor.live.setEntryState(PIA, {
      version: before.version,
      revision: 0,
      entry: 'pack',
      packKey: pack?.key ?? '',
      to: 'archived',
      reason: REASON,
    });
    await editor.live.setEntryState(PIA, {
      version: before.version + 1,
      revision: 0,
      entry: 'jobType',
      jobTypeKey: 'technical_writing_support',
      to: 'archived',
      reason: REASON,
    });
    const after = await published();
    expect(after.packs.find((p) => p.key === pack?.key)).toEqual({ ...pack, state: 'archived' });
    expect(after.jobTypes.find((j) => j.key === 'technical_writing_support')).toMatchObject({ state: 'archived' });
  });

  it('drops a draft left from before, never publishing its changes', async () => {
    await editor.openDraft(PIA);
    const { draft } = await editor.getEditor();
    if (!draft) throw new Error('no draft');
    await editor.saveDraftRegion(PIA, {
      version: draft.version,
      revision: draft.revision,
      previousKey: null,
      key: 'bahrain',
      label: 'Bahrain',
    });
    // The eval still targets the live version while the leftover draft exists.
    const live = (await published()).version;
    await editor.requestEval(PIA, { version: live, revision: 0 });
    expect(await editor.getLiveEval()).toEqual({ status: 'running', requestedAt: NOW });
    await admin.execute(sql`update jobs.catalogue_eval_run set status = 'error', finished_at = ${NOW.toISOString()}`);
    await addRegion(live, 'kuwait', 'Kuwait');
    const discarded = (await audit.listPlatformEntries({})).entries.find(
      (e) => e.action === 'catalogue.draft_discarded',
    );
    expect(discarded).toMatchObject({ actorId: PIA, after: { catalogueVersion: live + 1 } });
    const keys = (await published()).regions.map((r) => r.key);
    expect(keys).toContain('kuwait');
    expect(keys).not.toContain('bahrain');
  });

  it('the eval can run on the live version as a check', async () => {
    const { version } = await published();
    await editor.requestEval(PIA, { version, revision: 0 });
    expect(await editor.getLiveEval()).toEqual({ status: 'running', requestedAt: NOW });
  });
});
