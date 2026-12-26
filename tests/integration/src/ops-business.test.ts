import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createSalesReads } from '@credalent/billing/composition';
import { createDb, type Db } from '@credalent/db';
import { BusinessError, type BusinessRecordsContract } from '@credalent/ops';
import { createBusinessRecords } from '@credalent/ops/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';

// AIV-P2-222 (ADR-031): the business dashboard's records on real PostgreSQL as the non-owner aivera_app role. Synthetic.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const COMPANY = '0190d4a2-0000-7000-8000-0000000000a1';
// 23:30 on 30 Nov in UTC is already December in the Gulf.
const NOW = new Date('2026-11-30T23:30:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let records: BusinessRecordsContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const refusal = (code: string) => (error: unknown) => error instanceof BusinessError && error.code === code;
const costs = { aiCloud: 100, cardFees: 200, support: 300, product: 400, marketing: 500, office: 600 };
const fields = { costs, bankMinor: 5_000_000, spend: { linkedin: 400 }, goals: null };
const save = (over: object = {}) =>
  records.saveMonth({ operatorId: PIA, month: '2026-12', fields, reason: 'December books closed', ...over });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  records = createBusinessRecords(
    app,
    createAudit(app, () => NOW),
    () => NOW,
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

it("Scenario: an Owner saves a month, and the audit names the month and never an amount; an example row becomes the Owner's", async () => {
  await admin.execute(
    sql`insert into ops.business_month (month, example, updated_by, updated_at) values ('2026-12', true, ${PIA}, now())`,
  );
  await save();
  expect(await records.months()).toEqual([{ month: '2026-12', ...fields, example: false }]);
  expect(await admin.execute(sql`select action, before, after, note from audit.platform_entry`)).toEqual([
    {
      action: 'business.month_saved',
      before: null,
      after: { month: '2026-12' },
      note: 'December books closed',
    },
  ]);
});

it('refuses a short reason, a wrong amount, and costs of a month that has not begun; goals may be set ahead', async () => {
  await expect(save({ reason: 'short' })).rejects.toSatisfy(refusal('reason_required'));
  await expect(save({ fields: { ...fields, costs: { ...costs, office: 1.5 } } })).rejects.toSatisfy(refusal('invalid'));
  await expect(save({ month: '2027-01' })).rejects.toSatisfy(refusal('month_ahead'));
  const goals = { salesMinor: 1, profitMinor: -1, newCompanies: 2, lostCompanies: 0 };
  await save({ month: '2027-01', fields: { costs: null, bankMinor: null, spend: null, goals } });
  expect((await records.months()).map((m) => m.month)).toEqual(['2026-12', '2027-01']);
});

it('Scenario: visits are counted on the Gulf day, side by side, apart from the example rows', async () => {
  await admin.execute(
    sql`insert into ops.visit_day (day, audience, source, example, visits) values ('2026-12-01', 'company', 'search', true, 900)`,
  );
  const search = { audience: 'company', source: 'search' } as const;
  await Promise.all(Array.from({ length: 5 }, () => records.count('visits', search)));
  await records.count('signUps', search);
  const row = { month: '2026-12', ...search };
  expect(await records.visitsByMonth()).toEqual(
    expect.arrayContaining([
      { ...row, example: false, visits: 5, signUps: 1 },
      { ...row, example: true, visits: 900, signUps: 0 },
    ]),
  );
});

it('keeps the first source of a company, and the decision day', async () => {
  await records.setCompanySource(COMPANY, 'linkedin');
  await records.setCompanySource(COMPANY, 'search');
  expect(await records.companySources()).toEqual({ [COMPANY]: 'linkedin' });
  expect(await records.decisionOn()).toBeNull();
  await records.setDecisionOn({ operatorId: PIA, day: '2027-01-15', reason: 'Agreed with the owner' });
  expect(await records.decisionOn()).toBe('2027-01-15');
});

it('the app can end a Plus membership but never change its price or delete it', async () => {
  await app.execute(
    sql`insert into billing.plus_member (id, started_on, net_minor) values (${COMPANY}, '2026-11-01', 4667)`,
  );
  await app.execute(sql`update billing.plus_member set ended_on = '2026-12-01', leave_reason = 'found_job'`);
  expect(await createSalesReads(app).plusMembers()).toEqual([
    {
      id: COMPANY,
      startedOn: '2026-11-01',
      endedOn: '2026-12-01',
      netMinor: 4667,
      leaveReason: 'found_job',
      example: false,
    },
  ]);
  for (const change of [sql`update billing.plus_member set net_minor = 1`, sql`delete from billing.plus_member`])
    await expect(app.execute(change)).rejects.toMatchObject({ code: '42501' });
});
