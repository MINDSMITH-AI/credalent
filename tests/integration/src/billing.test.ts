import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { BillingContract, PlusFeature } from '@credalent/billing';
import { createBilling } from '@credalent/billing/composition';
import { createDb, withCandidateAccount, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P4-001 acceptance scenarios against real PostgreSQL, connected as the non-owner aivera_app role (ADR-004, ADR-009).
// Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const SARA = '0190d4a2-0000-7000-8000-00000000c501';
const ARJUN = '0190d4a2-0000-7000-8000-00000000c502';
// The ticket's list: portfolio, tailored CV, gap report, unlimited CV checks, interview preparation, alerts, attach, feedback.
const PLUS_FEATURES: PlusFeature[] = [
  'portfolio',
  'tailored_cv',
  'gap_report',
  'unlimited_cv_checks',
  'interview_prep',
  'ranked_alerts',
  'attach_from_portfolio',
  'feedback',
];
const RENEWS = new Date('2026-12-18T00:00:00.000Z');
let now = new Date('2026-12-10T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let billing: BillingContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const subscribe = (account: string, status: string) =>
  admin.execute(sql`
    insert into billing.subscription
      (candidate_account_id, plan, status, current_period_end, stripe_customer_id, stripe_subscription_id, created_at, updated_at)
    values (${account}, 'plus', ${status}, ${RENEWS.toISOString()}, 'cus_synthetic', 'sub_synthetic', now(), now())
    on conflict (candidate_account_id) do update set status = excluded.status`);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  billing = createBilling(app, () => now);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Billing module and Plus entitlement contract (AIV-P4-001)', () => {
  it('a new candidate is on Free', async () => {
    expect(await billing.getEntitlements(ARJUN, ARJUN)).toEqual({ plan: 'free', features: [] });
  });

  it('an active subscription grants every Plus feature', async () => {
    await subscribe(SARA, 'active');
    expect(await billing.getEntitlements(SARA, SARA)).toEqual({
      plan: 'plus',
      plusUntil: RENEWS,
      features: PLUS_FEATURES,
    });
  });

  it('a cancelled subscription keeps Plus until the end of the paid month', async () => {
    await subscribe(SARA, 'cancel_at_period_end');
    expect((await billing.getEntitlements(SARA, SARA))?.plan).toBe('plus');
    now = new Date('2026-12-19T09:00:00.000Z');
    expect((await billing.getEntitlements(SARA, SARA))?.plan).toBe('free');
    now = new Date('2026-12-10T09:00:00.000Z');
  });

  // SAFETY: mutation check: removed the `sessionAccountId !== candidateAccountId` guard in getEntitlements -> this test failed (Sara's row was read as Arjun's session and Free came back, not null)
  it("a candidate cannot read another candidate's subscription", async () => {
    await subscribe(SARA, 'active');
    expect(await billing.getEntitlements(ARJUN, SARA)).toBeNull();
  });

  // SAFETY: mutation check: dropped the policy's USING clause (true) in 0000_init -> this test failed (Arjun's scope returned Sara's row)
  it("row-level security hides Sara's row from Arjun's scope even with no repository filter", async () => {
    const rows = await withCandidateAccount(app, ARJUN, (tx) => tx.execute(sql`select * from billing.subscription`));
    expect(rows).toHaveLength(0);
    const own = await withCandidateAccount(app, SARA, (tx) => tx.execute(sql`select * from billing.subscription`));
    expect(own).toHaveLength(1);
  });

  it('a transaction with no account set reads nothing, and a write for another account is refused', async () => {
    expect(await app.execute(sql`select * from billing.subscription`)).toHaveLength(0);
    await expect(
      withCandidateAccount(app, ARJUN, (tx) =>
        tx.execute(sql`
          insert into billing.subscription (candidate_account_id, plan, status, current_period_end, created_at, updated_at)
          values (${SARA}, 'plus', 'active', now(), now(), now())`),
      ),
    ).rejects.toThrow();
  });

  it('the migration is forward-only in its own schema and a second run applies nothing', async () => {
    const before = await admin.execute<{ n: number }>(sql`select count(*)::int as n from migrations.billing`);
    execFileSync(process.execPath, [dbCli, 'migrate'], {
      env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
    });
    const after = await admin.execute<{ n: number }>(sql`select count(*)::int as n from migrations.billing`);
    expect(after[0]?.n).toBe(before[0]?.n);
    expect(before[0]?.n).toBe(2);
    const [forced] = await admin.execute<{ relforcerowsecurity: boolean }>(
      sql`select relforcerowsecurity from pg_class where oid = 'billing.subscription'::regclass`,
    );
    expect(forced?.relforcerowsecurity).toBe(true);
  });
});
