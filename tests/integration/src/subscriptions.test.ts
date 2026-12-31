import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  SubscriptionError,
  type BillingContract,
  type Override,
  type SubscriptionReader,
  type PlanChangeFields,
  type PlanFeatures,
  type PlanFields,
  type SubscriptionConsole,
  type WorkspaceSubscriptionFields,
} from '@credalent/billing';
import {
  createBilling,
  createEntitlements,
  createFeatureMaster,
  createPlans,
  createSubscriptionReader,
  createSubscriptions,
} from '@credalent/billing/composition';
import { createWorkspaces, endTrialAsSystem, restoreTrialAsSystem } from '@credalent/workspaces/composition';
import { createDb, withCandidateAccount, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { gulfDay } from '@credalent/i18n/gulf-day';

// AIV-P5-028: workspace subscriptions and a complimentary Plus against real PostgreSQL as the non-owner aivera_app role.
// Synthetic cast only: Sample Logistics LLC is a workspace id here, Sara a candidate account id.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const SAMPLE_LOGISTICS = '0190d4a2-0000-7000-8000-0000000000a1';
const SECOND_WORKSPACE = '0190d4a2-0000-7000-8000-0000000000a2';
const SARA = '0190d4a2-0000-7000-8000-0000000000b1';
const ARJUN = '0190d4a2-0000-7000-8000-0000000000b2';
const KEY_1 = '0190d4a2-0000-7000-8000-0000000000c1';
const KEY_2 = '0190d4a2-0000-7000-8000-0000000000c2';
const GHOST = '0190d4a2-0000-7000-8000-0000000000ff';
const KEY_3 = '0190d4a2-0000-7000-8000-0000000000c3';

let now = new Date('2026-11-29T09:00:00.000Z');
let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
// A second connection: a race needs two transactions open at once, and one connection runs them one after the other.
let app2: Db;
let audit: ReturnType<typeof createAudit>;
let subscriptions: SubscriptionConsole;
let billing: BillingContract;
let teamId = '';
let draftId = '';

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const teamFeatures: PlanFeatures = {
  'intake.email': { kind: 'on' },
  'intake.outlook': { kind: 'off' },
  'intake.cvs': { kind: 'number', value: 200 },
  'evidence.checks': { kind: 'number', value: 500 },
  'evidence.authorship': { kind: 'on' },
  'interviews.calendar': { kind: 'on' },
  'interviews.live': { kind: 'off' },
  'lang.arabic': { kind: 'off' },
  'brand.workspace': { kind: 'on' },
  'packs.client': { kind: 'off' },
  'brand.domain': { kind: 'off' },
  'auth.sso': { kind: 'off' },
  'export.audit': { kind: 'off' },
  'api.access': { kind: 'off' },
  'api.connector': { kind: 'off' },
};
// The artboards' Team plan: AED 1,450 a month before VAT, 10 members, extra members AED 120.
const team: PlanFields = {
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: teamFeatures,
};

const fields = (over: Partial<WorkspaceSubscriptionFields> = {}): WorkspaceSubscriptionFields => ({
  workspaceId: SAMPLE_LOGISTICS,
  planId: teamId,
  members: 10,
  period: 'monthly',
  startsOn: '2026-12-01',
  payment: 'invoice',
  addOns: [],
  overrides: [],
  reason: 'Pilot agreement',
  ...over,
});
const start = (requestKey: string, over: Partial<WorkspaceSubscriptionFields> = {}) =>
  subscriptions.createWorkspaceSubscription({ operatorId: PIA, requestKey, fields: fields(over) });
const code = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error instanceof SubscriptionError ? error.code : String(error)),
  );
const count = async (table: string) =>
  (await admin.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.raw(table)}`))[0]?.n;
const log = (action: string) =>
  admin.execute<{
    actor_id: string;
    note: string | null;
    subject_type: string | null;
    subject_id: string | null;
    after: Record<string, unknown>;
  }>(
    sql`select actor_id, note, subject_type, subject_id, after from audit.platform_entry where action = ${action} order by occurred_at`,
  );

// The console's web action below runs for real; only the session, the user read and Next's request are replaced.
const session = vi.hoisted(() => ({ userId: '' }));
vi.mock('../../../apps/web/src/server/auth', () => ({
  getSessionUserId: async () => session.userId,
  sessionProof: async () => ({ operator: true, mfaAt: Math.floor(Date.now() / 1000) }),
  getIdentity: () => ({
    getUser: async (id: string) => ({ id, email: 'sara.alqahtani@example.com', displayName: 'Sara Al Qahtani' }),
  }),
}));
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../apps/web/node_modules/next/navigation.js', () => ({
  forbidden: () => {
    throw new Error('NEXT_403');
  },
  notFound: () => {
    throw new Error('NEXT_404');
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT');
  },
}));

// A hand-written insert as the app role, so the database's own checks are what refuse it.
const insert = (over: { members?: number; period?: string; payment?: string; rate?: number }) =>
  app.execute(sql`insert into billing.workspace_subscription
    (id, request_key, workspace_id, plan_id, members, period, starts_on, payment, vat_version_id, vat_rate_bp, created_at)
    values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), ${teamId}, ${over.members ?? 5},
      ${over.period ?? 'monthly'}, '2026-12-01', ${over.payment ?? 'invoice'},
      (select id from billing.vat_version order by version limit 1), ${over.rate ?? 500}, now())`);
const grant = (accountId: string, endsOn: string, reason: string) =>
  subscriptions.grantComplimentaryPlus({ operatorId: PIA, fields: { accountId, endsOn, reason } });

/** Members using a seat, as the app's directory read would say (AIV-P5-057). */
let seatsInUse = 0;
const exists = {
  workspaceExists: async (id: string) => id !== GHOST,
  accountExists: async (id: string) => id !== GHOST,
  seatsInUse: async () => seatsInUse,
  onSubscribed: async () => {},
};

/**
 * An audit whose write waits until `release()`: the transaction that made it stays open, its rows uncommitted, so a
 * second transaction can be started against it (the audit write is the last statement before commit).
 */
function heldAudit() {
  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  return {
    atAudit: reached.promise,
    release: () => gate.resolve(),
    audit: {
      record: (...args: Parameters<typeof audit.record>) => audit.record(...args),
      recordPlatform: async (...args: Parameters<typeof audit.recordPlatform>) => {
        reached.resolve();
        await gate.promise;
        return audit.recordPlatform(...args);
      },
    },
  };
}

/** Resolves once another transaction is waiting on a lock, so the test releases the first only after the second is stuck. */
async function waitForLockWait() {
  for (let tries = 0; tries < 100; tries += 1) {
    const [row] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock'`,
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('no transaction waited on a lock');
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  app2 = createDb(urlFor('aivera_app'), { max: 1 });
  audit = createAudit(app);
  const plans = createPlans(app, audit);
  teamId = await plans.createPlan({ operatorId: PIA, fields: team });
  await plans.putOnSale({ operatorId: PIA, planId: teamId, reason: 'Team goes on sale for the pilot' });
  draftId = await plans.createPlan({ operatorId: PIA, fields: { ...team, name: 'Business' } });
  subscriptions = createSubscriptions(app, audit, exists, () => now);
  billing = createBilling(app, () => now);
});

afterAll(async () => {
  await app?.$client.end();
  await app2?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('A workspace subscription (AIV-P5-028)', () => {
  it('previews the first invoice from the plan: AED 1,450.00, VAT at 5% AED 72.50, total AED 1,522.50 due 31 Dec', async () => {
    const invoice = await subscriptions.previewWorkspaceSubscription(fields());
    expect(invoice).toMatchObject({
      base: aed(145_000),
      vatRateBp: 500,
      vat: aed(7_250),
      total: aed(152_250),
      dueOn: '2026-12-31',
    });
    expect(await count('billing.workspace_subscription')).toBe(0);
  });

  it('starts it, stores what the server computed, and audits the operator, the subscription and the total', async () => {
    const { id } = await start(KEY_1);
    const [row] = await admin.execute<Record<string, unknown>>(
      sql`select workspace_id, plan_id, members, period, starts_on::text as starts_on, payment, vat_rate_bp from billing.workspace_subscription where id = ${id}`,
    );
    expect(row).toEqual({
      workspace_id: SAMPLE_LOGISTICS,
      plan_id: teamId,
      members: 10,
      period: 'monthly',
      starts_on: '2026-12-01',
      payment: 'invoice',
      vat_rate_bp: 500,
    });
    const [entry] = await log('subscription.created');
    expect(entry).toMatchObject({
      actor_id: PIA,
      subject_type: 'subscription',
      subject_id: id,
      after: {
        workspaceId: SAMPLE_LOGISTICS,
        subscriptionPlanId: teamId,
        subscriptionMembers: 10,
        subscriptionTotalMinor: 152_250,
        subscriptionCurrency: 'AED',
        subscriptionVatBp: 500,
      },
    });
  });

  // SAFETY: mutation check: stored a fresh id as the request key and dropped the lookup by key in createWorkspaceSubscription -> this test and the race test failed (the second confirm threw workspace_has_subscription)
  it('confirming twice creates once: the same request key returns the first subscription and writes nothing', async () => {
    const before = await count('audit.platform_entry');
    const first = await start(KEY_1);
    const again = await start(KEY_1);
    expect(again).toEqual(first);
    expect(await count('billing.workspace_subscription')).toBe(1);
    expect(await count('audit.platform_entry')).toBe(before);
  });

  // SAFETY: mutation check: removed the lookup of the request key after a refused insert (application/subscriptions.ts) -> this test failed (the second confirm threw workspace_has_subscription)
  it('two confirms that really race create one: the second waits on the first, then finds its key', async () => {
    const held = heldAudit();
    const one = createSubscriptions(app, held.audit, exists, () => now).createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: KEY_2,
      fields: fields({ workspaceId: SECOND_WORKSPACE }),
    });
    await held.atAudit; // the first has inserted its row and not committed
    const two = createSubscriptions(app2, audit, exists, () => now).createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: KEY_2,
      fields: fields({ workspaceId: SECOND_WORKSPACE }),
    });
    await waitForLockWait(); // the second missed the key (uncommitted) and waits on the first's unique key
    held.release();
    const [a, b] = await Promise.all([one, two]);
    expect(b).toEqual(a);
    expect((await log('subscription.created')).filter((e) => e.after['workspaceId'] === SECOND_WORKSPACE)).toHaveLength(
      1,
    );
  });

  it('a preview never promises a creation that would be refused: a workspace that has a subscription is refused', async () => {
    expect(await code(subscriptions.previewWorkspaceSubscription(fields()))).toBe('workspace_has_subscription');
  });

  // SAFETY: mutation check: made createWorkspaceSubscription record `fields.total` from the request when present -> this test failed (the audited total was AED 1, 100 fils)
  it('the client cannot set the amount: a total in the request is ignored and the plan sets AED 1,522.50', async () => {
    const forged = { ...fields({ workspaceId: '0190d4a2-0000-7000-8000-0000000000a3' }), total: aed(100) };
    await subscriptions.createWorkspaceSubscription({ operatorId: PIA, requestKey: KEY_3, fields: forged });
    const entries = await log('subscription.created');
    expect(entries.at(-1)?.after).toMatchObject({ subscriptionTotalMinor: 152_250 });
  });

  it('refuses a second subscription for a workspace under another request key, and a draft or unknown plan', async () => {
    expect(await code(start('0190d4a2-0000-7000-8000-0000000000c9'))).toBe('workspace_has_subscription');
    expect(await code(start('0190d4a2-0000-7000-8000-0000000000ca', { workspaceId: ARJUN, planId: draftId }))).toBe(
      'plan_not_on_sale',
    );
    expect(await code(start('0190d4a2-0000-7000-8000-0000000000cb', { workspaceId: ARJUN, planId: ARJUN }))).toBe(
      'plan_not_found',
    );
    expect(await count('billing.workspace_subscription')).toBe(3);
  });

  // AIV-P5-039: the feature master's Workspaces column.
  it('counts the workspaces on each plan, only once their subscription has started', async () => {
    // All three start on 1 Dec and today is 29 Nov.
    expect(await subscriptions.workspacesPerPlan()).toEqual({});
    now = new Date('2026-12-01T00:00:00.000Z');
    expect(await subscriptions.workspacesPerPlan()).toEqual({ [teamId]: 3 });
    now = new Date('2026-11-29T09:00:00.000Z');
  });

  // SAFETY: mutation check: priced on the UTC day -> this test failed (30 December was accepted)
  it('takes the start day from the Gulf: after Gulf midnight the day before is in the past', async () => {
    const workspaceId = '0190d4a2-0000-7000-8000-00000000a0e1';
    const preview = (startsOn: string) =>
      code(subscriptions.previewWorkspaceSubscription(fields({ workspaceId, startsOn })));
    now = new Date('2026-12-30T19:59:00.000Z');
    expect(await preview('2026-12-30')).toBeNull();
    now = new Date('2026-12-30T20:00:00.000Z');
    expect(await preview('2026-12-30')).toBe('starts_on_invalid');
    expect(await preview('2026-12-31')).toBeNull();
    now = new Date('2026-11-29T09:00:00.000Z');
  });

  it('refuses a workspace that does not exist, before any amount is made', async () => {
    expect(await code(start('0190d4a2-0000-7000-8000-0000000000cd', { workspaceId: GHOST }))).toBe(
      'workspace_not_found',
    );
    expect(await code(subscriptions.previewWorkspaceSubscription(fields({ workspaceId: GHOST })))).toBe(
      'workspace_not_found',
    );
  });

  it('a refused start audits nothing', async () => {
    const before = await count('audit.platform_entry');
    await code(start('0190d4a2-0000-7000-8000-0000000000cc', { workspaceId: ARJUN, startsOn: '2026-11-01' }));
    expect(await count('audit.platform_entry')).toBe(before);
  });

  it('the database refuses what the application would never write', async () => {
    await expect(insert({ members: 0 })).rejects.toThrow();
    await expect(insert({ period: 'weekly' })).rejects.toThrow();
    await expect(insert({ payment: 'card' })).rejects.toThrow();
    await expect(insert({ rate: 10_001 })).rejects.toThrow();
  });

  // SAFETY: mutation check: granted UPDATE and DELETE on billing.workspace_subscription to aivera_app -> this test failed (the app role could update and delete the row)
  it('a subscription never changes or goes: the app role has no UPDATE, DELETE or TRUNCATE', async () => {
    await expect(app.execute(sql`update billing.workspace_subscription set members = 99`)).rejects.toThrow();
    await expect(app.execute(sql`delete from billing.workspace_subscription`)).rejects.toThrow();
    await expect(app.execute(sql`truncate billing.workspace_subscription`)).rejects.toThrow();
  });
});

describe('A complimentary Plus (AIV-P5-028)', () => {
  const reason = 'University partnership: graduate cohort, 2026';

  it('needs an end date and a reason, and creates nothing without them', async () => {
    expect(await code(grant(SARA, '', reason))).toBe('ends_on_required');
    expect(await code(grant(SARA, '2027-02-28', ' '))).toBe('reason_required');
    expect(await code(grant(SARA, '2026-11-29', reason))).toBe('ends_on_invalid');
    expect(await count('billing.subscription')).toBe(0);
    expect(await log('subscription.complimentary_granted')).toHaveLength(0);
  });

  it('gives Plus through the last day, then Free, and audits the reason by account id', async () => {
    await grant(SARA, '2027-02-28', reason);
    expect(await billing.getEntitlements(SARA, SARA)).toMatchObject({
      plan: 'plus',
      plusUntil: new Date('2027-02-28T20:00:00.000Z'),
    });
    now = new Date('2027-02-28T19:59:00.000Z');
    expect((await billing.getEntitlements(SARA, SARA))?.plan).toBe('plus');
    now = new Date('2027-02-28T20:00:00.000Z');
    expect((await billing.getEntitlements(SARA, SARA))?.plan).toBe('free');
    now = new Date('2026-11-29T09:00:00.000Z');
    const [entry] = await log('subscription.complimentary_granted');
    expect(entry).toMatchObject({
      actor_id: PIA,
      note: reason,
      subject_type: 'candidate_account',
      subject_id: SARA,
      after: { subscriptionEndsOn: '2027-02-28' },
    });
    // Never a name or an email: the only candidate value is the opaque account id.
    expect(JSON.stringify(entry)).not.toMatch(/@/);
  });

  it('refuses an account that does not exist: it must already exist', async () => {
    expect(await code(grant(GHOST, '2027-02-28', reason))).toBe('account_not_found');
  });

  it('does not replace a Plus that is still on', async () => {
    expect(await code(grant(SARA, '2027-06-30', reason))).toBe('already_plus');
  });

  it('writes the candidate’s own row only: another account’s scope sees none of it', async () => {
    const own = await withCandidateAccount(app, SARA, (tx) => tx.execute(sql`select * from billing.subscription`));
    const other = await withCandidateAccount(app, ARJUN, (tx) => tx.execute(sql`select * from billing.subscription`));
    expect([own.length, other.length]).toEqual([1, 0]);
  });

  // SAFETY: mutation check: removed the per-account lock (`store.lock`) in grantComplimentaryPlus -> this test failed (the second grant resolved instead of answering already_plus)
  it('two grants for one account run one after the other: the second finds Plus and writes nothing', async () => {
    const ACCOUNT = '0190d4a2-0000-7000-8000-0000000000b3';
    const held = heldAudit();
    const grants = (db: Db, withAudit: Parameters<typeof createSubscriptions>[1]) =>
      createSubscriptions(db, withAudit, exists, () => now).grantComplimentaryPlus({
        operatorId: PIA,
        fields: { accountId: ACCOUNT, endsOn: '2027-02-28', reason },
      });
    const one = grants(app, held.audit);
    await held.atAudit;
    // Caught at once: it may refuse while `one` is still awaited, and Vitest fails the run on an unhandled rejection.
    const two = code(grants(app2, audit));
    await waitForLockWait();
    held.release();
    await one;
    expect(await two).toBe('already_plus');
    expect((await log('subscription.complimentary_granted')).filter((e) => e.subject_id === ACCOUNT)).toHaveLength(1);
  });

  // SAFETY: mutation check: put `stripeCustomerId: null` back in the upsert's `set` -> this test failed (the customer id was null)
  // SAFETY: mutation check: AIV-P4-005: dropped `stripeSubscriptionId: null` from the upsert's values -> this test failed (the old id was kept)
  it('keeps the Stripe customer of a subscription that has ended, and not the subscription, whose late events must not match', async () => {
    const ACCOUNT = '0190d4a2-0000-7000-8000-0000000000b4';
    await admin.execute(sql`insert into billing.subscription
      (candidate_account_id, plan, status, current_period_end, stripe_customer_id, stripe_subscription_id, created_at, updated_at)
      values (${ACCOUNT}, 'plus', 'ended', '2026-10-01T00:00:00Z', 'cus_synthetic', 'sub_synthetic', now(), now())`);
    await grant(ACCOUNT, '2027-02-28', reason);
    const [row] = await admin.execute<Record<string, string | null>>(
      sql`select plan, status, stripe_customer_id, stripe_subscription_id from billing.subscription where candidate_account_id = ${ACCOUNT}`,
    );
    expect(row).toEqual({
      plan: 'plus',
      status: 'cancel_at_period_end',
      stripe_customer_id: 'cus_synthetic',
      stripe_subscription_id: null,
    });
  });
});

const workspaceLog = (workspaceId: string) =>
  admin.execute<{
    actor_type: string;
    actor_id: string;
    note: string | null;
    subject_id: string;
    after: Record<string, unknown>;
    occurred_at: string;
  }>(sql`select actor_type, actor_id, note, subject_id, after, occurred_at from audit.entry
    where workspace_id = ${workspaceId} and action = 'subscription.created'`);
const rows = async () => [
  await count('billing.workspace_subscription'),
  await count('billing.subscription_addon'),
  await count('billing.subscription_override'),
  await count('audit.platform_entry'),
  await count('audit.entry'),
];

describe('Add-ons and agreed overrides (AIV-P5-041)', () => {
  const GULF = '0190d4a2-0000-7000-8000-0000000000a4';
  const OTHER = '0190d4a2-0000-7000-8000-0000000000a5';
  const KEY = '0190d4a2-0000-7000-8000-0000000000d4';
  const seats: Override = { featureKey: 'core.members', value: { kind: 'number', value: 14 }, endsOn: '2027-03-31' };
  const shortlist: Override = { featureKey: 'packs.client', value: { kind: 'on' }, endsOn: '2027-03-01' };
  let plusId = '';
  let reader: SubscriptionReader;

  const gulf = (over: Partial<WorkspaceSubscriptionFields> = {}) =>
    fields({
      workspaceId: GULF,
      planId: plusId,
      members: 12,
      addOns: ['interviews.live'],
      overrides: [seats, shortlist],
      ...over,
    });
  const create = (requestKey: string, over: Partial<WorkspaceSubscriptionFields> = {}) =>
    subscriptions.createWorkspaceSubscription({ operatorId: PIA, requestKey, fields: gulf(over) });
  beforeAll(async () => {
    const plans = createPlans(app, audit);
    plusId = await plans.createPlan({
      operatorId: PIA,
      fields: {
        ...team,
        name: 'Team with add-ons',
        features: {
          ...teamFeatures,
          'interviews.live': { kind: 'addon', price: aed(30_000) },
          'lang.arabic': { kind: 'addon', price: aed(40_000) },
        },
      },
    });
    await plans.putOnSale({ operatorId: PIA, planId: plusId, reason: 'Team with add-ons goes on sale' });
    reader = createSubscriptionReader(app, () => now);
  });

  it('previews AED 1,450 + 2 extra members AED 240 + the add-on AED 300 = AED 1,990 before VAT, writing nothing', async () => {
    const before = await rows();
    const invoice = await subscriptions.previewWorkspaceSubscription(gulf());
    expect(invoice).toMatchObject({
      base: aed(145_000),
      extra: { count: 2, amount: aed(24_000) },
      addOns: [{ key: 'interviews.live', amount: aed(30_000) }],
      net: aed(199_000),
      total: aed(208_950),
    });
    expect(await rows()).toEqual(before);
  });

  it.each([
    ['an override without an end date', { overrides: [{ ...shortlist, endsOn: '' }] }, 'override_ends_on_required'],
    ['no reason', { reason: ' ' }, 'reason_required'],
    ['a contact detail in the reason', { reason: 'Agreed with sara@example.com' }, 'reason_has_contact'],
    ['an add-on the plan does not offer', { addOns: ['packs.client'] }, 'addon_not_offered'],
  ])('refuses %s, and nothing changes', async (_name, over, expected) => {
    const before = await rows();
    expect(await code(create(KEY, over))).toBe(expected);
    expect(await rows()).toEqual(before);
  });

  // SAFETY: mutation check: recorded `fields.total` from the request when present -> this test failed (100 fils was audited)
  // SAFETY: mutation check: removed `store.recordWorkspace` from createWorkspaceSubscription -> this test failed (no entry in the workspace's log)
  it('stores them with their end dates and audits the actor, time and reason in both logs', async () => {
    const forged = { ...gulf(), total: aed(100), invoice: { total: aed(100) } };
    const { id } = await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: KEY,
      fields: forged,
    });
    expect(
      await admin.execute(sql`select feature_key from billing.subscription_addon where subscription_id = ${id}`),
    ).toEqual([{ feature_key: 'interviews.live' }]);
    expect(
      await admin.execute(sql`select feature_key, kind, number_value, ends_on::text as ends_on
        from billing.subscription_override where subscription_id = ${id} order by feature_key`),
    ).toEqual([
      { feature_key: 'core.members', kind: 'number', number_value: 14, ends_on: '2027-03-31' },
      { feature_key: 'packs.client', kind: 'on', number_value: null, ends_on: '2027-03-01' },
    ]);
    const chosen = {
      subscriptionAddons: 'interviews.live',
      subscriptionOverrides: 'core.members=14 to 2027-03-31, packs.client=on to 2027-03-01',
    };
    const platform = (await log('subscription.created')).find((e) => e.subject_id === id);
    // The amount is the server's: the forged total of AED 1 is ignored.
    expect(platform).toMatchObject({
      actor_id: PIA,
      note: 'Pilot agreement',
      after: { ...chosen, subscriptionTotalMinor: 208_950 },
    });
    const own = await workspaceLog(GULF);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({
      actor_type: 'operator',
      actor_id: PIA,
      note: 'Pilot agreement',
      subject_id: id,
      after: chosen,
    });
    expect(own[0]?.occurred_at).toBeTruthy();
  });

  it('agrees a quota the plan holds no value for, as for any feature added after the plan went on sale', async () => {
    // The plan is on sale and never changes, so a quota added to the master now has no value on it.
    await createFeatureMaster(app, audit).addFeature({
      operatorId: PIA,
      reason: 'A quota added after Team went on sale',
      feature: { key: 'intake.later', label: 'Added later', group: 'intake', type: 'monthly_quota', routes: ['/jobs'] },
    });
    const later: Override = { featureKey: 'intake.later', value: { kind: 'number', value: 300 }, endsOn: '2027-03-01' };
    const { id } = await create('0190d4a2-0000-7000-8000-0000000000d6', {
      workspaceId: '0190d4a2-0000-7000-8000-0000000000a6',
      overrides: [later],
    });
    expect(
      await admin.execute(sql`select feature_key, number_value from billing.subscription_override
        where subscription_id = ${id}`),
    ).toEqual([{ feature_key: 'intake.later', number_value: 300 }]);
  });

  it('confirming twice stores them once and audits once', async () => {
    const before = await rows();
    await create(KEY);
    expect(await rows()).toEqual(before);
  });

  it('a failed audit write of the workspace takes the subscription, its extras and the platform entry with it', async () => {
    const before = await rows();
    const failing = createSubscriptions(
      app,
      {
        recordPlatform: (...args) => audit.recordPlatform(...args),
        record: () => Promise.reject(new Error('audit down')),
      },
      exists,
      () => now,
    );
    await expect(
      failing.createWorkspaceSubscription({
        operatorId: PIA,
        requestKey: '0190d4a2-0000-7000-8000-0000000000d5',
        fields: gulf({ workspaceId: OTHER }),
      }),
    ).rejects.toThrow('audit down');
    expect(await rows()).toEqual(before);
  });

  // SAFETY: mutation check: made liveOverrides keep ended overrides -> this test failed (two were still live in April)
  it('reads the add-ons and the live overrides for a workspace; the plan value is back once one ends', async () => {
    const read = () => reader.extrasFor(GULF);
    expect(await read()).toMatchObject({ planId: plusId, members: 12, addOns: ['interviews.live'] });
    expect((await read())?.overrides).toHaveLength(2);
    now = new Date('2027-03-31T19:59:00.000Z');
    expect((await read())?.overrides).toEqual([seats]);
    now = new Date('2027-03-31T20:00:00.000Z');
    expect((await read())?.overrides).toEqual([]);
    now = new Date('2026-11-29T09:00:00.000Z');
    expect(await reader.extrasFor(OTHER)).toBeNull();
  });

  // AIV-P5-044. SAFETY: mutation check: counted from the plan alone (add-ons and overrides dropped) -> this test failed
  it('counts the workspaces that have each feature: a bought add-on and a live override count, an add-on on offer does not', async () => {
    now = new Date('2026-12-10T09:00:00.000Z');
    const running = Object.values(await subscriptions.workspacesPerPlan()).reduce((a, b) => a + b, 0);
    const counts = await subscriptions.workspacesPerFeature();
    // No plan here includes either, so only the subscriptions that bought the add-on or agreed the page have them.
    const bought = await count(`billing.subscription_addon where feature_key = 'interviews.live'`);
    const agreed = await count(`billing.subscription_override where feature_key = 'packs.client' and kind = 'on'`);
    expect([bought, agreed].every((n) => (n ?? 0) > 0)).toBe(true);
    expect(counts).toMatchObject({ 'interviews.live': bought, 'packs.client': agreed, 'evidence.checks': running });
    expect(counts['lang.arabic']).toBeUndefined();
    // The day after the override's last day the plan's value is back, with nothing having run.
    now = new Date('2027-03-02T09:00:00.000Z');
    expect((await subscriptions.workspacesPerFeature())['packs.client']).toBeUndefined();
    now = new Date('2026-11-29T09:00:00.000Z');
  });

  it('refuses a change of type for a feature that a workspace has an agreed value for', async () => {
    // `core.members` has no plan value, so only the override stops the change.
    const master = createFeatureMaster(app, audit);
    const members = (await master.list()).find((f) => f.key === 'core.members');
    expect(members).toBeDefined();
    const { key, ...rest } = members as NonNullable<typeof members>;
    await expect(
      master.editFeature({
        operatorId: PIA,
        reason: 'Members becomes a switch',
        key,
        fields: { ...rest, type: 'on_off' },
      }),
    ).rejects.toMatchObject({ code: 'type_in_use' });
  });

  it('the database refuses what the application would never write, and the app role cannot change or remove them', async () => {
    const [sub] = await admin.execute<{ id: string }>(
      sql`select id from billing.workspace_subscription where workspace_id = ${GULF}`,
    );
    const add = (key: string, kind: string, value: number | null) =>
      app.execute(sql`insert into billing.subscription_override (subscription_id, feature_key, kind, number_value, ends_on)
        values (${sub?.id}, ${key}, ${kind}, ${value}, '2027-01-01')`);
    await expect(add('made.up', 'on', null)).rejects.toThrow();
    await expect(add('api.access', 'number', null)).rejects.toThrow();
    await expect(add('api.access', 'addon', null)).rejects.toThrow();
    await expect(add('packs.client', 'off', null)).rejects.toThrow();
    await expect(
      app.execute(
        sql`insert into billing.subscription_addon (subscription_id, feature_key) values (${sub?.id}, 'interviews.live')`,
      ),
    ).rejects.toThrow();
    for (const table of ['billing.subscription_addon', 'billing.subscription_override']) {
      await expect(app.execute(sql.raw(`delete from ${table}`))).rejects.toThrow();
      await expect(app.execute(sql.raw(`update ${table} set feature_key = 'api.access'`))).rejects.toThrow();
      await expect(app.execute(sql.raw(`truncate ${table}`))).rejects.toThrow();
    }
  });
});

const GTP = '0190d4a2-0000-7000-8000-0000000000ab';
const changeKey = (n: number) => `0190d4a2-0000-7000-8000-0000000000e${n}`;
const changes = () => count('billing.subscription_change');
const planLog = () =>
  admin.execute<{ actor_type: string; actor_id: string; note: string; before: unknown; after: unknown }>(
    sql`select actor_type, actor_id, note, before, after from audit.entry
      where workspace_id = ${GTP} and action = 'workspace.plan_changed' order by occurred_at`,
  );

/** The day a change would start today, as the dialog's preview gives it: renewals are on the 1st here. */
const startDay = (when: PlanChangeFields['when']) =>
  when === 'now'
    ? now.toISOString().slice(0, 10)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);

describe('Change plan or seats (AIV-P5-057)', () => {
  let businessId = '';
  let reader: SubscriptionReader;
  const change = (over: Partial<PlanChangeFields> = {}): PlanChangeFields => ({
    workspaceId: GTP,
    planId: businessId,
    members: 25,
    when: 'renewal',
    ...over,
  });
  const confirm = (n: number, basedOn: number, over: Partial<PlanChangeFields> = {}, console_ = subscriptions) =>
    console_.changePlan({
      operatorId: PIA,
      requestKey: changeKey(n),
      basedOn,
      effectiveOn: startDay(change(over).when),
      reason: 'Agreed on a call with the workspace admin',
      fields: change(over),
    });
  beforeAll(async () => {
    now = new Date('2026-11-01T09:00:00.000Z');
    const plans = createPlans(app, audit);
    // Earlier tests add features to the master; a plan needs a value for every one.
    const master = await createFeatureMaster(app, audit).list();
    const added = master
      .filter((f) => !(f.key in teamFeatures) && !['core.members', 'core.jobs'].includes(f.key))
      .map((f) => [
        f.key,
        f.type === 'limit' || f.type === 'monthly_quota' ? { kind: 'number', value: 1 } : { kind: 'off' },
      ]);
    businessId = await plans.createPlan({
      operatorId: PIA,
      fields: {
        ...team,
        name: 'Business',
        price: aed(395_000),
        membersIncluded: 30,
        features: { ...teamFeatures, ...Object.fromEntries(added) },
      },
    });
    await plans.putOnSale({ operatorId: PIA, planId: businessId, reason: 'Business goes on sale for the pilot' });
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: changeKey(0),
      fields: fields({ workspaceId: GTP, startsOn: '2026-11-01' }),
    });
    // Team, 10 seats, renewing 1 December, with 5 in use.
    now = new Date('2026-11-20T09:00:00.000Z');
    seatsInUse = 5;
    reader = createSubscriptionReader(app, () => now);
  });

  afterAll(() => {
    seatsInUse = 0;
    now = new Date('2026-11-29T09:00:00.000Z');
  });

  // SAFETY: mutation check: removed the seat floor in changeOf (application/subscriptions.ts) -> this test failed
  it('Scenario: Seats cannot go below seats in use, and nothing changes', async () => {
    for (const work of [subscriptions.previewPlanChange(change({ members: 4 })), confirm(1, 0, { members: 4 })])
      await expect(work).rejects.toMatchObject({ code: 'seats_in_use', seatsInUse: 5 });
    expect(await changes()).toBe(0);
    expect(await planLog()).toEqual([]);
  });

  it('Scenario: the preview shows AED 3,950.00 before VAT instead of AED 1,450.00, writing nothing', async () => {
    expect(await subscriptions.previewPlanChange(change())).toEqual({
      from: { planName: 'Team', members: 10 },
      to: { planName: 'Business', members: 25 },
      effectiveOn: '2026-12-01',
      renewsOn: '2026-12-01',
      currentNext: aed(145_000),
      next: aed(395_000),
      replaces: null,
      endedAddOns: [],
      basedOn: 0,
    });
    expect(await changes()).toBe(0);
  });

  it('refuses a draft plan, the same terms, a stale preview and a missing reason', async () => {
    await expect(confirm(1, 0, { planId: draftId })).rejects.toMatchObject({ code: 'plan_not_on_sale' });
    await expect(confirm(1, 0, { planId: teamId, members: 10 })).rejects.toMatchObject({ code: 'unchanged' });
    await expect(confirm(1, 3)).rejects.toMatchObject({ code: 'changed' });
    await expect(
      subscriptions.changePlan({
        operatorId: PIA,
        requestKey: changeKey(1),
        basedOn: 0,
        effectiveOn: '2026-12-01',
        reason: ' ',
        fields: change(),
      }),
    ).rejects.toMatchObject({ code: 'reason_required' });
    expect(await changes()).toBe(0);
  });

  // SAFETY: mutation check: removed the workspace's recordWorkspace call in changePlan -> this test failed
  it('Scenario: at the next renewal it is stored once, audited in both logs, and applies by the clock alone', async () => {
    // Both logs or neither: a failed workspace entry takes the change and the platform entry with it.
    const platformBefore = await log('workspace.plan_changed');
    const failing = createSubscriptions(
      app,
      { recordPlatform: (...args) => audit.recordPlatform(...args), record: () => Promise.reject(new Error('down')) },
      exists,
      () => now,
    );
    await expect(confirm(1, 0, {}, failing)).rejects.toThrow('down');
    expect(await changes()).toBe(0);
    expect(await log('workspace.plan_changed')).toEqual(platformBefore);

    // A request that sends an amount changes nothing: the server computes it from the plan.
    // SAFETY: mutation check: made changePlan record a sent amount instead of the plan's -> this test failed
    await confirm(1, 0, { nextInvoiceAmountMinor: 100 } as Partial<PlanChangeFields>);
    await confirm(1, 0); // confirmed twice
    expect(await changes()).toBe(1);
    const before = { subscriptionPlanId: teamId, subscriptionMembers: 10 };
    const after = { subscriptionPlanId: businessId, subscriptionMembers: 25, subscriptionEffectiveOn: '2026-12-01' };
    expect(await planLog()).toEqual([
      { actor_type: 'operator', actor_id: PIA, note: 'Agreed on a call with the workspace admin', before, after },
    ]);
    expect(await log('workspace.plan_changed')).toEqual([
      expect.objectContaining({
        actor_id: PIA,
        subject_id: GTP,
        after: { ...after, subscriptionTotalMinor: 414_750, subscriptionCurrency: 'AED' },
      }),
    ]);

    expect(await reader.extrasFor(GTP)).toMatchObject({ planId: teamId, members: 10 });
    expect(await subscriptions.subscriptionOf(GTP)).toMatchObject({
      planName: 'Team',
      members: 10,
      renewsOn: '2026-12-01',
      pending: { planName: 'Business', members: 25, effectiveOn: '2026-12-01' },
      basedOn: 1,
    });
    now = new Date('2026-12-01T00:00:00.000Z');
    expect(await reader.extrasFor(GTP)).toMatchObject({ planId: businessId, members: 25 });
    expect(await subscriptions.subscriptionOf(GTP)).toMatchObject({
      planName: 'Business',
      members: 25,
      renewsOn: '2027-01-01',
      pending: null,
    });
    expect((await subscriptions.workspacesPerPlan())[businessId]).toBe(1);
  });

  it('"Now" applies from today and supersedes a change still to come', async () => {
    now = new Date('2026-12-10T09:00:00.000Z');
    await confirm(2, 1, { planId: teamId, members: 12 }); // at the renewal of 1 January
    await confirm(3, 2, { planId: teamId, members: 6, when: 'now' });
    expect(await reader.extrasFor(GTP)).toMatchObject({ planId: teamId, members: 6 });
    now = new Date('2027-01-01T00:00:00.000Z');
    expect(await reader.extrasFor(GTP)).toMatchObject({ planId: teamId, members: 6 });
  });

  it('refuses a workspace with no subscription', async () => {
    await expect(subscriptions.previewPlanChange(change({ workspaceId: GHOST }))).rejects.toMatchObject({
      code: 'no_subscription',
    });
  });

  it('the app role adds changes and reads them, and cannot change or remove one, also after an upgrade', async () => {
    // An existing database that had lost the grant gets it back from grants.sql on the next migrate.
    await admin.execute(sql`revoke select, insert on billing.subscription_change from aivera_app`);
    execFileSync(process.execPath, [dbCli, 'migrate'], {
      env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
    });
    expect(await app.execute(sql`select count(*) from billing.subscription_change`)).toHaveLength(1);
    now = new Date('2027-01-02T09:00:00.000Z');
    await confirm(4, 3, { planId: teamId, members: 8, when: 'now' });
    for (const statement of [
      'update billing.subscription_change set members = 1',
      'delete from billing.subscription_change',
      'truncate billing.subscription_change',
    ])
      await expect(app.execute(sql.raw(statement))).rejects.toThrow();
  });

  // B1: "from" is today's plan and seats, and a change still to come is named, never dropped in silence.
  // SAFETY: mutation check: took `from` from the renewal day's terms (changeOf) -> this test failed
  it('with a change pending, the preview starts from today and says it replaces it, or cancels it', async () => {
    now = new Date('2027-01-10T09:00:00.000Z');
    await confirm(5, 4, { planId: businessId, members: 25 }); // pending, at the renewal of 1 February
    const today = { planName: 'Team', members: 8 };
    const business = { planName: 'Business', members: 25, effectiveOn: '2027-02-01' };
    expect(await subscriptions.previewPlanChange(change({ planId: teamId, members: 9, when: 'now' }))).toMatchObject({
      from: today,
      replaces: { ...business, cancels: false },
      currentNext: aed(395_000),
    });
    expect(await subscriptions.previewPlanChange(change({ planId: teamId, members: 8 }))).toMatchObject({
      from: today,
      to: today,
      replaces: { ...business, cancels: true },
    });
    await expect(confirm(6, 5, { planId: businessId, members: 25 })).rejects.toMatchObject({ code: 'unchanged' });
    await confirm(6, 5, { planId: teamId, members: 8 });
    expect((await subscriptions.subscriptionOf(GTP))?.pending).toBeNull();
    now = new Date('2027-02-01T00:00:00.000Z');
    expect(await reader.extrasFor(GTP)).toMatchObject({ planId: teamId, members: 8 });
  });

  // B2: what is confirmed is what was shown, the start day included.
  // SAFETY: mutation check: removed the effectiveOn comparison from changePlan -> this test failed
  it('a preview made before a renewal and confirmed after it is refused, and nothing is written', async () => {
    now = new Date('2027-02-28T19:59:00.000Z');
    const lateFields = change({ planId: teamId, members: 9 });
    const { basedOn, effectiveOn } = await subscriptions.previewPlanChange(lateFields);
    expect(effectiveOn).toBe('2027-03-01');
    now = new Date('2027-02-28T20:00:00.000Z');
    const before = await changes();
    await expect(
      subscriptions.changePlan({
        operatorId: PIA,
        requestKey: changeKey(7),
        basedOn,
        effectiveOn,
        reason: 'Agreed on a call with the workspace admin',
        fields: lateFields,
      }),
    ).rejects.toMatchObject({ code: 'changed' });
    expect(await changes()).toBe(before);
  });

  // S1. SAFETY: mutation check: filtered the add-ons by the latest applied change only (addOnsHeld) -> this test failed
  it('an add-on a change dropped stays dropped when the workspace moves back to the plan that offers it', async () => {
    const workspaceId = '0190d4a2-0000-7000-8000-0000000000ac';
    const [plus] = await admin.execute<{ id: string }>(
      sql`select id from billing.plan where name = 'Team with add-ons'`,
    );
    const planId = plus?.id ?? '';
    now = new Date('2027-03-05T09:00:00.000Z');
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000ea',
      fields: fields({ workspaceId, planId, startsOn: '2027-03-05', addOns: ['interviews.live'] }),
    });
    expect((await reader.extrasFor(workspaceId))?.addOns).toEqual(['interviews.live']);
    const dropping = await subscriptions.previewPlanChange(change({ workspaceId, members: 10, when: 'now' }));
    expect(dropping.endedAddOns).toHaveLength(1);
    await confirm(8, 0, { workspaceId, members: 10, when: 'now' });
    await confirm(9, 1, { workspaceId, planId, members: 10, when: 'now' });
    expect(await reader.extrasFor(workspaceId)).toMatchObject({ planId, addOns: [] });
    expect((await subscriptions.previewPlanChange(change({ workspaceId, planId, members: 11 }))).next).toEqual(
      aed(157_000),
    );
  });

  // SAFETY: mutation check: read recordedOn as the UTC day -> this test failed (the add-on was held again)
  it('a change made just after Gulf midnight on a booked change’s day does not undo that the booked one applied', async () => {
    const workspaceId = '0190d4a2-0000-7000-8000-00000000a0d1';
    const [plus] = await admin.execute<{ id: string }>(
      sql`select id from billing.plan where name = 'Team with add-ons'`,
    );
    const planId = plus?.id ?? '';
    now = new Date('2027-03-05T09:00:00.000Z');
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-00000000a0d2',
      fields: fields({ workspaceId, planId, startsOn: '2027-03-05', addOns: ['interviews.live'] }),
    });
    const record = async (requestKey: string, basedOn: number, over: Partial<PlanChangeFields>) => {
      const wanted = change({ workspaceId, members: 10, ...over });
      const { effectiveOn } = await subscriptions.previewPlanChange(wanted);
      const reason = 'Agreed on a call with the workspace admin';
      await subscriptions.changePlan({ operatorId: PIA, requestKey, basedOn, effectiveOn, reason, fields: wanted });
    };
    // Booked for 5 April: a plan without the add-on.
    await record('0190d4a2-0000-7000-8000-00000000a0d3', 0, { when: 'renewal' });
    now = new Date('2027-04-04T20:00:00.000Z');
    await record('0190d4a2-0000-7000-8000-00000000a0d4', 1, { planId, when: 'now' });
    expect(await reader.extrasFor(workspaceId)).toMatchObject({ planId, addOns: [] });
    now = new Date('2027-03-05T09:00:00.000Z');
  });

  // S2. SAFETY: mutation check: removed `await onSubscribed(...)` from createWorkspaceSubscription -> this test failed
  it('subscribing clears the trial’s end day, in the subscription’s own transaction', async () => {
    const workspaces = createWorkspaces(app, audit);
    const { id } = await workspaces.createWorkspace({
      name: 'Trial Agency (example)',
      company: 'Trial Agency (example)',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: SARA,
    });
    await admin.execute(sql`update workspaces.workspace set trial_ends_on = '2027-03-10' where id = ${id}`);
    const endsOn = async () =>
      (
        await admin.execute<{ d: string | null }>(sql`select trial_ends_on::text as d from workspaces.workspace
        where id = ${id}`)
      )[0]?.d;
    const real = createSubscriptions(app, audit, { ...exists, onSubscribed: endTrialAsSystem }, () => now);
    const subscribe = (on: SubscriptionConsole) =>
      on.createWorkspaceSubscription({
        operatorId: PIA,
        requestKey: '0190d4a2-0000-7000-8000-0000000000eb',
        fields: fields({ workspaceId: id, startsOn: '2027-03-05' }),
      });
    const failing = createSubscriptions(
      app,
      { recordPlatform: (...args) => audit.recordPlatform(...args), record: () => Promise.reject(new Error('down')) },
      { ...exists, onSubscribed: endTrialAsSystem },
      () => now,
    );
    await expect(subscribe(failing)).rejects.toThrow('down');
    expect(await endsOn()).toBe('2027-03-10');
    await subscribe(real);
    expect(await endsOn()).toBeNull();
  });
});

const written = async () => [
  await count('billing.subscription_change'),
  await count('audit.platform_entry'),
  await count('audit.entry'),
];

describe('Change plan from the console is for operators only (AIV-P5-057)', () => {
  // SAFETY: mutation check: removed the operator check (forbidden() in platformOperator) -> the 403 test failed (the change was made)
  it('a signed-in non-operator gets 403, and no change and no audit entry is written', async () => {
    const today = gulfDay(new Date());
    const { id } = await createWorkspaces(app, audit).createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: SARA,
    });
    await createSubscriptions(app, audit, exists, () => new Date()).createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000ec',
      fields: fields({ workspaceId: id, startsOn: today }),
    });
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', urlFor('aivera_app'));
    vi.stubEnv('PILOT_MODE', 'off');
    vi.stubEnv('PLATFORM_OPERATOR_EMAILS', 'pia.operator@example.com');
    const action = join(import.meta.dirname, '../../../apps/web/src/features/ops/services/account.ts');
    const { confirmWorkspacePlanChange } = await import(/* @vite-ignore */ action);
    const before = await written();
    session.userId = SARA;
    // A request an operator could confirm as it stands: a seat change from today.
    await expect(
      confirmWorkspacePlanChange({
        workspaceId: id,
        planId: teamId,
        members: 12,
        when: 'now',
        requestKey: '0190d4a2-0000-7000-8000-0000000000ed',
        basedOn: 0,
        effectiveOn: today,
        reason: 'Agreed on a call with the workspace admin',
      }),
    ).rejects.toThrow('NEXT_403');
    expect(await written()).toEqual(before);
    vi.unstubAllEnvs();
  });
});

// AIV-P5-079: an operator ends a workspace's subscription on a day. Team here has the client shortlist page; "Starter",
// the default plan, does not. Synthetic ids only.
const ENDING = '0190d4a2-0000-7000-8000-0000000000ba';
const NEVER_SUBSCRIBED = '0190d4a2-0000-7000-8000-0000000000bb';
const stored = async (workspaceId = ENDING) =>
  (
    await admin.execute<{ status: string; ends_on: string | null }>(
      sql`select status, ends_on::text from billing.workspace_subscription where workspace_id = ${workspaceId}`,
    )
  )[0];
const endLogs = async () => [
  ...(await admin.execute<{ actor_id: string; note: string; after: Record<string, unknown> }>(
    sql`select actor_id, note, after from audit.platform_entry where action = 'subscription.ended'`,
  )),
  ...(await admin.execute<{ actor_id: string; note: string; after: Record<string, unknown> }>(
    sql`select actor_id, note, after from audit.entry where action = 'subscription.ended'`,
  )),
];

const reads = () => createEntitlements(app, { pilot: false, now: () => now });

describe('End a workspace subscription (AIV-P5-079)', () => {
  const reason = 'Agreed with the workspace admin on a call';
  const end = (endsOn: string, over: { workspaceId?: string; reason?: string } = {}, console_ = subscriptions) =>
    console_.endSubscription({
      operatorId: PIA,
      reason: over.reason ?? reason,
      fields: { workspaceId: over.workspaceId ?? ENDING, endsOn },
    });

  beforeAll(async () => {
    now = new Date('2026-12-20T09:00:00.000Z');
    const plans = createPlans(app, audit);
    // Earlier tests add features to the master; a plan needs a value for every one.
    const master = await createFeatureMaster(app, audit).list();
    const added = Object.fromEntries(
      master
        .filter((f) => !(f.key in teamFeatures) && !['core.members', 'core.jobs'].includes(f.key))
        .map((f) => [
          f.key,
          f.type === 'limit' || f.type === 'monthly_quota'
            ? { kind: 'number' as const, value: 1 }
            : { kind: 'off' as const },
        ]),
    );
    const plan = async (name: string, features: PlanFeatures) => {
      const id = await plans.createPlan({
        operatorId: PIA,
        fields: { ...team, name, features: { ...added, ...features } },
      });
      await plans.putOnSale({ operatorId: PIA, planId: id, reason: 'Goes on sale for the test' });
      return id;
    };
    const withClientPage = await plan('Team with client page', { ...teamFeatures, 'packs.client': { kind: 'on' } });
    const starter = await plan('Starter', { ...teamFeatures, 'evidence.checks': { kind: 'number', value: 50 } });
    await plans.setDefaultPlan({ operatorId: PIA, planId: starter, isDefault: true, reason: 'Default for the test' });
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000bc',
      fields: fields({ workspaceId: ENDING, planId: withClientPage, startsOn: '2026-12-20' }),
    });
  });

  afterAll(() => {
    now = new Date('2026-11-29T09:00:00.000Z');
  });

  it('Scenario: A past date or a missing reason is refused, and nothing changes', async () => {
    const before = [await stored(), await written()];
    expect(await code(end('2026-12-19'))).toBe('ends_on_invalid');
    expect(await code(end('2026-02-30'))).toBe('ends_on_invalid');
    expect(await code(end(''))).toBe('ends_on_required');
    expect(await code(end('2027-01-01', { reason: 'too short' }))).toBe('reason_required');
    expect(await code(end('2027-01-01', { reason: 'Write to sara.alqahtani@example.com' }))).toBe('reason_has_contact');
    expect(await code(end('2027-01-01', { workspaceId: NEVER_SUBSCRIBED }))).toBe('no_subscription');
    expect([await stored(), await written()]).toEqual(before);
    expect(before[0]).toEqual({ status: 'active', ends_on: null });
  });

  it('the preview names the plan read from that day and what locks, and writes nothing', async () => {
    const before = [await stored(), await written()];
    expect(await subscriptions.previewEndSubscription({ workspaceId: ENDING, endsOn: '2027-01-01' })).toEqual({
      planName: 'Team with client page',
      endsOn: '2027-01-01',
      defaultPlanName: 'Starter',
      locks: [
        { key: 'evidence.checks', label: expect.any(String), to: 50 },
        { key: 'packs.client', label: expect.any(String), to: 'off' },
      ],
    });
    expect([await stored(), await written()]).toEqual(before);
  });

  // SAFETY: mutation check: recorded the audit entries before the update in endSubscription -> this test failed (still active when audited)
  it('a failed audit write of the workspace takes the end and the platform entry with it; the audit is written last', async () => {
    const before = [await stored(), await written()];
    const failing = createSubscriptions(
      app,
      {
        recordPlatform: (...args) => audit.recordPlatform(...args),
        record: () => Promise.reject(new Error('audit down')),
      },
      exists,
      () => now,
    );
    await expect(end('2027-01-01', {}, failing)).rejects.toThrow('audit down');
    expect([await stored(), await written()]).toEqual(before);
    // What the platform entry's own transaction sees when it is written: the end is already stored.
    let seen: unknown;
    const watching = createSubscriptions(
      app,
      {
        recordPlatform: async (entry, tx) => {
          [seen] = await (tx ?? app).execute(
            sql`select status from billing.workspace_subscription where workspace_id = ${ENDING}`,
          );
          throw new Error('stop here');
        },
        record: (...args) => audit.record(...args),
      },
      exists,
      () => now,
    );
    await expect(end('2027-01-01', {}, watching)).rejects.toThrow('stop here');
    expect(seen).toEqual({ status: 'ended' });
    expect([await stored(), await written()]).toEqual(before);
  });

  // SAFETY: mutation check: read no end day in findSubscriptionExtras (endsOn: null) -> this test failed (still the plan on 1 January)
  // SAFETY: mutation check: made subscriptionRuns stop at once when an end is recorded -> this test failed (the default plan on 31 December)
  it('Scenario: End on a date: the plan is read through 31 December and the default plan from 1 January', async () => {
    await end('2027-01-01');
    expect(await stored()).toEqual({ status: 'ended', ends_on: '2027-01-01' });
    const logs = await endLogs();
    expect(logs).toHaveLength(2);
    for (const entry of logs)
      expect(entry).toMatchObject({ actor_id: PIA, note: reason, after: { subscriptionEndsOn: '2027-01-01' } });

    now = new Date('2026-12-31T19:59:00.000Z');
    expect((await reads().entitlementsFor(ENDING))['packs.client']).toEqual({ kind: 'on', source: 'plan' });
    expect(await reads().check(ENDING, 'packs.client')).toBe('allowed');
    const onPlan = await subscriptions.workspacesPerPlan();

    for (const at of ['2026-12-31T20:00:00.000Z', '2027-01-01T00:00:00.000Z', '2027-01-02T09:00:00.000Z']) {
      now = new Date(at);
      const from = await reads().entitlementsFor(ENDING);
      expect(from['packs.client']).toEqual({ kind: 'off', source: 'default-plan' });
      expect(from['evidence.checks']).toEqual({ kind: 'quota', value: 50, source: 'default-plan' });
      expect(await reads().check(ENDING, 'packs.client')).toBe('feature_not_in_plan');
    }
    // It is on no plan any more, and the subscription itself is still on record. Its own plan's count, not the total:
    // other tests start a subscription on the real day, which falls between these two days from 1 January 2027.
    const after = await subscriptions.workspacesPerPlan();
    const ownPlan = (await createPlans(app, audit).list()).find((p) => p.name === 'Team with client page')?.id ?? '';
    expect(after[ownPlan] ?? 0).toBe((onPlan[ownPlan] ?? 0) - 1);
    expect(await subscriptions.subscriptionOf(ENDING)).toMatchObject({ endsOn: '2027-01-01' });
    now = new Date('2026-12-20T09:00:00.000Z');
  });

  it('a change still to come on the end day or later is no longer shown: it will never apply', async () => {
    const workspaceId = '0190d4a2-0000-7000-8000-0000000000be';
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000bf',
      fields: fields({ workspaceId, startsOn: '2026-12-20' }),
    });
    const change = { workspaceId, planId: teamId, members: 12, when: 'renewal' as const };
    const { basedOn, effectiveOn } = await subscriptions.previewPlanChange(change);
    await subscriptions.changePlan({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000c0',
      basedOn,
      effectiveOn,
      reason,
      fields: change,
    });
    expect((await subscriptions.subscriptionOf(workspaceId))?.pending).toMatchObject({ members: 12, effectiveOn });
    await end('2027-01-05', { workspaceId });
    expect(effectiveOn > '2027-01-05').toBe(true);
    expect(await subscriptions.subscriptionOf(workspaceId)).toMatchObject({ endsOn: '2027-01-05', pending: null });
    // Nor is it the plan once its day has passed: it never applied.
    now = new Date(`${effectiveOn}T09:00:00.000Z`);
    expect(await subscriptions.subscriptionOf(workspaceId)).toMatchObject({ members: 10, pending: null });
    now = new Date('2026-12-20T09:00:00.000Z');
  });

  // SAFETY: mutation check: read the terms of the end day itself in endOf -> this test failed (the booked seats were previewed)
  it('ending on the day of a booked change previews and audits the terms that last counted, not the change', async () => {
    const workspaceId = '0190d4a2-0000-7000-8000-00000000a0c1';
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-00000000a0c2',
      fields: fields({ workspaceId, startsOn: '2026-12-20' }),
    });
    const withClientPage = (await createPlans(app, audit).list()).find((p) => p.name === 'Team with client page');
    const change = { workspaceId, planId: withClientPage?.id ?? '', members: 10, when: 'renewal' as const };
    const { basedOn, effectiveOn } = await subscriptions.previewPlanChange(change);
    await subscriptions.changePlan({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-00000000a0c3',
      basedOn,
      effectiveOn,
      reason,
      fields: change,
    });
    // Team has no client page, so ending on the change's own day takes none away.
    const preview = await subscriptions.previewEndSubscription({ workspaceId, endsOn: effectiveOn });
    expect(preview.planName).toBe('Team');
    expect(preview.locks.map((lock) => lock.key)).not.toContain('packs.client');
    await end(effectiveOn, { workspaceId });
    const [entry] = await admin.execute<{ after: Record<string, unknown> }>(
      sql`select after from audit.entry where workspace_id = ${workspaceId} and action = 'subscription.ended'`,
    );
    expect(entry?.after).toMatchObject({ subscriptionPlanId: teamId, subscriptionEndsOn: effectiveOn });
  });

  it('an end is recorded once: a second end and a change of plan are refused, and nothing is written', async () => {
    const before = [await stored(), await written()];
    expect(await code(end('2027-02-01'))).toBe('already_ended');
    expect(
      await code(subscriptions.previewPlanChange({ workspaceId: ENDING, planId: teamId, members: 12, when: 'now' })),
    ).toBe('already_ended');
    expect([await stored(), await written()]).toEqual(before);
  });

  // SAFETY: mutation check: granted UPDATE on every column of billing.workspace_subscription -> this test failed (members changed)
  it('the app role can set the end and nothing else, never without its day, and cannot remove the row', async () => {
    const set = (assignment: ReturnType<typeof sql>) =>
      app.execute(sql`update billing.workspace_subscription set ${assignment} where workspace_id = ${ENDING}`);
    await expect(set(sql`members = 99`)).rejects.toMatchObject({ code: '42501' });
    await expect(set(sql`plan_id = ${teamId}`)).rejects.toMatchObject({ code: '42501' });
    await expect(set(sql`starts_on = '2020-01-01'`)).rejects.toMatchObject({ code: '42501' });
    // An end keeps its day, and the status is one of the two (check violations).
    await expect(set(sql`ends_on = null`)).rejects.toMatchObject({ code: '23514' });
    await expect(set(sql`status = 'paused'`)).rejects.toMatchObject({ code: '23514' });
    await expect(app.execute(sql`delete from billing.workspace_subscription`)).rejects.toMatchObject({ code: '42501' });
    // Every subscription started before this release is active with no end day.
    expect(await stored(SAMPLE_LOGISTICS)).toEqual({ status: 'active', ends_on: null });
  });

  // SAFETY: mutation check: removed the operator check (forbidden() in platformOperator) -> the 403 case failed (the end was stored)
  // SAFETY: mutation check: called platformOperator instead of billingConsole in endWorkspaceSubscription -> the pilot case failed (the end was stored)
  it('Scenario: Only operators end a subscription, and the pilot ends nothing', async () => {
    const today = gulfDay(new Date());
    const { id } = await createWorkspaces(app, audit).createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: SARA,
    });
    await createSubscriptions(app, audit, exists, () => new Date()).createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000bd',
      fields: fields({ workspaceId: id, startsOn: today }),
    });
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', urlFor('aivera_app'));
    vi.stubEnv('PILOT_MODE', 'off');
    // The web app reads its environment once, so each setting loads the action afresh.
    const action = join(import.meta.dirname, '../../../apps/web/src/features/ops/services/account.ts');
    const withEnv = async (operators: string, pilot: 'on' | 'off') => {
      vi.stubEnv('PLATFORM_OPERATOR_EMAILS', operators);
      vi.stubEnv('PILOT_MODE', pilot);
      vi.resetModules();
      return import(/* @vite-ignore */ action);
    };
    const request = { workspaceId: id, endsOn: today };
    const before = [await stored(id), await written()];
    session.userId = SARA;
    // A request an operator could confirm as it stands.
    const refused = await withEnv('pia.operator@example.com', 'off');
    await expect(refused.confirmSubscriptionEnd({ ...request, reason })).rejects.toThrow('NEXT_403');
    await expect(refused.previewSubscriptionEnd(request)).rejects.toThrow('NEXT_403');
    // The same person as an operator while the pilot runs: not found, and still nothing written.
    const pilot = await withEnv('sara.alqahtani@example.com', 'on');
    await expect(pilot.confirmSubscriptionEnd({ ...request, reason })).rejects.toThrow('NEXT_404');
    await expect(pilot.previewSubscriptionEnd(request)).rejects.toThrow('NEXT_404');
    expect([await stored(id), await written()]).toEqual(before);
    expect(before[0]).toEqual({ status: 'active', ends_on: null });
    // With the pilot on nothing is locked, whatever is stored.
    expect(await createEntitlements(app, { pilot: true }).check(ENDING, 'packs.client')).toBe('allowed');
    // Control: the operator, pilot off, ends it.
    const allowed = await withEnv('sara.alqahtani@example.com', 'off');
    expect(await allowed.confirmSubscriptionEnd({ ...request, reason })).toEqual({ ok: true, value: undefined });
    expect(await stored(id)).toEqual({ status: 'ended', ends_on: today });
    vi.unstubAllEnvs();
  });
});

const consoleWith = () =>
  createSubscriptions(
    app,
    audit,
    { ...exists, onSubscribed: endTrialAsSystem, restoreTrial: restoreTrialAsSystem },
    () => now,
  );
const newWorkspace = async () =>
  (
    await createWorkspaces(app, audit).createWorkspace({
      name: 'Undo Agency (example)',
      company: 'Undo Agency (example)',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: SARA,
    })
  ).id;
const trialOf = async (id: string) =>
  (
    await admin.execute<{ d: string | null }>(
      sql`select trial_ends_on::text as d from workspaces.workspace where id = ${id}`,
    )
  )[0]?.d;
const subscribe = (workspaceId: string, requestKey: string, planId = teamId) =>
  consoleWith().createWorkspaceSubscription({
    operatorId: PIA,
    requestKey,
    fields: fields({ workspaceId, planId, startsOn: '2027-03-01' }),
  });
describe('Taking back an end, a trial that comes back, and a deleted plan (AIV-P2-240)', () => {
  const reason = 'The customer changed their mind';
  beforeAll(() => {
    now = new Date('2027-03-01T09:00:00.000Z');
  });
  afterAll(() => {
    now = new Date('2026-11-29T09:00:00.000Z');
  });

  // SAFETY: mutation check: removed the `end_arrived` refusal from cancelSubscriptionEnd -> this test failed (taken back)
  // SAFETY: mutation check: counted a plan's workspaces on the UTC day (previewDeletePlan) -> this test failed (no change)
  it('takes a planned end back until its day, and audits both logs', async () => {
    const id = await newWorkspace();
    await subscribe(id, '0190d4a2-0000-7000-8000-00000000b001');
    const cancel = (endsOn: string) =>
      consoleWith().cancelSubscriptionEnd({ operatorId: PIA, workspaceId: id, endsOn, reason });
    expect(await code(cancel('2027-03-10'))).toBe('no_planned_end');
    await consoleWith().endSubscription({
      operatorId: PIA,
      reason,
      fields: { workspaceId: id, endsOn: '2027-03-10' },
    });
    expect(await code(cancel('2027-03-11'))).toBe('changed');
    // Midnight in the Gulf (ADR-023 point 23), not in UTC.
    now = new Date('2027-03-09T20:00:00.000Z');
    expect(await code(cancel('2027-03-10'))).toBe('end_arrived');
    // The plan's own count of workspaces turns at the same moment.
    const onTeam = async () => (await createPlans(app, audit, () => now).previewDeletePlan(teamId)).workspaces;
    const after = await onTeam();
    now = new Date('2027-03-09T19:59:00.000Z');
    expect(await onTeam()).toBe(after + 1);
    await cancel('2027-03-10');
    expect(await consoleWith().subscriptionOf(id)).toMatchObject({ endsOn: null });
    const logs = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from audit.entry where workspace_id = ${id} and action = 'subscription.end_cancelled'`,
    );
    expect(logs[0]?.n).toBe(1);
    expect(await log('subscription.end_cancelled')).toHaveLength(1);
    now = new Date('2027-03-01T09:00:00.000Z');
  });

  // SAFETY: mutation check: removed the restoreTrial call from deleteSubscription -> this test failed (no trial)
  it('gives the trial back if its last day has not passed, and not once it has', async () => {
    for (const [trial, back, key] of [
      ['2027-03-10', '2027-03-10', '0190d4a2-0000-7000-8000-00000000b002'],
      ['2027-02-28', null, '0190d4a2-0000-7000-8000-00000000b003'],
    ] as const) {
      const id = await newWorkspace();
      await admin.execute(sql`update workspaces.workspace set trial_ends_on = ${trial} where id = ${id}`);
      await subscribe(id, key);
      expect(await trialOf(id)).toBeNull();
      const { subscriptionId, trialEndsOn } = await consoleWith().previewDeleteSubscription(id);
      expect(trialEndsOn).toBe(back);
      await consoleWith().deleteSubscription({ operatorId: PIA, workspaceId: id, subscriptionId, reason });
      expect(await trialOf(id)).toBe(back);
      await consoleWith().restoreSubscription({ operatorId: PIA, workspaceId: id, subscriptionId, reason });
      expect(await trialOf(id)).toBeNull();
    }
  });

  it('keeps a trial extended between the delete and the restore for the next delete', async () => {
    const id = await newWorkspace();
    const set = (day: string) =>
      admin.execute(sql`update workspaces.workspace set trial_ends_on = ${day} where id = ${id}`);
    await set('2027-03-10');
    const { id: subscriptionId } = await subscribe(id, '0190d4a2-0000-7000-8000-00000000b007');
    const removal = { operatorId: PIA, workspaceId: id, subscriptionId, reason };
    await consoleWith().deleteSubscription(removal);
    await set('2027-03-20');
    // A purged workspace takes nothing back.
    expect(await code(consoleWith().restoreSubscription({ ...removal, workspaceId: GHOST }))).toBe(
      'workspace_not_found',
    );
    await consoleWith().restoreSubscription(removal);
    expect(await trialOf(id)).toBeNull();
    await consoleWith().deleteSubscription(removal);
    expect(await trialOf(id)).toBe('2027-03-20');
  });

  // SAFETY: mutation check: removed `|| plan.deleted` from checkWorkspaceSubscription -> this test failed (subscribed)
  // SAFETY: mutation check: dropped `OR OLD.ever_on_sale` from the plan_on_sale_frozen trigger -> this test failed
  it('a deleted plan stays with its workspaces and takes no new one; restored, it is a frozen draft', async () => {
    const plans = createPlans(app, audit, () => now);
    // Team itself: the last test of the file, so no other one needs it after.
    const planId = teamId;
    const id = await newWorkspace();
    const on = (await plans.previewDeletePlan(planId)).workspaces;
    await subscribe(id, '0190d4a2-0000-7000-8000-00000000b004', planId);
    const read = () => createEntitlements(app, { pilot: false, now: () => now }).entitlementsFor(id);
    const before = await read();
    expect((await plans.previewDeletePlan(planId)).workspaces).toBe(on + 1);

    // A plan put on sale before migration 0033 has no mark yet: its next write sets it, with no backfill.
    await admin.execute(sql`alter table billing.plan disable trigger plan_on_sale_frozen`);
    await admin.execute(sql`update billing.plan set ever_on_sale = false where id = ${planId}`);
    await admin.execute(sql`alter table billing.plan enable trigger plan_on_sale_frozen`);
    await plans.deletePlan({ operatorId: PIA, planId, reason });

    expect((await plans.list()).map((p) => p.id)).not.toContain(planId);
    expect((await plans.deletedPlans()).map((p) => p.id)).toContain(planId);
    expect(await read()).toEqual(before);
    expect(await consoleWith().subscriptionOf(id)).toMatchObject({ planName: 'Team' });
    const change = { workspaceId: id, planId, members: 12, when: 'now' as const };
    await expect(consoleWith().previewPlanChange(change)).resolves.toMatchObject({ to: { members: 12 } });
    const other = await newWorkspace();
    expect(await code(subscribe(other, '0190d4a2-0000-7000-8000-00000000b005', planId))).toBe('plan_not_on_sale');

    await plans.restorePlan({ operatorId: PIA, planId, reason });
    expect((await plans.list()).find((p) => p.id === planId)).toMatchObject({ status: 'draft', everOnSale: true });
    expect(await code(subscribe(other, '0190d4a2-0000-7000-8000-00000000b006', planId))).toBe('plan_not_on_sale');
    const rename = app.execute(sql`update billing.plan set name = 'Cheaper' where id = ${planId}`);
    await expect(rename).rejects.toMatchObject({ code: '23514' });
    await expect(app.execute(sql`delete from billing.plan_feature where plan_id = ${planId}`)).rejects.toMatchObject({
      code: '23514',
    });
    await plans.putOnSale({ operatorId: PIA, planId, reason: 'Back on sale' });
    expect((await plans.list()).find((p) => p.id === planId)?.status).toBe('on_sale');
    await expect(app.execute(sql`delete from billing.plan where id = ${planId}`)).rejects.toMatchObject({
      code: '42501',
    });
  });
});
