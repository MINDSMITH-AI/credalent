import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RELEASED_TEMPLATE_VERSIONS } from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import type { ModelChangesContract } from '@credalent/ops';
import { createModelChanges } from '@credalent/ops/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

// AIV-P5-073: the scoring model change log on real PostgreSQL as the non-owner aivera_app role. Synthetic.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const entry = (version: string, releasedOn: string, sentence: string) => ({
  version,
  releasedOn,
  sentence,
  templateVersions: [RELEASED_TEMPLATE_VERSIONS[0] ?? ''],
});
const NOV = entry('2026.11', '2026-11-04', 'The authorship check now ignores automated commits.');
const OCT = entry('2026.10', '2026-10-07', 'Claims with a matching reference now count as Supporting, not Claim.');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let changes: ModelChangesContract;
const now = () => new Date('2026-12-09T09:00:00.000Z');

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const audited = () =>
  admin.execute<{ action: string; actor_id: string; note: string | null; before: unknown; after: unknown }>(
    sql`select action, actor_id, note, before, after from audit.platform_entry order by occurred_at, action`,
  );
const denied = (query: Promise<unknown>) => expect(query).rejects.toMatchObject({ code: '42501' });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  changes = createModelChanges(app, createAudit(app, now), now);
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  await admin.execute(sql`truncate ops.model_change_log`);
});

it('lists newest first, audits an addition and a correction, and keeps the earlier sentence', async () => {
  await changes.add(OCT, PIA);
  await changes.add(NOV, PIA);
  expect((await changes.list()).map((c) => c.version)).toEqual(['2026.11', '2026.10']);
  await expect(changes.add(NOV, PIA)).rejects.toMatchObject({ code: 'version_taken' });
  await expect(changes.preview(NOV)).rejects.toMatchObject({ code: 'version_taken' });

  const [newest] = await changes.list();
  await changes.correct(newest?.id ?? '', { sentence: 'Automated commits are ignored.', reason: 'Plainer words' }, PIA);
  expect((await changes.list())[0]?.sentence).toBe('Automated commits are ignored.');
  const entries = await audited();
  expect(entries.map((e) => e.action)).toEqual(['model_change.added', 'model_change.added', 'model_change.corrected']);
  expect(entries[2]).toMatchObject({
    actor_id: PIA,
    note: 'Plainer words',
    before: { modelVersion: '2026.11', modelSentence: NOV.sentence },
    after: { modelVersion: '2026.11', modelSentence: 'Automated commits are ignored.' },
  });
});

// SAFETY: mutation check: removed the UPDATE, DELETE revoke from modules/ops grants.sql -> this test failed
it('the app may neither delete an entry nor rewrite anything but its sentence', async () => {
  await changes.add(NOV, PIA);
  await denied(app.execute(sql`delete from ops.model_change_log`));
  await denied(app.execute(sql`update ops.model_change_log set version = '2026.09'`));
});

it('a failed audit write saves no entry', async () => {
  const broken = createModelChanges(
    app,
    {
      recordPlatform: async () => {
        throw new Error('audit down');
      },
    },
    now,
  );
  await expect(broken.add(NOV, PIA)).rejects.toThrow('audit down');
  expect(await changes.list()).toEqual([]);

  await changes.add(NOV, PIA);
  const [stored] = await changes.list();
  await expect(
    broken.correct(stored?.id ?? '', { sentence: 'Other words.', reason: 'Plainer words' }, PIA),
  ).rejects.toThrow('audit down');
  expect((await changes.list())[0]?.sentence).toBe(NOV.sentence);
});
