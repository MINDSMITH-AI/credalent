import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { PlanError, type PlanContract, type PlanFields } from '@credalent/billing';
import { createPlans } from '@credalent/billing/composition';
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
const graduates: PlanFields = {
  audience: 'candidate',
  name: 'Plus for graduates',
  description: 'Plus at a lower price for your first year after graduating.',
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
};
const enterprise: PlanFields = {
  audience: 'workspace',
  name: 'Enterprise',
  description: 'Large employers with their own terms.',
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

  it('lists workspace plans before candidate plans', async () => {
    expect((await plans.list()).map((p) => p.audience)).toEqual(['workspace', 'candidate']);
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

  // SAFETY: mutation check: granted UPDATE on price_amount_minor in grants.sql -> this test failed (the price changed)
  it('the database refuses to change a saved plan beyond its status, or to delete one, even by hand', async () => {
    const id = await idOf('Enterprise');
    await expect(app.execute(sql`update billing.plan set price_amount_minor = 1 where id = ${id}`)).rejects.toThrow(
      /42501/,
    );
    await expect(app.execute(sql`delete from billing.plan where id = ${id}`)).rejects.toThrow(/42501/);
    expect((await plans.list()).find((p) => p.id === id)?.price.amountMinor).toBe(0);
  });
});
