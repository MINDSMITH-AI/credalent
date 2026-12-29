import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  FeatureError,
  PlanError,
  type FeatureFields,
  type PlanContract,
  type PlanFeatures,
  type PlanFields,
} from '@credalent/billing';
import { createFeatureMaster, createPlans } from '@credalent/billing/composition';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P5-027: plans against real PostgreSQL as the non-owner aivera_app role. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let plans: PlanContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
// Every feature of the seeded master except the plan's own Members and Live jobs, as a Team plan would set them.
const teamFeatures: PlanFeatures = {
  'intake.email': { kind: 'on' },
  'intake.outlook': { kind: 'off' },
  'intake.cvs': { kind: 'number', value: 200 },
  'evidence.checks': { kind: 'number', value: 500 },
  'evidence.authorship': { kind: 'on' },
  'interviews.calendar': { kind: 'on' },
  'interviews.live': { kind: 'addon', price: aed(30_000) },
  'lang.arabic': { kind: 'addon', price: aed(40_000) },
  'brand.workspace': { kind: 'on' },
  'packs.client': { kind: 'off' },
  'brand.domain': { kind: 'off' },
  'auth.sso': { kind: 'off' },
  'export.audit': { kind: 'off' },
  'api.access': { kind: 'off' },
  'api.connector': { kind: 'off' },
};
const graduates: PlanFields = {
  audience: 'candidate',
  name: 'Plus for graduates',
  description: 'Plus at a lower price for your first year after graduating.',
  pricing: 'list',
  price: aed(2900),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'included',
  trialDays: null,
  membersIncluded: null,
  liveJobs: null,
  extraMember: null,
  eligibility: 'verified_university_email',
  endsAfterMonths: 12,
  onSaleFrom: null,
  visibility: 'public',
  features: {},
};
const enterprise: PlanFields = {
  audience: 'workspace',
  name: 'Enterprise',
  description: 'Large employers with their own terms.',
  pricing: 'list',
  price: aed(0),
  yearlyPrice: aed(0),
  period: 'monthly_and_yearly',
  vat: 'excluded',
  trialDays: 0,
  membersIncluded: 100,
  liveJobs: 100,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'private',
  features: teamFeatures,
};
const create = (fields: PlanFields) => plans.createPlan({ operatorId: PIA, fields });
const idOf = async (name: string) => (await plans.list()).find((p) => p.name === name)?.id ?? '';
const platformLog = () =>
  admin.execute<{
    action: string;
    actor_id: string;
    note: string | null;
    subject_type: string | null;
    subject_id: string | null;
    occurred_at: Date;
    before: unknown;
    after: unknown;
  }>(
    sql`select action, actor_id, note, subject_type, subject_id, occurred_at, before, after
        from audit.platform_entry where action like 'plan.%' order by occurred_at`,
  );
// A hand-written insert as the app role, so the database's own checks are what refuse it.
const insertPlan = (currency: string, price: number) =>
  app.execute(sql`insert into billing.plan (id, audience, name, description, price_amount_minor, currency, period,
    vat, eligibility, visibility, status, created_at, updated_at)
    values (gen_random_uuid(), 'candidate', 'x', 'x', ${price}, ${currency}, 'monthly', 'included',
    'anyone', 'public', 'draft', now(), now())`);
// Hand-written inserts of a workspace and a candidate plan with one field to vary.
const insertWorkspace = (name: string, trial: number, members: number) =>
  app.execute(sql`insert into billing.plan (id, audience, name, description, price_amount_minor, currency, period,
      vat, trial_days, members_included, live_jobs, visibility, status, created_at, updated_at)
      values (gen_random_uuid(), 'workspace', ${name}, 'x', 100, 'AED', 'monthly', 'excluded', ${trial}, ${members},
      5, 'public', 'draft', now(), now())`);
const insertCandidate = (endsAfter: number) =>
  app.execute(sql`insert into billing.plan (id, audience, name, description, price_amount_minor, currency, period,
      vat, eligibility, ends_after_months, visibility, status, created_at, updated_at)
      values (gen_random_uuid(), 'candidate', 'x', 'x', 100, 'AED', 'monthly', 'included', 'anyone', ${endsAfter},
      'public', 'draft', now(), now())`);
const code = async (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error as PlanError).code,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  plans = createPlans(app, createAudit(app));
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

// A hand-written insert as the app role, so the database's own checks are what refuse it.
const put = (
  planId: string,
  key: string,
  kind: string,
  value: number | null,
  price: number | null,
  currency: string | null,
) =>
  app.execute(sql`insert into billing.plan_feature (plan_id, feature_key, kind, number_value,
    addon_price_amount_minor, addon_currency) values (${planId}, ${key}, ${kind}, ${value}, ${price}, ${currency})`);

describe('Plans (AIV-P5-027)', () => {
  it('starts with no plan: nothing is seeded as a real price', async () => {
    expect(await plans.list()).toEqual([]);
  });

  it('saves a candidate plan as a draft, stores the price exactly, and audits the operator, plan and time', async () => {
    const id = await create(graduates);
    const [stored] = await plans.list();
    expect(stored).toMatchObject({ id, status: 'draft', price: { amountMinor: 2900, currency: 'AED' } });
    const [raw] = await admin.execute<{ price_amount_minor: number; currency: string; status: string }>(
      sql`select price_amount_minor, currency, status from billing.plan where id = ${id}`,
    );
    expect(raw).toEqual({ price_amount_minor: 2900, currency: 'AED', status: 'draft' });
    const [entry] = await platformLog();
    expect(entry).toMatchObject({
      action: 'plan.created',
      actor_id: PIA,
      subject_type: 'plan',
      subject_id: id,
      after: { planPriceMinor: 2900, planCurrency: 'AED', planStatus: 'draft' },
    });
    expect(Date.parse(String(entry?.occurred_at))).not.toBeNaN();
  });

  it('saves a private workspace plan; it lists as private and is not on sale', async () => {
    const id = await create(enterprise);
    expect((await plans.list()).find((p) => p.id === id)).toMatchObject({
      visibility: 'private',
      status: 'draft',
      period: 'monthly_and_yearly',
      extraMember: { amountMinor: 12_000, currency: 'AED' },
    });
  });

  it("saves a workspace plan's features by key, reads them back, and audits them with the plan", async () => {
    const id = await create({ ...enterprise, name: 'Team', visibility: 'public', features: teamFeatures });
    expect((await plans.list()).find((p) => p.id === id)?.features).toEqual(teamFeatures);
    const entry = [...(await platformLog())].find((row) => row.subject_id === id);
    expect(entry?.after).toMatchObject({
      planFeatures: expect.stringContaining(
        'core.members=100, core.jobs=100, api.access=off, api.connector=off, auth.sso=off',
      ),
    });
    expect(entry?.after).toMatchObject({ planFeatures: expect.stringContaining('interviews.live=addon 30000 AED') });
    expect(entry?.after).toMatchObject({
      planFeatures: expect.stringContaining('intake.cvs=200, intake.email=on, intake.outlook=off'),
    });
  });

  // AIV-P2-176: a plan saved before the intake keys existed has no value for them, and nothing makes one up.
  it('lists a plan with no value for the intake features, its other values unchanged', async () => {
    await insertWorkspace('Saved before intake', 0, 3);
    const id = await idOf('Saved before intake');
    await put(id, 'evidence.checks', 'number', 50, null, null);
    expect((await plans.list()).find((p) => p.id === id)?.features).toEqual({
      'evidence.checks': { kind: 'number', value: 50 },
    });
  });

  // SAFETY: mutation check: removed the featureProblems call from planProblems -> this test failed (the foreign key refused the row and rolled the plan back, so the error was a database error, code 23503, not PlanError feature_unknown)
  it('refuses a feature that is not in the master, and a wrong type, and saves nothing', async () => {
    const before = (await plans.list()).length;
    const refused = async (features: PlanFeatures) =>
      plans.createPlan({ operatorId: PIA, fields: { ...enterprise, name: 'Refused', features } }).then(
        () => null,
        (error: unknown) => ({ code: (error as PlanError).code, key: (error as PlanError).featureKey }),
      );
    expect(await refused({ ...teamFeatures, 'unknown.key': { kind: 'on' } })).toEqual({
      code: 'feature_unknown',
      key: 'unknown.key',
    });
    expect(await refused({ ...teamFeatures, 'evidence.checks': { kind: 'on' } })).toEqual({
      code: 'feature_not_a_number',
      key: 'evidence.checks',
    });
    expect(await refused({ ...teamFeatures, 'packs.client': { kind: 'number', value: 25 } })).toEqual({
      code: 'feature_choice',
      key: 'packs.client',
    });
    expect(await refused({ ...teamFeatures, 'evidence.checks': { kind: 'number', value: -1 } })).toEqual({
      code: 'feature_negative',
      key: 'evidence.checks',
    });
    const { 'intake.cvs': _cvs, ...noCvs } = teamFeatures;
    expect(await refused(noCvs)).toEqual({ code: 'feature_missing', key: 'intake.cvs' });
    expect((await plans.list()).length).toBe(before);
    const stray = await admin.execute<{ n: number }>(sql`select count(*)::int as n from billing.plan_feature pf
      where not exists (select 1 from billing.plan p where p.id = pf.plan_id)`);
    expect(stray[0]?.n).toBe(0);
  });

  // SAFETY: mutation check: removed the plan_feature_feature_key_feature_key_fk constraint in 0007_plan_feature.sql -> this test failed (the row was stored)
  it('the database refuses a feature that is not in the master, and a value of the wrong shape', async () => {
    const id = await idOf('Team');
    await expect(put(id, 'unknown.key', 'on', null, null, null)).rejects.toThrow(
      /plan_feature_feature_key_feature_key_fk/,
    );
    await expect(put(id, 'evidence.checks', 'number', null, null, null)).rejects.toThrow(/plan_feature_value_check/);
    await expect(put(id, 'evidence.checks', 'number', -1, null, null)).rejects.toThrow(/plan_feature_value_check/);
    await expect(put(id, 'interviews.live', 'addon', null, 100, 'SAR')).rejects.toThrow(/plan_feature_addon_check/);
    await expect(put(id, 'interviews.live', 'on', null, 100, 'AED')).rejects.toThrow(/plan_feature_addon_check/);
  });

  // SAFETY: mutation check: made plan_feature_addon_check accept a price of 0 (>= 0) -> this test failed (the row was stored)
  it('the database refuses an add-on priced 0: that is On', async () => {
    await expect(put(await idOf('Team'), 'interviews.live', 'addon', null, 0, 'AED')).rejects.toThrow(
      /plan_feature_addon_check/,
    );
  });

  // AIV-P5-081
  it('stores whether evidence checks are sold above the quota and at what price, and audits it with the plan', async () => {
    const sold = { kind: 'number', value: 500, overage: { amountMinor: 500, currency: 'AED' } } as const;
    const fields = { ...enterprise, name: 'Sells overage', features: { ...teamFeatures, 'evidence.checks': sold } };
    const id = await create(fields);
    expect((await plans.list()).find((p) => p.id === id)?.features['evidence.checks']).toEqual(sold);
    const entry = [...(await platformLog())].find((row) => row.subject_id === id);
    expect(entry?.after).toMatchObject({
      planFeatures: expect.stringContaining('evidence.checks=500 overage 500 AED'),
    });
    // Nothing is saved or audited for a setting that cannot be sold.
    const before = (await platformLog()).length;
    const priced = (amountMinor: number) => ({ ...sold, overage: { ...sold.overage, amountMinor } });
    for (const [features, refused] of [
      [{ ...fields.features, 'evidence.checks': priced(0) }, 'feature_overage_price'],
      [{ ...fields.features, 'evidence.checks': priced(-5) }, 'feature_overage_price'],
      [{ ...fields.features, 'intake.cvs': { ...sold, value: 200 } }, 'feature_overage_not_sold'],
    ] as const)
      expect(await code(create({ ...fields, name: 'Refused', features }))).toBe(refused);
    expect(await code(create({ ...graduates, name: 'Refused', features: { 'evidence.checks': sold } }))).toBe(
      'feature_unknown',
    );
    expect((await platformLog()).length).toBe(before);
    expect(await idOf('Refused')).toBe('');
  });

  // SAFETY: mutation check: dropped plan_feature_overage_check from migration 0021 -> this test failed (each row was stored)
  it('the database refuses an overage price of 0 or below, without its currency, on a switch, or on another quota', async () => {
    const probe = await create({ ...enterprise, name: 'Overage probe', features: teamFeatures });
    type Row = readonly [
      key: string,
      kind: string,
      value: number | null,
      price: number | null,
      currency: string | null,
    ];
    const overage = ([key, kind, value, price, currency]: Row) =>
      app.execute(sql`insert into billing.plan_feature (plan_id, feature_key, kind, number_value, overage_amount_minor,
        overage_currency) values (${probe}, ${key}, ${kind}, ${value}, ${price}, ${currency})`);
    await app.execute(sql`delete from billing.plan_feature where plan_id = ${probe} and feature_key in
      ('evidence.checks', 'intake.cvs', 'packs.client')`);
    for (const row of [
      ['evidence.checks', 'number', 500, 0, 'AED'],
      ['evidence.checks', 'number', 500, -500, 'AED'],
      ['evidence.checks', 'number', 500, 500, null],
      ['evidence.checks', 'number', 500, 500, 'SAR'],
      ['intake.cvs', 'number', 200, 500, 'AED'],
      ['packs.client', 'on', null, 500, 'AED'],
    ] as const)
      await expect(overage(row), row.join(' ')).rejects.toThrow(/plan_feature_overage_check/);
    await overage(['evidence.checks', 'number', 500, 500, 'AED']);
    // Frozen once on sale, like every other value: no insert, no delete, and the app role has no UPDATE at all.
    await plans.putOnSale({ operatorId: PIA, planId: probe, reason: 'Probe for the frozen overage price' });
    await expect(
      app.execute(sql`update billing.plan_feature set overage_amount_minor = 900 where plan_id = ${probe}`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  // SAFETY: mutation check: removed plan_feature_key_check from 0008_plan_feature_guards.sql -> this test failed (the rows for Members and Live jobs were stored)
  it("the database refuses a row for Members or Live jobs: the plan row's own fields are their one stored value", async () => {
    const id = await idOf('Team');
    await expect(put(id, 'core.members', 'number', 3, null, null)).rejects.toThrow(/plan_feature_key_check/);
    await expect(put(id, 'core.jobs', 'on', null, null, null)).rejects.toThrow(/plan_feature_key_check/);
  });

  // SAFETY: mutation check: dropped the plan_feature_draft_only trigger in 0008_plan_feature_guards.sql -> this test failed (the row was stored for a plan on sale)
  it('the database refuses a feature value for a plan that is on sale, even by hand', async () => {
    const id = await create({ ...graduates, name: 'Trigger probe' });
    await put(id, 'evidence.checks', 'number', 5, null, null); // a draft accepts one: the trigger only guards a plan on sale
    await plans.putOnSale({ operatorId: PIA, planId: id, reason: 'Probe for the draft-only trigger' });
    await expect(put(id, 'api.access', 'on', null, null, null)).rejects.toMatchObject({
      code: '23514',
      constraint: 'plan_feature_plan_not_draft',
    });
  });

  // SAFETY: mutation check: removed .for('share') from the master read in planStore -> this test failed (the plan was saved while the master was locked)
  it('reads the master FOR SHARE: a plan is never checked against a feature that is being edited', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let lockTaken!: () => void;
    const locked = new Promise<void>((resolve) => (lockTaken = resolve));
    const holder = admin.transaction(async (tx) => {
      // NO KEY UPDATE conflicts with FOR SHARE but not with the foreign key's own lock, so only the master read can wait.
      await tx.execute(sql`select key from billing.feature for no key update`);
      lockTaken();
      await held;
    });
    await locked;
    let settled = false;
    const saving = create({ ...enterprise, name: 'Waits for the edit', features: teamFeatures }).then(() => {
      settled = true;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
    } finally {
      release(); // always, or a failed run would leave the lock held and hang the rest
    }
    await holder;
    await saving;
    expect(settled).toBe(true);
  });

  // SAFETY: mutation check: removed the typeInUse check from editFeature -> this test failed (the type of a used feature changed)
  it("refuses to change a feature's type while a plan stores a value for it, and allows it for one no plan uses", async () => {
    const master = createFeatureMaster(app, createAudit(app));
    const fields = { label: 'Evidence checks', group: 'evidence' as const, type: 'on_off' as const, routes: ['/jobs'] };
    const edit = (key: string, f: FeatureFields) =>
      master.editFeature({ operatorId: PIA, reason: 'Change the type of a feature', key, fields: f }).then(
        () => null,
        (error: unknown) => (error as FeatureError).code,
      );
    expect(await edit('evidence.checks', fields)).toBe('type_in_use');
    const unused = {
      key: 'test.unused',
      label: 'Unused',
      group: 'platform' as const,
      type: 'limit' as const,
      routes: ['/x'],
    };
    await master.addFeature({ operatorId: PIA, reason: 'A feature no plan uses', feature: unused });
    expect(await edit('test.unused', { ...unused, type: 'on_off' })).toBeNull();
  });

  // SAFETY: mutation check: granted UPDATE on billing.plan_feature in grants.sql -> this test failed (the value changed)
  it("the database refuses to update a feature's value in place, or to delete one of a plan on sale", async () => {
    const id = await idOf('Team');
    await expect(
      app.execute(
        sql`update billing.plan_feature set number_value = 1 where plan_id = ${id} and feature_key = 'evidence.checks'`,
      ),
    ).rejects.toThrow(/42501/);
    // SAFETY: mutation check: made the plan_feature_draft_only trigger fire on INSERT only -> this test failed (deleted)
    await expect(
      app.execute(sql`delete from billing.plan_feature where plan_id = ${await idOf('Trigger probe')}`),
    ).rejects.toMatchObject({ code: '23514', constraint: 'plan_feature_plan_not_draft' });
    expect((await plans.list()).find((p) => p.id === id)?.features['evidence.checks']).toEqual({
      kind: 'number',
      value: 500,
    });
  });

  it('lists workspace plans before candidate plans', async () => {
    const audiences = (await plans.list()).map((p) => p.audience);
    expect(audiences).toEqual(audiences.toSorted().toReversed());
    expect(audiences[0]).toBe('workspace');
    expect(audiences.at(-1)).toBe('candidate');
  });

  it('writes the audit entry last: the new row is already in the transaction when it is recorded', async () => {
    let rowThere: number | undefined;
    const spy = createPlans(app, {
      recordPlatform: async (_entry, tx) => {
        const rows = await tx?.execute<{ n: number }>(sql`select count(*)::int as n from billing.plan`);
        rowThere = rows?.[0]?.n;
      },
    });
    const before = (await plans.list()).length;
    await spy.createPlan({ operatorId: PIA, fields: { ...graduates, name: 'Synthetic spy' } });
    expect(rowThere).toBe(before + 1);
  });

  // SAFETY: mutation check: replaced the plan_audience_fields_check with `true` in 0004_plan.sql -> this test failed (the row was stored)
  it('the database refuses a candidate plan with workspace fields, whatever the application sends', async () => {
    await expect(
      app.execute(sql`insert into billing.plan (id, audience, name, description, price_amount_minor, currency, period,
        vat, trial_days, members_included, live_jobs, eligibility, visibility, status, created_at, updated_at)
        values (gen_random_uuid(), 'candidate', 'x', 'x', 100, 'AED', 'monthly', 'included', 14, 3, 5,
        'anyone', 'public', 'draft', now(), now())`),
    ).rejects.toThrow(/plan_audience_fields_check/);
  });

  it('the database refuses any currency but AED and a negative price', async () => {
    await expect(insertPlan('SAR', 100)).rejects.toThrow(/plan_currency_check/);
    await expect(insertPlan('AED', -1)).rejects.toThrow(/plan_amounts_check/);
  });

  it('the database refuses a blank name, a trial of 10 days, no members and an end after 0 months', async () => {
    await expect(insertWorkspace('   ', 14, 3)).rejects.toThrow(/plan_name_check/);
    await expect(insertWorkspace('x', 10, 3)).rejects.toThrow(/plan_trial_check/);
    await expect(insertWorkspace('x', 14, 0)).rejects.toThrow(/plan_limits_check/);
    await expect(insertCandidate(0)).rejects.toThrow(/plan_limits_check/);
  });

  it.each([
    ['no name', { ...graduates, name: ' ' }, 'name_required'],
    ['a fractional price', { ...graduates, price: aed(29.5) }, 'price_invalid'],
    ['VAT excluded for a candidate plan', { ...graduates, vat: 'excluded' as const }, 'vat_invalid'],
  ])('refuses %s and saves nothing', async (_name, fields, expected) => {
    const before = (await plans.list()).length;
    expect(await code(create(fields))).toBe(expected);
    expect((await plans.list()).length).toBe(before);
  });

  it('puts a draft on sale with a reason: before and after audited, last in the transaction', async () => {
    const id = await idOf('Plus for graduates');
    await plans.putOnSale({ operatorId: PIA, planId: id, reason: 'Finance approved AED 29' });
    expect((await plans.list()).find((p) => p.id === id)?.status).toBe('on_sale');
    expect((await platformLog()).at(-1)).toMatchObject({
      action: 'plan.put_on_sale',
      actor_id: PIA,
      note: 'Finance approved AED 29',
      subject_id: id,
      before: { planStatus: 'draft' },
      after: { planStatus: 'on_sale' },
    });
  });

  it('refuses to put a plan on sale twice, and one that does not exist', async () => {
    const id = await idOf('Plus for graduates');
    expect(await code(plans.putOnSale({ operatorId: PIA, planId: id, reason: 'Finance approved AED 29' }))).toBe(
      'not_a_draft',
    );
    expect(
      await code(
        plans.putOnSale({
          operatorId: PIA,
          planId: '0190d4a2-0000-7000-8000-0000000000ff',
          reason: 'Finance approved AED 29',
        }),
      ),
    ).toBe('not_found');
  });

  // SAFETY: mutation check: removed the reason length check from putOnSale -> this test failed (the plan went on sale)
  it('refuses to put a plan on sale without a reason, and leaves it a draft', async () => {
    const id = await idOf('Enterprise');
    expect(await code(plans.putOnSale({ operatorId: PIA, planId: id, reason: '   ' }))).toBe('reason_required');
    expect((await plans.list()).find((p) => p.id === id)?.status).toBe('draft');
  });

  // SAFETY: mutation check: granted UPDATE on the whole of billing.plan in grants.sql -> this test failed (audience changed)
  it('the database refuses to change id, audience or creation time of a plan, or to delete one, even by hand', async () => {
    const id = await idOf('Enterprise');
    for (const change of [sql`id = gen_random_uuid()`, sql`audience = 'candidate'`, sql`created_at = now()`])
      await expect(app.execute(sql`update billing.plan set ${change} where id = ${id}`)).rejects.toThrow(/42501/);
    await expect(app.execute(sql`delete from billing.plan where id = ${id}`)).rejects.toThrow(/42501/);
    expect((await plans.list()).find((p) => p.id === id)?.audience).toBe('workspace');
  });
});

// The master gained `test.unused` in the type-change test above: a plan saved now must set it too.
const current: PlanFeatures = { ...teamFeatures, 'test.unused': { kind: 'off' } };
const listPlan: PlanFields = {
  ...enterprise,
  price: aed(75_000),
  yearlyPrice: null,
  period: 'monthly',
  features: current,
};
const starter: PlanFields = {
  ...listPlan,
  name: 'Starter',
  visibility: 'public',
  membersIncluded: 3,
  liveJobs: 5,
};
const trial: PlanFields = {
  ...starter,
  name: 'Trial',
  description: 'Try Credalent on real jobs.',
  pricing: 'free_trial',
  price: null,
  period: null,
  trialDays: 14,
  liveJobs: 2,
  extraMember: null,
};
const agreed: PlanFields = {
  ...trial,
  name: 'Agreed',
  pricing: 'by_agreement',
  period: 'yearly',
  trialDays: 0,
  membersIncluded: 'unlimited',
  liveJobs: 'unlimited',
  visibility: 'private',
};
const get = async (id: string) => {
  const found = (await plans.list()).find((p) => p.id === id);
  if (!found) throw new Error('no plan');
  return found;
};
const edit = (id: string, expectedUpdatedAt: string, fields: PlanFields, using: PlanContract = plans) =>
  using.editDraftPlan({ operatorId: PIA, planId: id, expectedUpdatedAt, fields, reason: 'Finance asked for this' });
const raw = async (id: string) =>
  (await admin.execute<Record<string, unknown>>(sql`select * from billing.plan where id = ${id}`))[0];

// A workspace or candidate row with one thing wrong at a time, written by hand as the app role.
const writeRow = (over: Record<string, unknown>) => {
  const values: Record<string, unknown> = {
    audience: 'workspace',
    pricing: 'list',
    price_amount_minor: 100,
    period: 'monthly',
    vat: 'excluded',
    trial_days: 0,
    members_included: 3,
    members_unlimited: false,
    live_jobs: 5,
    live_jobs_unlimited: false,
    extra_member_amount_minor: null,
    eligibility: null,
    ...over,
  };
  const columns = Object.keys(values);
  return app.execute(sql`insert into billing.plan
    (id, name, description, currency, visibility, status, created_at, updated_at, ${sql.raw(columns.join(', '))})
    values (gen_random_uuid(), 'x', 'x', 'AED', 'public', 'draft', now(), now(), ${sql.join(
      columns.map((c) => sql`${values[c]}`),
      sql`, `,
    )})`);
};
describe('free trial, by agreement and unlimited (AIV-P5-076)', () => {
  it('stores a free trial and a plan by agreement with no price, flags their limits and audits how they are priced', async () => {
    const free = await create(trial);
    expect(await raw(free)).toMatchObject({
      pricing: 'free_trial',
      price_amount_minor: null,
      period: null,
      trial_days: 14,
      members_included: 3,
      members_unlimited: false,
    });
    const any = await create(agreed);
    expect(await raw(any)).toMatchObject({
      pricing: 'by_agreement',
      period: 'yearly',
      price_amount_minor: null,
      members_included: null,
      members_unlimited: true,
      live_jobs: null,
      live_jobs_unlimited: true,
    });
    expect(await get(any)).toMatchObject({ membersIncluded: 'unlimited', liveJobs: 'unlimited', price: null });
    expect((await platformLog()).at(-1)).toMatchObject({
      action: 'plan.created',
      subject_id: any,
      after: {
        planPricing: 'by_agreement',
        planPriceMinor: null,
        planFeatures: expect.stringContaining('core.members=unlimited, core.jobs=unlimited'),
      },
    });
  });

  const candidate = {
    audience: 'candidate',
    vat: 'included',
    trial_days: null,
    members_included: null,
    live_jobs: null,
    eligibility: 'anyone',
  };
  const free = { pricing: 'free_trial', price_amount_minor: null, period: null, trial_days: 14 };

  it('the control rows are accepted, so each refusal below is its one wrong field', async () => {
    await writeRow({});
    await writeRow(free);
    await writeRow(candidate);
    await writeRow({ members_included: null, members_unlimited: true });
  });

  // SAFETY: mutation check: dropped plan_price_check after migrating -> "by agreement with a price" and "list without a price" failed
  // SAFETY: mutation check: dropped plan_members_unlimited_check after migrating -> "null members and no flag" failed
  it.each([
    ['by agreement with a price', { pricing: 'by_agreement', period: 'yearly' }, 'plan_price_check'],
    ['a free trial of 0 days', { ...free, trial_days: 0 }, 'plan_pricing_trial_check'],
    ['a free trial with a period', { ...free, period: 'monthly' }, 'plan_pricing_period_check'],
    [
      'by agreement with no period',
      { pricing: 'by_agreement', price_amount_minor: null, period: null },
      'plan_pricing_period_check',
    ],
    ['list without a price', { price_amount_minor: null }, 'plan_price_check'],
    ['list without a period', { period: null }, 'plan_pricing_period_check'],
    [
      'unlimited members and an extra member',
      { members_included: null, members_unlimited: true, extra_member_amount_minor: 12_000 },
      'plan_extra_member_check',
    ],
    [
      'a candidate free trial',
      { ...candidate, pricing: 'free_trial', price_amount_minor: null, period: null },
      'plan_pricing_audience_check',
    ],
    ['candidate unlimited live jobs', { ...candidate, live_jobs_unlimited: true }, 'plan_live_jobs_unlimited_check'],
    ['null members and no flag', { members_included: null }, 'plan_members_unlimited_check'],
    ['a count and the flag', { live_jobs_unlimited: true }, 'plan_live_jobs_unlimited_check'],
    ['a yearly price with no period', { ...free, yearly_price_amount_minor: 100 }, 'plan_yearly_check'],
  ])('the database refuses %s', async (_name, over, constraint) => {
    await expect(writeRow(over)).rejects.toThrow(new RegExp(constraint));
  });

  it('a plan saved before the change reads as a list price with neither limit unlimited', async () => {
    const dir = join(
      import.meta.dirname,
      '..',
      '..',
      '..',
      'modules',
      'billing',
      'src',
      'infrastructure',
      'migrations',
    );
    const files = readdirSync(dir)
      .filter((file) => file.endsWith('.sql'))
      .toSorted();
    await admin.execute(sql`create database before_pricing`);
    const url = new URL(container.getConnectionUri());
    url.pathname = '/before_pricing';
    const old = createDb(url.toString(), { max: 1 });
    const apply = async (names: string[]) => {
      for (const name of names)
        for (const statement of readFileSync(join(dir, name), 'utf8').split('--> statement-breakpoint'))
          await old.$client.unsafe(statement);
    };
    try {
      await apply(files.filter((file) => file < '0012'));
      await old.execute(sql`insert into billing.plan (id, audience, name, description, price_amount_minor, currency,
        period, vat, trial_days, members_included, live_jobs, visibility, status, created_at, updated_at)
        values (gen_random_uuid(), 'workspace', 'Saved before', 'x', 75000, 'AED', 'monthly', 'excluded', 0, 3, 5,
        'public', 'on_sale', now(), now())`);
      await apply(files.filter((file) => file >= '0012'));
      const [saved] = await old.execute(sql`select pricing, price_amount_minor, members_included, members_unlimited,
        live_jobs, live_jobs_unlimited from billing.plan`);
      expect(saved).toEqual({
        pricing: 'list',
        price_amount_minor: 75_000,
        members_included: 3,
        members_unlimited: false,
        live_jobs: 5,
        live_jobs_unlimited: false,
      });
    } finally {
      await old.$client.end();
    }
  });
});

describe('editing a draft (AIV-P5-077)', () => {
  // SAFETY: mutation check: removed `GRANT DELETE ON billing.plan_feature` from grants.sql -> this test failed (42501)
  it('works on a database whose grants were last applied before drafts could be edited', async () => {
    await admin.execute(sql`revoke delete on billing.plan_feature from aivera_app`);
    await admin.execute(sql`revoke update on billing.plan from aivera_app`);
    await admin.execute(sql`grant update (status, updated_at) on billing.plan to aivera_app`);
    execFileSync(process.execPath, [dbCli, 'migrate'], {
      env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
    });
    const id = await create({ ...starter, name: 'Upgraded' });
    const { updatedAt } = await get(id);
    await edit(id, updatedAt, { ...starter, name: 'Upgraded and edited' });
    expect((await get(id)).name).toBe('Upgraded and edited');
  });

  // SAFETY: mutation check: moved the updateDraft call after recordPlatform in editDraftPlan -> this test failed
  it('writes the draft and its features, and audits only what changed as the last write', async () => {
    const id = await create(starter);
    const before = await get(id);
    let seen: unknown;
    const spy = createPlans(app, {
      recordPlatform: async (entry, tx) => {
        const rows = await tx?.execute(sql`select price_amount_minor, live_jobs from billing.plan where id = ${id}`);
        seen = rows?.[0];
        await createAudit(app).recordPlatform(entry, tx);
      },
    });
    const features: PlanFeatures = { ...current, 'evidence.checks': { kind: 'number', value: 900 } };
    await edit(id, before.updatedAt, { ...starter, price: aed(79_000), liveJobs: 8, features }, spy);
    expect(seen).toEqual({ price_amount_minor: 79_000, live_jobs: 8 });
    const after = await get(id);
    expect(after).toMatchObject({ status: 'draft', price: aed(79_000), liveJobs: 8, features });
    expect(after.updatedAt).not.toBe(before.updatedAt);
    expect((await platformLog()).at(-1)).toMatchObject({
      action: 'plan.edited',
      actor_id: PIA,
      note: 'Finance asked for this',
      subject_id: id,
      before: { planName: 'Starter', planPriceMinor: 75_000, planLiveJobs: 5 },
      after: { planName: 'Starter', planPriceMinor: 79_000, planLiveJobs: 8 },
    });
  });

  it('records a changed start date of a candidate plan, which is digits but no phone number', async () => {
    const id = await create({ ...graduates, name: 'Plus for alumni' });
    const { updatedAt } = await get(id);
    await edit(id, updatedAt, {
      ...graduates,
      name: 'Plus for alumni',
      endsAfterMonths: null,
      onSaleFrom: '2027-01-15',
    });
    expect(await get(id)).toMatchObject({ endsAfterMonths: null, onSaleFrom: '2027-01-15' });
    expect((await platformLog()).at(-1)).toMatchObject({
      action: 'plan.edited',
      before: { planEndsAfterMonths: 12, planOnSaleFrom: null },
      after: { planEndsAfterMonths: null, planOnSaleFrom: '2027-01-15' },
    });
  });

  // SAFETY: mutation check: removed the updatedAt test in editDraftPlan and the updated_at condition in updateDraft -> this test failed (the second edit overwrote the first)
  it('saves nothing for a version that is no longer the latest', async () => {
    const id = await create({ ...starter, name: 'Twice' });
    const { updatedAt } = await get(id);
    await edit(id, updatedAt, { ...starter, name: 'Twice', price: aed(80_000) });
    const entries = (await platformLog()).length;
    expect(await code(edit(id, updatedAt, { ...starter, name: 'Twice', price: aed(90_000) }))).toBe('changed');
    expect((await get(id)).price).toEqual(aed(80_000));
    expect((await platformLog()).length).toBe(entries);
  });

  it('saves nothing when the plan was put on sale meanwhile', async () => {
    const id = await create({ ...starter, name: 'Sold meanwhile' });
    const { updatedAt } = await get(id);
    await plans.putOnSale({ operatorId: PIA, planId: id, reason: 'Another operator approved it' });
    const entries = (await platformLog()).length;
    expect(await code(edit(id, updatedAt, { ...starter, name: 'Too late' }))).toBe('changed');
    expect((await get(id)).name).toBe('Sold meanwhile');
    expect((await platformLog()).length).toBe(entries);
  });

  // SAFETY: mutation check: dropped the plan_on_sale_frozen trigger in 0013 -> this test failed (the price changed)
  it('the database refuses to rewrite a plan on sale, or to take it back to draft, as the app role', async () => {
    const id = await idOf('Sold meanwhile');
    for (const change of [sql`name = 'x'`, sql`price_amount_minor = 1`, sql`status = 'draft'`])
      await expect(app.execute(sql`update billing.plan set ${change} where id = ${id}`)).rejects.toMatchObject({
        code: '23514',
        constraint: 'plan_on_sale_frozen',
      });
    expect(await get(id)).toMatchObject({ price: aed(75_000), status: 'on_sale' });
  });

  // SAFETY: mutation check: removed FOR SHARE from plan_feature_draft_only in 0013 -> this test failed (the row was written beside the sale)
  it.each(['insert', 'delete'])('a feature %s waits for a sale in progress and is then refused', async (statement) => {
    // A candidate plan has no rows, so the insert case meets no primary key; the delete case needs rows.
    const id = await create(
      statement === 'insert' ? { ...graduates, name: 'Race insert' } : { ...starter, name: 'Race delete' },
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let taken!: () => void;
    const locked = new Promise<void>((resolve) => (taken = resolve));
    const sale = admin.transaction(async (tx) => {
      await tx.execute(sql`update billing.plan set status = 'on_sale' where id = ${id}`);
      taken();
      await held;
    });
    await locked;
    const write =
      statement === 'insert'
        ? app.execute(sql`insert into billing.plan_feature (plan_id, feature_key, kind)
              values (${id}, 'test.unused', 'on')`)
        : app.execute(sql`delete from billing.plan_feature where plan_id = ${id}`);
    const outcome = write.then(
      () => 'written',
      (error: unknown) => (error as { constraint?: string }).constraint,
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      release();
    }
    await sale;
    expect(await outcome).toBe('plan_feature_plan_not_draft');
  });
});
