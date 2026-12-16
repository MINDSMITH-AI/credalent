import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { CatalogueError, roleLabel, type CatalogueEditor, type CatalogueReads } from '@credalent/jobs';
import { createCatalogueEditor, createCatalogueReads } from '@credalent/jobs/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-556: job families and their roles in master data, on real PostgreSQL through the jobs contract as
// server/operator.ts calls it. Each save is live: a new published version, audited with the operator. Synthetic text only.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const NOW = new Date('2026-12-16T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let editor: CatalogueEditor;
let reads: CatalogueReads;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const base = async () => ({ version: (await editor.getEditor()).published.version, revision: 0 });
const outcome = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) => (error instanceof CatalogueError ? error.code : Promise.reject(error)),
  );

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

describe('Scenario: A role belongs to a family', () => {
  it('an operator adds "AI and LLM engineering" and places a role in it; recruiters read "Family · Role"', async () => {
    await editor.live.saveDraftFamily(PIA, { ...(await base()), adding: true, key: 'applied_ai', label: 'Applied AI' });
    await editor.live.saveDraftRoleFamily(PIA, {
      ...(await base()),
      jobTypeKey: 'ai_llm_engineering',
      family: 'applied_ai',
    });
    const catalogue = await reads.getPublishedCatalogue();
    expect(catalogue.families.map((f) => f.key)).toContain('applied_ai');
    expect(roleLabel(catalogue, 'ai_llm_engineering')).toBe('Applied AI · AI and LLM engineering');
    const [published, moved] = (await audit.listPlatformEntries({})).entries;
    expect(published).toMatchObject({ action: 'catalogue.published', actorId: PIA });
    expect(moved).toMatchObject({
      action: 'catalogue.entry_edited',
      actorId: PIA,
      after: { entry: 'jobType', jobTypeKey: 'ai_llm_engineering', family: 'applied_ai' },
    });
  });

  it('renames a family, keeping its key; a key already held is refused', async () => {
    await editor.live.saveDraftFamily(PIA, {
      ...(await base()),
      adding: false,
      key: 'applied_ai',
      label: 'AI and LLM engineering applied',
    });
    expect((await reads.getPublishedCatalogue()).families.find((f) => f.key === 'applied_ai')?.label.en).toBe(
      'AI and LLM engineering applied',
    );
    expect(
      await outcome(
        editor.live.saveDraftFamily(PIA, { ...(await base()), adding: true, key: 'applied_ai', label: 'Other' }),
      ),
    ).toBe('key_taken');
  });

  it('warns that a new family reads like an existing one until the operator gives a reason', async () => {
    const input = { adding: true, key: 'sales_again', label: 'sales' };
    expect(await outcome(editor.live.saveDraftFamily(PIA, { ...(await base()), ...input }))).toBe('duplicate');
    await editor.live.saveDraftFamily(PIA, {
      ...(await base()),
      ...input,
      duplicateReason: 'Field sales is its own family here',
    });
    expect((await reads.getPublishedCatalogue()).families.some((f) => f.key === 'sales_again')).toBe(true);
  });

  // SAFETY: mutation check: removed the `!isOffered(family)` refusal from saveDraftRoleFamily -> this test failed (the role moved into the archived family)
  it('moves a family through its lifecycle with a reason; no role moves into an archived or unknown family', async () => {
    await editor.live.setEntryState(PIA, {
      ...(await base()),
      entry: 'family',
      family: 'sales_again',
      to: 'archived',
      reason: 'Merged back into Sales',
    });
    expect((await reads.getPublishedCatalogue()).families.find((f) => f.key === 'sales_again')?.state).toBe('archived');
    for (const family of ['sales_again', 'no_such_family'])
      expect(
        await outcome(editor.live.saveDraftRoleFamily(PIA, { ...(await base()), jobTypeKey: 'sales', family })),
      ).toBe('family');
    expect((await reads.getPublishedCatalogue()).jobTypes.find((t) => t.key === 'sales')?.family).toBe('sales_family');
  });

  it('a pinned catalogue version keeps the family its roles were published with', async () => {
    const [v1] = await admin.execute<{ family: string }>(
      sql`select family from jobs.catalogue_job_type where version = 1 and key = 'ai_llm_engineering'`,
    );
    expect(v1?.family).toBe('ai_llm');
  });
});
