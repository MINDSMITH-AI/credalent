import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  SubscriptionError,
  type BillingContract,
  type PlanFeatures,
  type PlanFields,
  type SubscriptionConsole,
  type WorkspaceSubscriptionFields,
} from '@credalent/billing';
import { createBilling, createPlans, createSubscriptions } from '@credalent/billing/composition';
import { createDb, withCandidateAccount, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
};
// The artboards' Team plan: AED 1,450 a month before VAT, 10 members, extra members AED 120.
const team: PlanFields = {
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team.',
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

// A hand-written insert as the app role, so the database's own checks are what refuse it.
const insert = (over: { members?: number; period?: string; payment?: string; rate?: number }) =>
  app.execute(sql`insert into billing.workspace_subscription
    (id, request_key, workspace_id, plan_id, members, period, starts_on, payment, vat_version_id, vat_rate_bp, created_at)
    values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), ${teamId}, ${over.members ?? 5},
      ${over.period ?? 'monthly'}, '2026-12-01', ${over.payment ?? 'invoice'},
      (select id from billing.vat_version order by version limit 1), ${over.rate ?? 500}, now())`);
const grant = (accountId: string, endsOn: string, reason: string) =>
  subscriptions.grantComplimentaryPlus({ operatorId: PIA, fields: { accountId, endsOn, reason } });

const exists = {
  workspaceExists: async (id: string) => id !== GHOST,
  accountExists: async (id: string) => id !== GHOST,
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
      plusUntil: new Date('2027-03-01T00:00:00.000Z'),
    });
    now = new Date('2027-02-28T23:00:00.000Z');
    expect((await billing.getEntitlements(SARA, SARA))?.plan).toBe('plus');
    now = new Date('2027-03-01T00:00:00.000Z');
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
  it('keeps the Stripe ids of a subscription that has ended: only the plan, status and end change', async () => {
    const ACCOUNT = '0190d4a2-0000-7000-8000-0000000000b4';
    await admin.execute(sql`insert into billing.subscription
      (candidate_account_id, plan, status, current_period_end, stripe_customer_id, stripe_subscription_id, created_at, updated_at)
      values (${ACCOUNT}, 'plus', 'ended', '2026-10-01T00:00:00Z', 'cus_synthetic', 'sub_synthetic', now(), now())`);
    await grant(ACCOUNT, '2027-02-28', reason);
    const [row] = await admin.execute<{ plan: string; status: string; stripe_customer_id: string | null }>(
      sql`select plan, status, stripe_customer_id from billing.subscription where candidate_account_id = ${ACCOUNT}`,
    );
    expect(row).toEqual({ plan: 'plus', status: 'cancel_at_period_end', stripe_customer_id: 'cus_synthetic' });
  });
});
