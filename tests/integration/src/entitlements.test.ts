import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  FEATURE_KEYS,
  PlanError,
  type PlanContract,
  type PlanFeatures,
  type PlanFields,
  type WorkspaceEntitlementsContract,
} from '@credalent/billing';
import {
  createEntitlements,
  createFeatureMaster,
  createPlans,
  createSubscriptions,
} from '@credalent/billing/composition';
import { createDb, type Db } from '@credalent/db';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P5-042: the default-plan mark and the entitlement check against real PostgreSQL as the non-owner aivera_app role.
// The tests run in order. Synthetic cast only: Gulf Talent Partners and Sample Logistics LLC are workspace ids here.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const GULF = '0190d4a2-0000-7000-8000-0000000000a1';
const SAMPLE_LOGISTICS = '0190d4a2-0000-7000-8000-0000000000a2';
const NO_PLAN = '0190d4a2-0000-7000-8000-0000000000a3';

let now = new Date('2026-11-29T09:00:00.000Z');
let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let plans: PlanContract;
let check: WorkspaceEntitlementsContract;
let starter = '';
let team = '';
let business = '';
let draft = '';

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const migrate = () =>
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const features = (on: boolean): PlanFeatures => ({
  'intake.email': { kind: 'on' },
  'intake.outlook': { kind: 'off' },
  'intake.cvs': { kind: 'number', value: 200 },
  'evidence.checks': { kind: 'number', value: on ? 500 : 50 },
  'evidence.authorship': { kind: 'on' },
  'interviews.calendar': { kind: 'on' },
  'interviews.live': { kind: 'addon', price: aed(30_000) },
  'lang.arabic': { kind: 'addon', price: aed(40_000) },
  'brand.workspace': { kind: 'on' },
  'packs.client': { kind: on ? 'on' : 'off' },
  'brand.domain': { kind: 'off' },
  'auth.sso': { kind: 'off' },
  'export.audit': { kind: 'off' },
  'api.access': { kind: 'off' },
  'api.connector': { kind: 'off' },
});
const fields = (name: string, members: number, liveJobs: number, on = false): PlanFields => ({
  audience: 'workspace',
  name,
  description: 'For a hiring team.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 0,
  membersIncluded: members,
  liveJobs,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: features(on),
});

const saved = async (plan: PlanFields, sell = true) => {
  const id = await plans.createPlan({ operatorId: PIA, fields: plan });
  if (sell) await plans.putOnSale({ operatorId: PIA, planId: id, reason: 'Goes on sale for the test' });
  return id;
};
const mark = (planId: string, isDefault = true, reason = 'Finance chose the default plan') =>
  plans.setDefaultPlan({ operatorId: PIA, planId, isDefault, reason });
const marked = async () => (await plans.list()).filter((plan) => plan.isDefault).map((plan) => plan.name);
const code = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error instanceof PlanError ? error.code : String(error)),
  );
const lastPlatformEntry = async () =>
  (
    await admin.execute<Record<string, unknown>>(
      sql`select actor_id, action, note, subject_id, before, after, occurred_at from audit.platform_entry order by occurred_at desc limit 1`,
    )
  )[0];
const of = async (workspaceId: string) => check.entitlementsFor(workspaceId);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  migrate();
  // A second run over an existing database: grants.sql revokes UPDATE and grants the columns again, the mark among them.
  migrate();
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app);
  plans = createPlans(app, audit);
  check = createEntitlements(app, { pilot: false, now: () => now });
  starter = await saved(fields('Starter', 3, 2));
  team = await saved(fields('Team', 10, 5));
  business = await saved(fields('Business', 30, 20, true));
  draft = await saved(fields('Draft plan', 1, 1), false);
  const subscriptions = createSubscriptions(
    app,
    audit,
    {
      workspaceExists: async () => true,
      accountExists: async () => true,
      seatsInUse: async () => 0,
      onSubscribed: async () => {},
    },
    () => now,
  );
  const start = (requestKey: string, workspaceId: string, planId: string, members: number) =>
    subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey,
      fields: {
        workspaceId,
        planId,
        members,
        period: 'monthly',
        startsOn: '2026-12-01',
        payment: 'invoice',
        addOns: [],
        overrides: planId === team ? [{ featureKey: 'packs.client', value: { kind: 'on' }, endsOn: '2027-03-31' }] : [],
        reason: 'Pilot agreement',
      },
    });
  await start('0190d4a2-0000-7000-8000-0000000000c1', GULF, team, 12);
  await start('0190d4a2-0000-7000-8000-0000000000c2', SAMPLE_LOGISTICS, business, 30);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('the seeded master and the typed keys', () => {
  it('are the same keys', async () => {
    const master = await createFeatureMaster(app, createAudit(app)).list();
    expect(master.map((feature) => feature.key).toSorted()).toEqual([...FEATURE_KEYS].toSorted());
  });
});

describe('Which plan a workspace reads', () => {
  it('with no plan marked, a workspace with no subscription is allowed everything with no limit', async () => {
    const got = await of(NO_PLAN);
    for (const key of FEATURE_KEYS)
      expect(got[key]).toEqual(
        key === 'evidence.authorship' ? { kind: 'on', source: 'always' } : { kind: 'on', source: 'no-default' },
      );
    // Before its start day, a subscription reads the same.
    expect((await of(GULF))['core.members']).toEqual({ kind: 'on', source: 'no-default' });
  });
});

describe('An operator marks the default plan', () => {
  it('marks Starter, then moves the mark to Team, audited with the actor, time and reason', async () => {
    await mark(starter);
    expect(await marked()).toEqual(['Starter']);
    await mark(team, true, 'Team is the new default');
    expect(await marked()).toEqual(['Team']);
    expect(await lastPlatformEntry()).toMatchObject({
      actor_id: PIA,
      action: 'plan.default_set',
      note: 'Team is the new default',
      subject_id: team,
      before: { defaultPlanName: 'Starter' },
      after: { defaultPlanName: 'Team' },
      occurred_at: expect.anything(),
    });
    await mark(team, false);
    expect(await marked()).toEqual([]);
    expect(await lastPlatformEntry()).toMatchObject({ action: 'plan.default_cleared', subject_id: team });
    await mark(starter);
  });

  it('refuses a draft, and the database does too', async () => {
    expect(await code(mark(draft))).toBe('default_not_allowed');
    await expect(app.execute(sql`update billing.plan set is_default = true where id = ${draft}`)).rejects.toMatchObject(
      { constraint: 'plan_default_check' },
    );
  });

  // SAFETY: mutation check: dropped the unique index plan_default_key from migration 0015 -> this test failed (resolved)
  it('the database holds at most one marked plan, whatever the application sends', async () => {
    await expect(app.execute(sql`update billing.plan set is_default = true where id = ${team}`)).rejects.toMatchObject({
      constraint: 'plan_default_key',
    });
  });

  it('a plan on sale stays frozen but for the mark', async () => {
    await expect(
      app.execute(sql`update billing.plan set is_default = false, name = 'Renamed' where id = ${starter}`),
    ).rejects.toMatchObject({ constraint: 'plan_on_sale_frozen' });
    expect(await marked()).toEqual(['Starter']);
  });

  it('two marks at once leave one', async () => {
    const other = createDb(urlFor('aivera_app'), { max: 1 });
    await Promise.all([
      mark(team),
      createPlans(other, createAudit(other)).setDefaultPlan({
        operatorId: PIA,
        planId: business,
        isDefault: true,
        reason: 'Finance chose the default plan',
      }),
    ]);
    expect(await marked()).toHaveLength(1);
    await other.$client.end();
    const [current = ''] = await marked();
    if (current !== 'Starter') await mark(starter);
  });
});

describe('entitlementsFor end to end', () => {
  it('a workspace with no subscription, or one not started, reads the default plan', async () => {
    expect((await of(NO_PLAN))['core.members']).toEqual({ kind: 'limit', value: 3, source: 'default-plan' });
    const early = await of(GULF);
    expect(early['core.jobs']).toEqual({ kind: 'limit', value: 2, source: 'default-plan' });
    expect(early['packs.client']).toEqual({ kind: 'off', source: 'default-plan' });
  });

  it('from its start day reads its own plan, members and override', async () => {
    now = new Date('2026-12-01T00:00:00.000Z');
    const got = await of(GULF);
    expect(got['core.members']).toEqual({ kind: 'limit', value: 12, source: 'plan' });
    expect(got['core.jobs']).toEqual({ kind: 'limit', value: 5, source: 'plan' });
    expect(got['evidence.checks']).toEqual({ kind: 'quota', value: 50, source: 'plan' });
    expect(got['packs.client']).toEqual({ kind: 'on', source: 'override' });
  });

  // Plans and subscriptions are platform data with no row-level security (ADR-012 point 6), so the filter is the guard.
  // SAFETY: mutation check: removed the workspace filter from findSubscriptionExtras -> this test failed
  it("one workspace never reads another's plan", async () => {
    expect((await of(SAMPLE_LOGISTICS))['evidence.checks']).toMatchObject({ value: 500 });
    now = new Date('2027-04-01T00:00:00.000Z');
    // Sample Logistics LLC is on Business, which has the page on; Gulf Talent Partners' override has ended.
    expect((await of(SAMPLE_LOGISTICS))['packs.client']).toEqual({ kind: 'on', source: 'plan' });
    expect((await of(GULF))['packs.client']).toEqual({ kind: 'off', source: 'plan' });
  });

  it('a change applies on the next check', async () => {
    expect(await check.check(GULF, 'lang.arabic')).toBe('feature_not_in_plan');
    await admin.execute(
      sql`insert into billing.subscription_addon (subscription_id, feature_key)
          select id, 'lang.arabic' from billing.workspace_subscription where workspace_id = ${GULF}`,
    );
    expect(await check.check(GULF, 'lang.arabic')).toBe('allowed');
  });

  it('a value the plan does not hold: a switch reads Off, a quota applies none', async () => {
    const sparse = await saved(fields('Sparse', 1, 1), false);
    await admin.execute(
      sql`delete from billing.plan_feature where plan_id = ${sparse} and feature_key in ('intake.email', 'intake.cvs')`,
    );
    await plans.putOnSale({ operatorId: PIA, planId: sparse, reason: 'Goes on sale for the test' });
    await mark(sparse);
    expect(await check.check(NO_PLAN, 'intake.email')).toBe('feature_not_in_plan');
    expect(await check.check(NO_PLAN, 'intake.cvs', 1_000_000)).toBe('allowed');
  });

  it('with the pilot on, every key is allowed whatever is stored', async () => {
    const pilot = createEntitlements(app, { pilot: true });
    expect(await pilot.check(NO_PLAN, 'intake.email', 1_000_000)).toBe('allowed');
  });
});

describe('a plan change and an ended trial (AIV-P5-057)', () => {
  const exists = {
    workspaceExists: async () => true,
    accountExists: async () => true,
    seatsInUse: async () => 0,
    onSubscribed: async () => {},
  };

  // SAFETY: mutation check: read the subscription for 1970 in entitlementStore -> this test failed (still Team after its day)
  it('reads the old plan while a change is for a later day, and the new one from its day', async () => {
    now = new Date('2027-05-10T09:00:00.000Z');
    await createSubscriptions(app, createAudit(app), exists, () => now).changePlan({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000d1',
      basedOn: 0,
      effectiveOn: '2027-06-01',
      reason: 'Agreed on a call with the workspace admin',
      fields: { workspaceId: GULF, planId: business, members: 25, when: 'renewal' },
    });
    const pending = await of(GULF);
    expect([pending['core.members'], pending['core.jobs']]).toEqual([
      { kind: 'limit', value: 12, source: 'plan' },
      { kind: 'limit', value: 5, source: 'plan' },
    ]);
    now = new Date('2027-06-01T00:00:00.000Z');
    const started = await of(GULF);
    expect([started['core.members'], started['core.jobs']]).toEqual([
      { kind: 'limit', value: 25, source: 'plan' },
      { kind: 'limit', value: 20, source: 'plan' },
    ]);
  });

  // SAFETY: mutation check: made findSubscriptionExtras drop the overrides once a change applied -> the override test failed (500, the plan's quota)
  it('an agreed override outlives a plan change', async () => {
    now = new Date('2027-07-01T09:00:00.000Z');
    const workspaceId = '0190d4a2-0000-7000-8000-0000000000a9';
    const billingAdmin = createSubscriptions(app, createAudit(app), exists, () => now);
    await billingAdmin.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000c9',
      fields: {
        workspaceId,
        planId: team,
        members: 10,
        period: 'monthly',
        startsOn: '2027-07-01',
        payment: 'invoice',
        addOns: [],
        overrides: [{ featureKey: 'evidence.checks', value: { kind: 'number', value: 999 }, endsOn: '2028-03-31' }],
        reason: 'Pilot agreement',
      },
    });
    await billingAdmin.changePlan({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000d9',
      basedOn: 0,
      effectiveOn: '2027-07-01',
      reason: 'Agreed on a call with the workspace admin',
      fields: { workspaceId, planId: business, members: 30, when: 'now' },
    });
    const got = await of(workspaceId);
    expect(got['core.jobs']).toEqual({ kind: 'limit', value: 20, source: 'plan' });
    expect(got['evidence.checks']).toEqual({ kind: 'quota', value: 999, source: 'override' });
  });

  // ADR-023 point 17: a trial that ended has no pause; the check reads the default plan and nothing about the trial.
  it('a workspace whose trial ended, with no subscription, reads the default plan', async () => {
    await mark(starter);
    const { id } = await createWorkspaces(app, createAudit(app)).createWorkspace({
      name: 'Trial Agency',
      company: 'Trial Agency',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: PIA,
    });
    await admin.execute(sql`update workspaces.workspace set trial_ends_on = '2027-05-01' where id = ${id}`);
    const got = await of(id);
    expect(got['core.members']).toEqual({ kind: 'limit', value: 3, source: 'default-plan' });
    expect(got['packs.client']).toEqual({ kind: 'off', source: 'default-plan' });
    expect(await check.check(id, 'core.members', 2)).toBe('allowed');
  });
});
