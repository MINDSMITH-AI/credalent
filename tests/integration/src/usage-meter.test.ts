import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import type { PlanFields, UsageContract } from '@credalent/billing';
import {
  createEntitlements,
  createEvidenceCheckMeterHandler,
  createPlans,
  createSubscriptions,
  createUsage,
} from '@credalent/billing/composition';
import { createDb, type Db, newEnvelope, withWorkspace } from '@credalent/db';
import { createConsumer, type Delivery } from '@credalent/db/consumer';
import { uuidv7 } from '@credalent/db/uuidv7';
import { EvidenceMappedV1 } from '@credalent/evidence';
import { settingsAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P5-045: the evidence-check meter against real PostgreSQL as the non-owner aivera_app role, fed through the worker's
// consumer. The tests run in order. Synthetic cast only: Gulf Talent Partners and Sample Logistics LLC are ids here.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const GULF = '0190d4a2-0000-7000-8000-0000000000a1';
const SAMPLE_LOGISTICS = '0190d4a2-0000-7000-8000-0000000000a2';
const PILOT_CO = '0190d4a2-0000-7000-8000-0000000000a3';
const now = new Date('2026-12-15T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let usage: UsageContract;
let subscriptions: ReturnType<typeof createSubscriptions>;
let waits = '';

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const config = (pilot = false) => ({
  pilot,
  now: () => now,
  timeZoneOf: async (tx: Parameters<typeof settingsAsSystem>[0], workspaceId: string) =>
    (await settingsAsSystem(tx, workspaceId)).timeZone,
});

/** One mapping run's event, a new run every time; `applicationId: null` is a match run on someone who did not apply. */
const mapped = (
  workspaceId: string,
  { applicationId = uuidv7() as string | null, at = now, candidateId = uuidv7() } = {},
) =>
  newEnvelope(EvidenceMappedV1, {
    workspaceId,
    payload: {
      candidateId,
      jobId: uuidv7(),
      rubricVersionId: uuidv7(),
      mappingId: uuidv7(),
      ...(applicationId && { applicationId }),
    },
    occurredAt: at,
  });

/** Delivers as Service Bus would, to a consumer with only the meter, and returns how it was settled. */
const deliver = async (envelope: ReturnType<typeof mapped>, pilot = false, db = app) => {
  const settled: string[] = [];
  const delivery: Delivery = {
    body: envelope,
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  const meter = createEvidenceCheckMeterHandler({ event: EvidenceMappedV1, ...config(pilot) });
  await createConsumer({
    db,
    queue: 'assessment',
    handlers: [meter as never],
    now: () => now,
  }).handle(delivery);
  return settled;
};

const december = (workspaceId: string) => usage.usageIn(workspaceId, 'evidence.checks', '2026-12');
/** What a guard is answered for one more check, with this month's count. */
const asked = async (workspaceId: string) =>
  createEntitlements(app, { pilot: false, now: () => now }).check(
    workspaceId,
    'evidence.checks',
    await usage.usedThisMonth(workspaceId, 'evidence.checks'),
  );
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

/** A plan whose only limit that matters here is the monthly evidence checks; with `overage` it sells checks above it. */
const plan = (name: string, checks: number, overage?: ReturnType<typeof aed>): PlanFields => ({
  audience: 'workspace',
  name,
  description: 'For a hiring team.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 0,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {
    'intake.email': { kind: 'on' },
    'intake.outlook': { kind: 'off' },
    'intake.cvs': { kind: 'number', value: 200 },
    'evidence.checks': { kind: 'number', value: checks, ...(overage && { overage }) },
    'evidence.authorship': { kind: 'on' },
    'interviews.calendar': { kind: 'on' },
    'interviews.live': { kind: 'off' },
    'lang.arabic': { kind: 'off' },
    'brand.workspace': { kind: 'on' },
    'packs.client': { kind: 'on' },
    'brand.domain': { kind: 'off' },
    'auth.sso': { kind: 'off' },
    'export.audit': { kind: 'off' },
    'api.access': { kind: 'off' },
    'api.connector': { kind: 'off' },
  },
});

/** The workspaces whose rows `workspaceId` sees them with no workspace filter: row-level security alone. */
const workspacesSeen = (workspaceId: string, table: 'usage_meter' | 'usage_item') =>
  withWorkspace(app, workspaceId, async (tx) => [
    ...(await tx.execute<{ workspace_id: string }>(
      sql`select distinct workspace_id from billing.${sql.identifier(table)}`,
    )),
  ]);

/** The SQLSTATE a statement in Gulf's scope fails with, or `done`. */
const attempt = (statement: ReturnType<typeof sql>) =>
  withWorkspace(app, GULF, (tx) => tx.execute(statement)).then(
    () => 'done',
    (error: { code?: string; cause?: { code?: string } }) => error.cause?.code ?? error.code ?? String(error),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  usage = createUsage(app, config());
  const audit = createAudit(app);
  const plans = createPlans(app, audit);
  subscriptions = createSubscriptions(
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
  // AIV-P5-081: Gulf's plan sells checks above 3 a month at AED 4 each; Sample Logistics' has the same 3 and sells none.
  const sells = await plans.createPlan({ operatorId: PIA, fields: plan('Small', 3, aed(400)) });
  waits = await plans.createPlan({ operatorId: PIA, fields: plan('Small, no overage', 3) });
  for (const planId of [sells, waits])
    await plans.putOnSale({ operatorId: PIA, planId, reason: 'Goes on sale for the test' });
  for (const [workspaceId, requestKey, planId] of [
    [GULF, '0190d4a2-0000-7000-8000-0000000000f1', sells],
    [SAMPLE_LOGISTICS, '0190d4a2-0000-7000-8000-0000000000f2', waits],
    [PILOT_CO, '0190d4a2-0000-7000-8000-0000000000f3', sells],
  ] as const)
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey,
      fields: {
        workspaceId,
        planId,
        members: 3,
        period: 'monthly',
        startsOn: '2026-12-15',
        payment: 'invoice',
        addOns: [],
        overrides: [],
        reason: 'Agreed for the test',
      },
    });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Checks under the quota record no overage', () => {
  // SAFETY: mutation check: answered quota_reached whatever the plan sells (dropped `overage` from answerFor) -> this test failed
  it('counts each check in the workspace month, and a plan that sells overage is never told quota_reached', async () => {
    const ask = async () => asked(GULF);

    expect(await deliver(mapped(GULF))).toEqual(['complete']);
    await deliver(mapped(GULF));
    expect(await december(GULF)).toEqual({ month: '2026-12', used: 2, overageUnits: 0, overage: aed(0) });
    expect(await ask()).toBe('allowed');
    await deliver(mapped(GULF));
    expect(await december(GULF)).toEqual({ month: '2026-12', used: 3, overageUnits: 0, overage: aed(0) });
    expect(await ask()).toBe('allowed');
  });
});

describe('Scenario: The price of the plan in force is recorded', () => {
  // SAFETY: mutation check: recorded AED 5 a unit instead of the plan's price (500 in usageStore.add) -> this test failed (1000)
  it('records each check that ran above the quota at the plan’s AED 4, in minor units, and still does not block', async () => {
    await deliver(mapped(GULF));
    await deliver(mapped(GULF));
    expect(await december(GULF)).toEqual({ month: '2026-12', used: 5, overageUnits: 2, overage: aed(800) });
    expect(await asked(GULF)).toBe('allowed');
  });
});

describe('Scenario: A retried event counts once', () => {
  it('the same event delivered twice adds one', async () => {
    const event = mapped(SAMPLE_LOGISTICS);
    expect(await deliver(event)).toEqual(['complete']);
    expect(await deliver(event)).toEqual(['complete']);
    expect((await december(SAMPLE_LOGISTICS)).used).toBe(1);
  });
});

describe('One check per applicant per job (owner, 23 Dec 2026)', () => {
  it('a later run on the same application counts nothing, this month or later, and adds no overage', async () => {
    const applicationId = uuidv7();
    await deliver(mapped(SAMPLE_LOGISTICS, { applicationId }));
    const counted = await december(SAMPLE_LOGISTICS);
    expect(counted.used).toBe(2);
    // A new source, a rubric re-approval or a resolved contradiction: each is a new run of the same application.
    // SAFETY: mutation check: keyed the counted item on mappingId again -> this test failed (with two others)
    await deliver(mapped(SAMPLE_LOGISTICS, { applicationId }));
    await deliver(mapped(SAMPLE_LOGISTICS, { applicationId, at: new Date('2027-01-10T09:00:00.000Z') }));
    expect(await december(SAMPLE_LOGISTICS)).toEqual(counted);
    expect((await usage.usageIn(SAMPLE_LOGISTICS, 'evidence.checks', '2027-01')).used).toBe(0);
  });

  it('one person applying to two jobs counts two', async () => {
    const before = (await december(SAMPLE_LOGISTICS)).used;
    const candidateId = uuidv7();
    await deliver(mapped(SAMPLE_LOGISTICS, { candidateId }));
    await deliver(mapped(SAMPLE_LOGISTICS, { candidateId }));
    expect((await december(SAMPLE_LOGISTICS)).used).toBe(before + 2);
  });

  it('a match run on someone who did not apply counts nothing', async () => {
    const before = await december(SAMPLE_LOGISTICS);
    expect(await deliver(mapped(SAMPLE_LOGISTICS, { applicationId: null }))).toEqual(['complete']);
    expect(await december(SAMPLE_LOGISTICS)).toEqual(before);
  });
});

describe('Scenario: Checks that finish at once', () => {
  it('eight applications at once, one event delivered twice and one application run twice, count one each', async () => {
    const before = await december(GULF);
    const twice = mapped(GULF);
    const applicationId = uuidv7();
    const events = [
      twice,
      twice,
      mapped(GULF, { applicationId }),
      mapped(GULF, { applicationId }),
      ...Array.from({ length: 6 }, () => mapped(GULF)),
    ];
    const pool = createDb(urlFor('aivera_app'), { max: 10 });
    try {
      const settled = await Promise.all(events.map((event) => deliver(event, false, pool)));
      expect(settled).toEqual(Array.from({ length: 10 }, () => ['complete']));
    } finally {
      await pool.$client.end();
    }
    // The quota is used up, so every one of them is overage.
    expect(await december(GULF)).toMatchObject({
      used: before.used + 8,
      overageUnits: before.overageUnits + 8,
      overage: aed(before.overage.amountMinor + 8 * 400),
    });
  });
});

describe('Scenario: A plan that does not sell overage waits and owes nothing (AIV-P5-081)', () => {
  // SAFETY: mutation check: recorded overage whatever the plan sells (overageOf ignored `overage`) -> this test failed (units above 3)
  it('is told quota_reached at the quota, and a check that runs anyway is counted with no overage', async () => {
    const before = (await december(SAMPLE_LOGISTICS)).used;
    expect(before).toBeGreaterThanOrEqual(3);
    expect(await asked(SAMPLE_LOGISTICS)).toBe('quota_reached');
    // Already queued when the quota was reached: it runs, is counted, and nobody owes it.
    await deliver(mapped(SAMPLE_LOGISTICS));
    expect(await december(SAMPLE_LOGISTICS)).toEqual({
      month: '2026-12',
      used: before + 1,
      overageUnits: 0,
      overage: aed(0),
    });
  });

  it('a later plan change recomputes nothing already recorded, and the new plan’s rule applies from then', async () => {
    const recorded = await december(GULF);
    const fields = { workspaceId: GULF, planId: waits, members: 3, when: 'now' as const };
    const { basedOn, effectiveOn } = await subscriptions.previewPlanChange(fields);
    await subscriptions.changePlan({
      operatorId: PIA,
      requestKey: '0190d4a2-0000-7000-8000-0000000000f9',
      basedOn,
      effectiveOn,
      reason: 'Moves to the plan without overage',
      fields,
    });
    expect(await december(GULF)).toEqual(recorded);
    await deliver(mapped(GULF));
    expect(await december(GULF)).toEqual({ ...recorded, used: recorded.used + 1 });
    expect(await asked(GULF)).toBe('quota_reached');
  });
});

describe('Migration 0021 sets the overage recorded before any plan could sell it to zero (AIV-P5-081)', () => {
  // SAFETY: mutation check: removed the set_config of app.workspace_id from the migration's loop -> this test failed (overage kept)
  it('zeroes the units and the amount under each workspace’s own scope, and keeps what was counted', async () => {
    const file = join(
      import.meta.dirname,
      '../../../modules/billing/src/infrastructure/migrations/0021_jazzy_frog_thor.sql',
    );
    const zeroing = readFileSync(file, 'utf8').split('--> statement-breakpoint').at(-1) ?? '';
    // As it stood before the release: two units at the old constant, in a workspace the directory lists.
    await admin.execute(sql`alter table workspaces.directory disable trigger all`);
    await admin.execute(
      sql`insert into workspaces.directory (workspace_id, created_at) values (${SAMPLE_LOGISTICS}, now())`,
    );
    await admin.execute(sql`alter table workspaces.directory enable trigger all`);
    await admin.execute(sql`update billing.usage_meter set overage_units = 2, overage_amount_minor = 1000
      where workspace_id = ${SAMPLE_LOGISTICS} and month = '2026-12'`);
    const before = await december(SAMPLE_LOGISTICS);
    expect(before).toMatchObject({ overageUnits: 2, overage: aed(1000) });
    const migrator = createDb(urlFor('aivera_migrator'), { max: 1 });
    try {
      await migrator.$client.unsafe(zeroing);
    } finally {
      await migrator.$client.end();
    }
    expect(await december(SAMPLE_LOGISTICS)).toEqual({ ...before, overageUnits: 0, overage: aed(0) });
  });
});

describe('Scenario: The month follows the workspace time zone', () => {
  it('a check at 31 Dec 21:30 UTC counts in January for a workspace on Asia/Dubai', async () => {
    const before = (await december(SAMPLE_LOGISTICS)).used;
    await deliver(mapped(SAMPLE_LOGISTICS, { at: new Date('2026-12-31T21:30:00.000Z') }));
    expect((await usage.usageIn(SAMPLE_LOGISTICS, 'evidence.checks', '2027-01')).used).toBe(1);
    expect((await december(SAMPLE_LOGISTICS)).used).toBe(before);
  });
});

describe("Scenario: One workspace never sees another's meter", () => {
  it('row-level security alone returns only its own rows, and none with no workspace open', async () => {
    // SAFETY: mutation check: removed ENABLE and FORCE ROW LEVEL SECURITY on usage_meter and usage_item -> this test failed (both workspaces read)
    expect(await workspacesSeen(GULF, 'usage_meter')).toEqual([{ workspace_id: GULF }]);
    expect(await workspacesSeen(GULF, 'usage_item')).toEqual([{ workspace_id: GULF }]);
    expect(await app.execute(sql`select * from billing.usage_meter`)).toHaveLength(0);
    // The same application id in another workspace is that workspace's own.
    // SAFETY: mutation check: dropped workspace_id from usage_item's primary key -> this test failed (the second was not counted)
    const applicationId = uuidv7();
    const [gulf, sample] = [(await december(GULF)).used, (await december(SAMPLE_LOGISTICS)).used];
    await deliver(mapped(GULF, { applicationId }));
    await deliver(mapped(SAMPLE_LOGISTICS, { applicationId }));
    expect([(await december(GULF)).used, (await december(SAMPLE_LOGISTICS)).used]).toEqual([gulf + 1, sample + 1]);
  });

  it('the app can neither remove what was counted nor move a meter to another month', async () => {
    expect(await attempt(sql`delete from billing.inbox`)).toBe('42501');
    expect(await attempt(sql`delete from billing.usage_item`)).toBe('42501');
    expect(await attempt(sql`delete from billing.usage_meter`)).toBe('42501');
    expect(await attempt(sql`update billing.usage_meter set month = '2026-01'`)).toBe('42501');
  });
});

describe('Scenario: The pilot records no overage', () => {
  it('counts past the quota and records no overage', async () => {
    for (let i = 0; i < 5; i++) await deliver(mapped(PILOT_CO), true);
    // SAFETY: mutation check: passed pilot: false to the meter's entitlement read -> this test failed (2 units, 1000)
    expect(await december(PILOT_CO)).toEqual({ month: '2026-12', used: 5, overageUnits: 0, overage: aed(0) });
  });
});
