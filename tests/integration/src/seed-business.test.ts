import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createPlans, createSalesReads, createSubscriptions } from '@credalent/billing/composition';
import { createDb, type Db } from '@credalent/db';
import { createIdentity } from '@credalent/identity/composition';
import { createBusinessRecords, createOperatorTeam, exampleOpsRecords } from '@credalent/ops/composition';
import { SeedRefused } from '@credalent/seed';
import { seedBusiness, SEED_OPERATOR, SeedPlanUnusable } from '@credalent/seed/business';
import { seedExampleRequest } from '@credalent/support/composition';
import { createWorkspaces, endTrialAsSystem, seedExampleSignUp } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gulfDay } from '@credalent/i18n/gulf-day';
import type { Book, Company } from '../../../apps/web/src/features/ops-business/domain/book.ts';
import { costsOf, movement, payingOn } from '../../../apps/web/src/features/ops-business/domain/figures.ts';
import { closingDay } from '../../../apps/web/src/features/ops-business/domain/months.ts';

// AIV-P2-225: `pnpm db:seed --business` against real PostgreSQL as the non-owner aivera_app role. Synthetic throughout.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const NOW = new Date('2026-12-26T08:00:00.000Z');
const TODAY = '2026-12-26';
const OWNER = 'pia.platform@example.com';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

/** Every row of every table, as text, so "unchanged" means byte for byte. */
async function snapshot() {
  const tables = await admin.execute<{ name: string }>(
    sql`select format('%I.%I', schemaname, tablename) as name from pg_tables
        where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  const rows = new Map<string, string[]>();
  for (const { name } of tables) {
    const found = await admin.execute<{ r: string }>(
      sql.raw(`select to_jsonb(t)::text as r from ${name} t order by 1`),
    );
    rows.set(
      name,
      found.map((row) => row.r),
    );
  }
  return rows;
}

const run = (over: Partial<Parameters<typeof seedBusiness>[1]> = {}) =>
  seedBusiness(app, { appEnv: 'local', now: NOW, ...over });

/** The dashboard's book of the example rows only, read through the same contracts the console uses. */
async function exampleBook(): Promise<Book> {
  const sales = createSalesReads(app);
  const synthetic = await admin.execute<{ id: string }>(sql`select id from workspaces.workspace where synthetic`);
  const ids = new Set(synthetic.map((w) => w.id));
  const companies = (await sales.companies())
    .filter((c) => ids.has(c.workspaceId))
    .map((c) => ({ id: c.workspaceId, sales: c }) as Company);
  const records = createBusinessRecords(app, createAudit(app), () => NOW);
  return {
    today: TODAY,
    pilot: false,
    money: true,
    companies,
    plus: (await sales.plusMembers()).filter((m) => m.example),
    months: (await records.months()).filter((m) => m.example),
    visits: (await records.visitsByMonth()).filter((v) => v.example),
    requests: [],
    team: [],
    decisionOn: null,
  };
}

/** Rows an operator or a customer made before the seed: a workspace and its subscription, a visit, a saved month. */
async function realRows() {
  const audit = createAudit(app);
  const identity = createIdentity(app, { trustedIssuer: 'https://seed.aivera.example' });
  const { id: userId } = await identity.upsertUserFromIdToken({
    issuer: 'https://seed.aivera.example',
    subject: 'nadia',
    email: 'nadia@example.com',
    emailVerified: true,
    displayName: 'Nadia Freelance',
  });
  const { id: workspaceId } = await createWorkspaces(app, audit).createWorkspace({
    name: 'Nadia Freelance',
    company: 'Nadia Freelance',
    hiringFocus: 'several',
    creatorUserId: userId,
  });
  const [plan] = await createPlans(app, audit).list();
  await createSubscriptions(app, audit, {
    workspaceExists: async () => true,
    accountExists: async () => false,
    seatsInUse: async () => 1,
    onSubscribed: endTrialAsSystem,
  }).createWorkspaceSubscription({
    operatorId: SEED_OPERATOR,
    requestKey: SEED_OPERATOR,
    fields: {
      workspaceId,
      planId: plan?.id as string,
      members: 2,
      period: 'monthly',
      startsOn: gulfDay(new Date()),
      payment: 'invoice',
      addOns: [],
      overrides: [],
      reason: 'A real subscription made before the seed.',
    },
  });
  await admin.execute(
    sql`insert into ops.visit_day (day, audience, source, visits, sign_ups) values ('2026-10-05', 'company', 'search', 7, 1)`,
  );
  await createBusinessRecords(app, audit, () => NOW).saveMonth({
    operatorId: SEED_OPERATOR,
    month: '2026-03',
    fields: {
      costs: { aiCloud: 1, cardFees: 2, support: 3, product: 4, marketing: 5, office: 6 },
      bankMinor: 7,
      spend: null,
      goals: null,
    },
    reason: 'Typed by an Owner before the seed',
  });
  return workspaceId;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('pnpm db:seed --business', () => {
  let realWorkspace: string;

  it('refuses outside local, dev and test and writes nothing', async () => {
    const before = await snapshot();
    for (const appEnv of ['pilot', 'prod', 'production', '', undefined])
      await expect(run({ appEnv })).rejects.toBeInstanceOf(SeedRefused);
    expect(await snapshot()).toEqual(before);
  });

  it('writes nothing when a plan of its name cannot be used', async () => {
    const plans = createPlans(app, createAudit(app));
    const planId = await plans.createPlan({
      operatorId: SEED_OPERATOR,
      fields: {
        audience: 'workspace',
        name: 'Team',
        description: 'A plan an operator is still writing.',
        pricing: 'list',
        price: { amountMinor: 145_000, currency: 'AED' },
        yearlyPrice: null,
        period: 'monthly',
        vat: 'excluded',
        trialDays: 0,
        membersIncluded: 5,
        liveJobs: 10,
        extraMember: { amountMinor: 15_000, currency: 'AED' },
        eligibility: null,
        endsAfterMonths: null,
        onSaleFrom: null,
        visibility: 'public',
        features: await allOn(),
      },
    });
    const before = await snapshot();
    await expect(run()).rejects.toBeInstanceOf(SeedPlanUnusable);
    expect(await snapshot()).toEqual(before);
    await plans.putOnSale({ operatorId: SEED_OPERATOR, planId, reason: 'On sale before the seed' });
  });

  it('resumes after stopping halfway, changes no existing record, and a second run changes nothing', async () => {
    realWorkspace = await realRows();
    const before = await snapshot();
    let companies = 0;
    await expect(
      run({
        onStep: (step) => {
          if (step === 'company' && ++companies === 10) throw new Error('stopped');
        },
      }),
    ).rejects.toThrow('stopped');
    // The next day: the history still ends where the first run stopped it.
    expect(await run({ now: new Date('2026-12-27T08:00:00Z') })).toMatchObject({
      lastDay: TODAY,
      companies: 40,
      plusMembers: 1_200,
      requests: 240,
    });
    const after = await snapshot();
    for (const [table, rows] of before) expect(after.get(table), table).toEqual(expect.arrayContaining(rows));
    await run();
    expect(await snapshot()).toEqual(after);
    // No candidate, application, score or file, and nothing that sends or would send an email.
    for (const [table, rows] of after)
      if (/^(candidates|intake|evidence|assessment|files|notifications)\.|outbox/.test(table))
        expect(rows, table).toEqual(before.get(table));
    expect(after.get('ops.platform_setting')).toEqual(before.get('ops.platform_setting'));
    expect(after.get('ops.business_month')).toHaveLength(12);
  }, 90_000);

  it("adds up: why sales changed, the bank, spend, sign-ups and the companies' own story", async () => {
    const book = await exampleBook();
    const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
    const movements = months.map((month) => movement(book, month));
    for (const m of movements) expect(m.open + m.added + m.more + m.less + m.left, m.month).toBe(m.close);
    expect(movements.some((m) => m.more > 0)).toBe(true);
    expect(movements.some((m) => m.less < 0)).toBe(true);
    expect(movements.some((m) => m.left < 0)).toBe(true);
    const salesOf = (month: string) =>
      [...payingOn(book, closingDay(month, TODAY)).values()].reduce((a, b) => a + b, 0);
    const saved = new Map(book.months.map((m) => [m.month, m]));
    // March is the Owner's own, so the chain of examples skips over it.
    expect(saved.has('2026-03')).toBe(false);
    for (const month of months.slice(1)) {
      const now = saved.get(month);
      const was = saved.get(`2026-${String(Number(month.slice(5)) - 1).padStart(2, '0')}`);
      if (!now || !was) continue;
      expect((now.bankMinor as number) - (was.bankMinor as number), month).toBe(
        salesOf(month) - (costsOf(book, month) as number),
      );
    }
    for (const m of book.months) {
      expect(Object.values(m.spend ?? {}).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(m.costs?.marketing ?? 0);
      const signUps = book.visits
        .filter((v) => v.month === m.month && v.audience === 'company')
        .reduce((total, v) => total + v.signUps, 0);
      expect(companiesStarted(book, m.month)).toBeLessThanOrEqual(signUps);
    }
    expect(book.visits.every((v) => v.signUps <= v.visits)).toBe(true);

    const last = movements.at(-1) as (typeof movements)[number];
    const costs = costsOf(book, '2026-12') as number;
    const paying = payingOn(book, TODAY);
    const plus = book.plus.filter((m) => m.endedOn === null || m.endedOn > TODAY).length;
    console.log(
      `2026-12: sales ${last.close}, costs ${costs}, profit ${last.close - costs}, bank ${saved.get('2026-12')?.bankMinor} ` +
        `(fils); paying companies ${paying.size - plus}, paying Plus members ${plus}`,
    );
  });

  it('each company joined on its own day across the year, and four are on a trial with no subscription', async () => {
    const joined = await admin.execute<{ day: string; starts_on: string | null; trial: string | null }>(
      sql`select (w.created_at at time zone 'Asia/Dubai')::date::text as day, s.starts_on::text, w.trial_ends_on::text as trial
          from workspaces.workspace w left join billing.workspace_subscription s on s.workspace_id = w.id
          where w.synthetic order by w.created_at`,
    );
    expect(joined).toHaveLength(40);
    expect(new Set(joined.map((w) => w.day.slice(0, 7))).size).toBeGreaterThan(8);
    for (const { day, starts_on, trial } of joined) expect(trial ? starts_on : day).toBe(trial ? null : starts_on);
    expect(joined.filter((w) => w.trial)).toHaveLength(4);
  });

  it('an example team member gains no access and is never written to', async () => {
    const audit = createAudit(app);
    const team = createOperatorTeam(app, audit, { configuredOwners: () => new Set([OWNER]), now: () => NOW });
    const rows = await admin.execute<{ email: string; user_id: string }>(sql`select email, user_id from ops.operator`);
    expect(rows).toHaveLength(6);
    for (const { email, user_id } of rows) {
      expect(await team.roleOf(email)).toBeNull();
      expect(await team.signedIn({ email, userId: user_id, mfaAt: NOW })).toBe(false);
    }
    for (const action of ['console.open', 'support.answer', 'business.view'] as const)
      expect(await team.emailsWhoMay(action)).toEqual([OWNER]);
  });

  it('the example-only writes refuse anything that is not an example', async () => {
    const records = exampleOpsRecords(app, createAudit(app));
    await expect(
      records.teamMember({
        email: 'nadia@example.org',
        userId: SEED_OPERATOR,
        role: 'sales',
        actorId: SEED_OPERATOR,
      }),
    ).rejects.toThrow('not an example');
    await expect(
      seedExampleRequest(app, async () => false, {
        id: SEED_OPERATOR,
        workspaceId: realWorkspace,
        askerUserId: SEED_OPERATOR,
        assigneeUserId: null,
        subject: 'question',
        stuck: 'slow',
        title: 'x',
        text: 'x',
        createdAt: NOW,
      }),
    ).rejects.toThrow('synthetic workspaces only');
    await expect(seedExampleSignUp(app, realWorkspace, { createdAt: NOW, trialEndsOn: null })).rejects.toThrow(
      'synthetic workspaces only',
    );
    const [requests] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from support.request where workspace_id = ${realWorkspace}`,
    );
    expect(requests?.n).toBe(0);
  });
});

const companiesStarted = (book: Book, month: string) =>
  book.companies.filter((c) => c.sales?.startsOn.startsWith(month)).length;

async function allOn() {
  const keys = await admin.execute<{ key: string; type: string }>(
    sql`select key, type from billing.feature where key not in ('core.members', 'core.jobs')`,
  );
  return Object.fromEntries(
    keys.map(({ key, type }) => [
      key,
      type === 'limit' || type === 'monthly_quota' ? { kind: 'number' as const, value: 10 } : { kind: 'on' as const },
    ]),
  );
}
