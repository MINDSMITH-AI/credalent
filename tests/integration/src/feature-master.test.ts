import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { FeatureError, type Feature, type FeatureFields, type FeatureMasterContract } from '@credalent/billing';
import { createFeatureMaster } from '@credalent/billing/composition';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P5-039: the feature master against real PostgreSQL as the non-owner aivera_app role. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let master: FeatureMasterContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const transcripts: Feature = {
  key: 'interviews.transcripts',
  label: 'Interview transcripts',
  group: 'interviews',
  type: 'on_off',
  routes: ['/interviews/:id'],
};
const add = (feature: Feature, reason = 'New paid feature') => master.addFeature({ operatorId: PIA, reason, feature });
const platformLog = () =>
  admin.execute<{ action: string; actor_id: string; note: string | null; before: unknown; after: unknown }>(
    sql`select action, actor_id, note, before, after from audit.platform_entry where action like 'feature.%' order by occurred_at`,
  );
const count = async () =>
  (await admin.execute<{ n: number }>(sql`select count(*)::int as n from billing.feature`))[0]?.n;
const code = async (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error as FeatureError).code,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  master = createFeatureMaster(app, createAudit(app));
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature master (AIV-P5-039)', () => {
  it('is seeded: 17 features in 7 groups, 2 add-ons, 30 routes (AIV-P2-176 added intake, AIV-P5-070 the connector)', async () => {
    const features = await master.list();
    expect(features).toHaveLength(17);
    expect(new Set(features.map((f) => f.group)).size).toBe(7);
    expect(features.filter((f) => ['addon', 'on_off_addon'].includes(f.type)).map((f) => f.key)).toEqual([
      'interviews.live',
      'lang.arabic',
    ]);
    expect(features.flatMap((f) => f.routes)).toHaveLength(30);
    expect(features[0]).toEqual({
      key: 'core.members',
      label: 'Members',
      group: 'core',
      type: 'limit',
      routes: ['/settings/people'],
    });
    expect(features.find((f) => f.key === 'evidence.checks')).toMatchObject({
      type: 'monthly_quota',
      routes: ['/jobs/:id/evidence', 'POST /api/evidence/check'],
    });
    // AIV-P2-176: the intake group follows Core; `api.access` is the inbound API's switch and is unchanged.
    expect(features.slice(2, 5)).toEqual([
      {
        key: 'intake.email',
        label: 'Email address per job',
        group: 'intake',
        type: 'on_off',
        routes: ['/jobs/:id/import', 'POST /api/inbound-email'],
      },
      {
        key: 'intake.outlook',
        label: 'Outlook folder',
        group: 'intake',
        type: 'on_off',
        routes: ['/settings/integrations', '/jobs/:id/import', 'Outlook folder import (worker)'],
      },
      {
        key: 'intake.cvs',
        label: 'CVs read',
        group: 'intake',
        type: 'monthly_quota',
        routes: ['/jobs/:id/import', 'POST /api/inbound-email', 'POST /api/v1/jobs/:jobId/applications'],
      },
    ]);
    expect(features.find((f) => f.key === 'api.access')).toEqual({
      key: 'api.access',
      label: 'API access',
      group: 'platform',
      type: 'on_off',
      routes: ['/settings/api', '/api/*'],
    });
    // The owner's UAE-only decision (11 Dec 2026, #1387): no data location feature, and "Members" not "Recruiter seats".
    expect(features.map((f) => f.key)).not.toContain('data.location');
    expect(JSON.stringify(features)).not.toMatch(/Recruiter seats|Open jobs/);
  });

  it('adds a feature at the end of its group, audited with the actor, the reason and the new values', async () => {
    await add(transcripts);
    const keys = (await master.list()).map((f) => f.key);
    expect(keys[keys.indexOf('lang.arabic') + 1]).toBe('interviews.transcripts');
    expect((await master.list()).find((f) => f.key === transcripts.key)).toEqual(transcripts);
    expect((await platformLog()).at(-1)).toEqual({
      action: 'feature.added',
      actor_id: PIA,
      note: 'New paid feature',
      before: null,
      after: {
        featureKey: 'interviews.transcripts',
        featureLabel: 'Interview transcripts',
        featureGroup: 'interviews',
        featureType: 'on_off',
        featureRoutes: '/interviews/:id',
      },
    });
  });

  it('saves nothing when the audit write fails', async () => {
    const failing = createFeatureMaster(app, { recordPlatform: () => Promise.reject(new Error('audit down')) });
    const before = await count();
    await expect(
      failing.addFeature({ operatorId: PIA, reason: 'Synthetic test', feature: { ...transcripts, key: 'x.y' } }),
    ).rejects.toThrow('audit down');
    expect(await count()).toBe(before);
  });

  // SAFETY: mutation check: moved recordPlatform before the insert in addFeature -> this test failed (the row was not there yet)
  it('writes the audit entry last: the new row is already in the transaction when it is recorded', async () => {
    let rowThere: number | undefined;
    const spy = createFeatureMaster(app, {
      recordPlatform: async (_entry, tx) => {
        const rows = await tx?.execute<{ n: number }>(
          sql`select count(*)::int as n from billing.feature where key = 'x.y'`,
        );
        rowThere = rows?.[0]?.n;
      },
    });
    await spy.addFeature({ operatorId: PIA, reason: 'Synthetic test', feature: { ...transcripts, key: 'x.y' } });
    expect(rowThere).toBe(1);
  });

  it.each([
    ['the key already in the master', { ...transcripts, key: 'core.members' }, 'key_taken'],
    ['a key in the wrong form', { ...transcripts, key: 'Core Seats' }, 'key_invalid'],
    ['no type', { ...transcripts, key: 'a.b', type: '' as never }, 'type_invalid'],
    ['no routes', { ...transcripts, key: 'a.b', routes: [' '] }, 'routes_required'],
  ])('refuses %s and saves nothing', async (_name, feature, expected) => {
    const before = await count();
    expect(await code(add(feature))).toBe(expected);
    expect(await count()).toBe(before);
  });

  it('refuses a feature without a reason', async () => {
    expect(await code(add({ ...transcripts, key: 'a.b' }, '  '))).toBe('reason_required');
  });

  it('renames a feature: the label changes, the key does not, and before and after are audited', async () => {
    await master.editFeature({
      operatorId: PIA,
      reason: 'One name per thing',
      key: 'core.jobs',
      fields: { label: 'Live jobs', group: 'core', type: 'limit', routes: ['/jobs', '/jobs/new', '/jobs/:id'] },
    });
    expect((await master.list()).find((f) => f.key === 'core.jobs')).toMatchObject({
      key: 'core.jobs',
      label: 'Live jobs',
      routes: ['/jobs', '/jobs/new', '/jobs/:id'],
    });
    expect((await platformLog()).at(-1)).toMatchObject({
      action: 'feature.edited',
      note: 'One name per thing',
      before: { featureKey: 'core.jobs', featureRoutes: '/jobs /jobs/new' },
      after: { featureKey: 'core.jobs', featureRoutes: '/jobs /jobs/new /jobs/:id' },
    });
  });

  it("renames an intake feature and keeps the operator's label when the seed statement runs again", async () => {
    const cvs = (await master.list()).find((f) => f.key === 'intake.cvs') as Feature;
    const { key, ...fields } = cvs;
    await master.editFeature({
      operatorId: PIA,
      reason: 'Say how often',
      key,
      fields: { ...fields, label: 'CVs read each month' },
    });
    const seed = readFileSync(
      join(dbCli, '..', '..', '..', '..', 'modules/billing/src/infrastructure/migrations/0011_intake_feature_seed.sql'),
      'utf8',
    );
    const before = await count();
    await admin.$client.unsafe(seed);
    expect(await count()).toBe(before);
    expect((await master.list()).find((f) => f.key === 'intake.cvs')?.label).toBe('CVs read each month');
  });

  it('refuses an edit that changes nothing, and one for a key that is not in the master', async () => {
    const same: FeatureFields = { label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] };
    expect(
      await code(master.editFeature({ operatorId: PIA, reason: 'Synthetic test', key: 'core.members', fields: same })),
    ).toBe('unchanged');
    expect(
      await code(master.editFeature({ operatorId: PIA, reason: 'Synthetic test', key: 'no.such', fields: same })),
    ).toBe('not_found');
  });

  // SAFETY: mutation check: granted UPDATE on the key column in grants.sql -> this test failed (the key changed)
  it('the database refuses to change a key or to delete a feature, even with a hand-written statement', async () => {
    await expect(
      app.execute(sql`update billing.feature set key = 'core.people' where key = 'core.members'`),
    ).rejects.toThrow(/42501/);
    await expect(app.execute(sql`delete from billing.feature where key = 'core.members'`)).rejects.toThrow(/42501/);
    expect((await master.list()).map((f) => f.key)).toContain('core.members');
  });
});
