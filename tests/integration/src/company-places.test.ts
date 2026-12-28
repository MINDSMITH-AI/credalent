import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import type { PlanFields, SubscriptionConsole } from '@credalent/billing';
import { createFeatureMaster, createPlans, createSubscriptions } from '@credalent/billing/composition';
import { createDb, withWorkspace, type Db, type Tx } from '@credalent/db';
import { ApprovalError, type ApprovalsContract, type OperatorTeamContract } from '@credalent/ops';
import { createApprovals, createOperatorTeam } from '@credalent/ops/composition';
import { ForbiddenError, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P2-205 (ADR-029 points 6 and 8) against real PostgreSQL as the non-owner aivera_app role: "Give more places" on
// the real subscription, and the second person's OK of both of a company's changes on the real requests. Who may call
// the console's actions is apps/web/src/server/operator.test.ts; the change of owner itself is
// company-owner-change.test.ts. Synthetic cast only: Pia Platform and Theo are operator Owners, Lina H an Admin, Adam W
// Sales; Ayesha Perera owns "Meridian Talent".

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PIA, THEO, LINA, ADAM, AYESHA, YARA] = [user(9), user(10), user(11), user(12), user(1), user(2)];
const PIA_EMAIL = 'pia.platform@example.com';
const THEO_EMAIL = 'theo.platform@example.com';
// A request key is made when a card opens: new ones for each test, as a key names one change for good.
let keys: string[] = [];
const key = (n: number) => keys[n] ?? '';
const REASON = 'Agreed with the company on a call: two recruiters join in January';
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let team: OperatorTeamContract;
let approvals: ApprovalsContract;
let workspaces: WorkspacesContract;
let subscriptions: SubscriptionConsole;
let teamId = '';
let meridian = '';
let seatsInUse = 4;
let now = new Date('2026-12-10T09:00:00.000Z');
let mark = 0;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  audit = createAudit(app, () => now);
  const ports = { configuredOwners: () => new Set([PIA_EMAIL, THEO_EMAIL]), now: () => now };
  team = createOperatorTeam(app, audit, ports);
  approvals = createApprovals(app, audit, ports);
  workspaces = createWorkspaces(app, audit, () => now);
  subscriptions = createSubscriptions(
    app,
    audit,
    {
      workspaceExists: async () => true,
      accountExists: async () => true,
      seatsInUse: async () => seatsInUse,
      onSubscribed: async () => {},
    },
    () => now,
  );
  await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: now });
  await team.signedIn({ email: THEO_EMAIL, userId: THEO, mfaAt: now });
  for (const [email, userId, role] of [
    ['lina.h@example.com', LINA, 'admin'],
    ['adam.w@example.com', ADAM, 'sales'],
  ] as const) {
    await team.add({ actorId: PIA, email, role, lastDay: null });
    await team.signedIn({ email, userId, mfaAt: now });
  }
  // The Team plan: AED 1,450 a month before VAT with 10 members, each further member AED 120.
  const master = await createFeatureMaster(app, audit).list();
  const plan: PlanFields = {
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
    features: Object.fromEntries(
      master
        .filter((f) => !['core.members', 'core.jobs'].includes(f.key))
        .map((f) => [
          f.key,
          f.type === 'limit' || f.type === 'monthly_quota' ? { kind: 'number', value: 1 } : { kind: 'off' },
        ]),
    ),
  };
  const plans = createPlans(app, audit);
  teamId = await plans.createPlan({ operatorId: PIA, fields: plan });
  await plans.putOnSale({ operatorId: PIA, planId: teamId, reason: 'Team goes on sale for the pilot' });
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

/** "Meridian Talent" with Team from 1 December: 10 places, 4 used. A new one for each test. */
beforeEach(async () => {
  now = new Date('2026-12-01T09:00:00.000Z');
  seatsInUse = 4;
  keys = Array.from({ length: 5 }, () => crypto.randomUUID());
  meridian = (
    await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: AYESHA,
    })
  ).id;
  await subscriptions.createWorkspaceSubscription({
    operatorId: PIA,
    requestKey: crypto.randomUUID(),
    fields: {
      workspaceId: meridian,
      planId: teamId,
      members: 10,
      period: 'monthly',
      startsOn: '2026-12-01',
      payment: 'invoice',
      addOns: [],
      overrides: [],
      reason: 'Pilot agreement',
    },
  });
  now = new Date('2026-12-10T09:00:00.000Z');
  mark = (await admin.execute<{ n: number }>(sql`select count(*)::int as n from audit.platform_entry`))[0]?.n ?? 0;
});

const places = async () => (await subscriptions.subscriptionOf(meridian))?.members;
const changes = async () =>
  (await admin.execute<{ n: number }>(sql`select count(*)::int as n from billing.subscription_change`))[0]?.n ?? 0;
type Logged = { action: string; actor: string; note: string | null; after: Record<string, unknown> | null };
const logs = async () => ({
  company: [
    ...(await admin.execute<Logged & { actor_type: string }>(
      sql`select action, actor_type, actor_id as actor, note, after from audit.entry
        where workspace_id = ${meridian} and action in ('workspace.plan_changed', 'owner.change_waiting') order by seq`,
    )),
  ].map((e) => ({ ...e })),
  // The platform log is append-only for every role, so each test reads it from where it started (`mark`).
  platform: [
    ...(await admin.execute<Logged>(
      sql`select action, actor_id as actor, note, after from audit.platform_entry order by ctid`,
    )),
  ]
    .slice(mark)
    .map((e) => ({ ...e })),
});
const give = (
  members: number,
  over: { requestKey?: string; basedOn?: number; reason?: string; operatorId?: string } = {},
  alongside?: (tx: Tx) => Promise<void>,
) =>
  subscriptions.givePlaces(
    { operatorId: PIA, requestKey: key(1), basedOn: 0, reason: REASON, workspaceId: meridian, members, ...over },
    alongside,
  );
const code = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

describe('Scenario: An operator Owner adds places', () => {
  it('the preview is the change of plan’s own: 12 places from today, AED 1,690.00 at the next renewal, nothing written', async () => {
    const before = await changes();
    const preview = await subscriptions.previewPlaces(meridian, 12);
    expect(preview).toEqual(
      await subscriptions.previewPlanChange({ workspaceId: meridian, planId: teamId, members: 12, when: 'now' }),
    );
    expect(preview).toMatchObject({
      from: { planName: 'Team', members: 10 },
      to: { planName: 'Team', members: 12 },
      effectiveOn: '2026-12-10',
      renewsOn: '2027-01-01',
      currentNext: aed(145_000),
      next: aed(169_000),
      basedOn: 0,
    });
    expect(await changes()).toBe(before);
    expect(await places()).toBe(10);
  });

  it('it has 12 places once, however often it is confirmed, and both audit logs record who, why and the amounts', async () => {
    const before = await changes();
    const ran: string[] = [];
    await give(12, {}, async () => void ran.push('alongside'));
    await give(12, {}, async () => void ran.push('alongside')); // the same request key again
    expect(await places()).toBe(12);
    expect(await changes()).toBe(before + 1);
    // What runs alongside (the owner's email, a second person's agreement) runs with the one change, not the repeat.
    expect(ran).toEqual(['alongside']);
    const after = { subscriptionPlanId: teamId, subscriptionMembers: 12, subscriptionEffectiveOn: '2026-12-10' };
    const { company, platform } = await logs();
    expect(company).toEqual([
      { action: 'workspace.plan_changed', actor_type: 'operator', actor: PIA, note: REASON, after },
    ]);
    // 1,690.00 and VAT at 5%: the server's own figures, as for any change of plan.
    expect(platform).toEqual([
      {
        action: 'workspace.plan_changed',
        actor: PIA,
        note: REASON,
        after: { ...after, subscriptionTotalMinor: 177_450, subscriptionCurrency: 'AED' },
      },
    ]);
    expect(JSON.stringify(await logs())).not.toContain('@example.com');
  });

  // SAFETY: mutation check: removed `if (!(members > current.members)) throw new SubscriptionError('places_not_more')`
  // from morePlaces (application/subscriptions.ts) -> this test failed (the preview of 9 places, fewer than the 10 it
  // has, went through)
  it('a number below the 4 in use, or not above the 10 it has, is refused, in the preview and the confirm', async () => {
    const before = await changes();
    for (const members of [9, 10, 4, 3]) {
      expect(await code(subscriptions.previewPlaces(meridian, members))).toBe('places_not_more');
      expect(await code(give(members))).toBe('places_not_more');
    }
    // More than it has, yet fewer than are in use (a company over its limit): the change of plan's own floor holds.
    seatsInUse = 14;
    expect(await code(subscriptions.previewPlaces(meridian, 12))).toBe('seats_in_use');
    expect(await code(give(12))).toBe('seats_in_use');
    expect(await places()).toBe(10);
    expect(await changes()).toBe(before);
    expect((await logs()).company).toEqual([]);
  });

  it('what fails alongside takes the places with it: no email or agreement, no change', async () => {
    const before = await changes();
    await expect(give(12, {}, () => Promise.reject(new Error('mail down')))).rejects.toThrow('mail down');
    expect(await places()).toBe(10);
    expect(await changes()).toBe(before);
    expect(await logs()).toEqual({ company: [], platform: [] });
  });

  it('a stale preview, a short reason, a change of plan still to come and no subscription are refused', async () => {
    expect(await code(give(12, { basedOn: 7 }))).toBe('changed');
    expect(await code(give(12, { reason: ' ' }))).toBe('reason_required');
    expect(
      await code(
        subscriptions.givePlaces({
          operatorId: PIA,
          requestKey: key(2),
          basedOn: 0,
          reason: REASON,
          workspaceId: user(404),
          members: 12,
        }),
      ),
    ).toBe('no_subscription');
    expect(await code(subscriptions.previewPlaces(user(404), 12))).toBe('no_subscription');
    // 8 places from the renewal of 1 January are still to come: more places now would replace that change.
    await subscriptions.changePlan({
      operatorId: PIA,
      requestKey: key(3),
      basedOn: 0,
      effectiveOn: '2027-01-01',
      reason: REASON,
      fields: { workspaceId: meridian, planId: teamId, members: 8, when: 'renewal' },
    });
    expect(await code(subscriptions.previewPlaces(meridian, 12))).toBe('change_pending');
    expect(await code(give(12, { basedOn: 1 }))).toBe('change_pending');
    expect(await places()).toBe(10);
  });
});

/** What the Places card sends, and so what a request for a second person stores. */
const placesInput = () => ({ workspaceId: meridian, members: 12, requestKey: key(1), basedOn: 0, reason: REASON });
const ownerChanges = async () =>
  [...(await admin.execute(sql`select 1 from workspaces.owner_change where workspace_id = ${meridian}`))].length;

const check = (over: { members?: number; basedOn?: number; reason?: string } = {}) =>
  code(subscriptions.checkPlaces({ workspaceId: meridian, members: 12, basedOn: 0, reason: REASON, ...over }));

describe('Before a second person is asked: only a change that would succeed becomes a request', () => {
  // SAFETY: mutation check: removed `checkReason(reason)` from checkPlaces (application/subscriptions.ts) -> this test
  // failed (a reason with an email address passed the check, so it would have been stored in a request)
  it('refuses a reason with a contact detail, as the change itself would at agreement', async () => {
    const before = await changes();
    expect(await check({ reason: 'Agreed with ayesha.perera@example.com on a call' })).toBe('reason_has_contact');
    expect(await check({ reason: 'More' })).toBe('reason_required');
    // The same answer the change gives, so a request that passes the check can be agreed to.
    expect(await code(give(12, { reason: 'Agreed with ayesha.perera@example.com on a call' }))).toBe(
      'reason_has_contact',
    );
    expect(await changes()).toBe(before);
  });

  it('refuses fewer places and a stale preview; passes what would go through, writing nothing', async () => {
    const before = await changes();
    expect(await check({ members: 9 })).toBe('places_not_more');
    expect(await check({ basedOn: 4 })).toBe('changed');
    expect(await check()).toBeNull();
    expect(await changes()).toBe(before);
    expect(await places()).toBe(10);
    expect(await logs()).toEqual({ company: [], platform: [] });
  });
});

describe('Scenario: An Admin needs a second person', () => {
  const input = placesInput;
  /** As the console's agree action does it: the change as the asker, the agreement in its transaction. */
  const agree = (requestId: string, decider: string, asker = LINA) =>
    give(12, { operatorId: asker }, (tx) =>
      approvals.agree(tx, { actorId: decider, requestId, action: 'places.give', input: input(), alsoNeeds: [] }),
    );

  // SAFETY: mutation check: removed `await alongside?.(store.tx)` from record (application/subscriptions.ts), so the
  // agreement no longer ran in the change's transaction -> this test failed (Lina's own agreement gave the places)
  it('Lina asks for 12: it stays at 10 until an operator Owner agrees, then it is 12 once and both are named', async () => {
    const { id } = await approvals.ask({ actorId: LINA, action: 'places.give', input: input() });
    expect(await places()).toBe(10);
    // Not Lina herself, and not Adam W, whose Sales role gives no places.
    await expect(agree(id, LINA)).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'same_person');
    await expect(agree(id, ADAM)).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'role_refused');
    expect(await places()).toBe(10);
    expect((await logs()).company).toEqual([]);

    await agree(id, PIA);
    expect(await places()).toBe(12);
    expect((await logs()).platform.map((e) => [e.action, e.actor])).toEqual([
      ['approval.asked', LINA],
      ['approval.agreed', PIA],
      ['workspace.plan_changed', LINA],
    ]);
    expect((await logs()).company.map((e) => [e.action, e.actor, e.note])).toEqual([
      ['workspace.plan_changed', LINA, REASON],
    ]);
    // The agreement is used: it gives no further places under another key.
    await expect(
      give(14, { operatorId: LINA, requestKey: key(4), basedOn: 1 }, (tx) =>
        approvals.agree(tx, { actorId: PIA, requestId: id, action: 'places.give', input: input(), alsoNeeds: [] }),
      ),
    ).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'not_usable');
    expect(await places()).toBe(12);
  });

  // AIV-P2-227: the asker takes their own request back like any other; it then gives nothing and no longer waits.
  it('Lina takes her request back: it can no longer be agreed to, and she can ask again', async () => {
    const { id } = await approvals.ask({ actorId: LINA, action: 'places.give', input: input() });
    await approvals.withdraw({ actorId: LINA, requestId: id });
    expect(await approvals.waiting()).toEqual([]);
    await expect(agree(id, PIA)).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'not_usable');
    expect(await places()).toBe(10);
    const again = await approvals.ask({ actorId: LINA, action: 'places.give', input: input() });
    expect(again).toMatchObject({ alreadyWaiting: false });
    expect(again.id).not.toBe(id);
  });

  it('an agreement to 12 places does not give 20: the request binds its exact input', async () => {
    const { id } = await approvals.ask({ actorId: LINA, action: 'places.give', input: input() });
    await expect(
      give(20, { operatorId: LINA }, (tx) =>
        approvals.agree(tx, {
          actorId: PIA,
          requestId: id,
          action: 'places.give',
          input: { ...input(), members: 20 },
          alsoNeeds: [],
        }),
      ),
    ).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'not_usable');
    expect(await places()).toBe(10);
  });
});

describe('Scenario: Change the owner needs a second person', () => {
  const OWNER_REASON = 'The owner left the company in November and nobody can hand over.';
  const input = () => ({ workspaceId: meridian, toUserId: YARA, reason: OWNER_REASON });
  const waiting = ownerChanges;
  /** As the console's agree action does it: the asker and the signed-in second person, the agreement in the transaction. */
  const agree = (requestId: string, decider: string) =>
    workspaces.replaceOwner({ ...input(), askedBy: PIA, agreedBy: decider, ownerCanBeTold: true }, async (tx) =>
      approvals.agree(tx, { actorId: decider, requestId, action: 'company.owner', input: input(), alsoNeeds: [] }),
    );

  beforeEach(async () => {
    // The creator is the owner already (ADR-029 point 10); stated here so the fixture does not rest on it. Yara R is an admin.
    await admin.execute(sql`update workspaces.member set role = 'owner' where workspace_id = ${meridian}`);
    await withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${YARA}, 'admin', 'active')`,
      ),
    );
  });

  // SAFETY: mutation check: removed `await alongside?.(tx, waiting)` from replaceOwner, so the agreement no longer ran
  // in the change's transaction -> this test failed (Lina H, an Admin, agreed and the change was stored)
  it('Pia asks and nothing is stored; nobody but a second Owner can agree; Theo agrees and the change waits', async () => {
    const { id } = await approvals.ask({ actorId: PIA, action: 'company.owner', input: input() });
    expect(await waiting()).toBe(0);
    // Pia herself: the module refuses one person twice before the request is even read.
    await expect(agree(id, PIA)).rejects.toThrow(ForbiddenError);
    // Lina H is an Admin: her role may not change a company's owner.
    await expect(agree(id, LINA)).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'role_refused');
    expect(await waiting()).toBe(0);
    expect((await logs()).company).toEqual([]);

    await agree(id, THEO);
    expect(await waiting()).toBe(1);
    expect((await logs()).platform.map((e) => [e.action, e.actor, e.note])).toEqual([
      ['approval.asked', PIA, null],
      ['approval.agreed', THEO, null],
      ['owner.change_waiting', PIA, OWNER_REASON],
    ]);
    // Used once: after the owner stops it, the same agreement stores nothing again.
    await workspaces.withWorkspace({ userId: AYESHA, secondFactor: true }, meridian, (ctx) =>
      workspaces.stopOwnerChange(ctx),
    );
    await expect(agree(id, THEO)).rejects.toSatisfy((e) => e instanceof ApprovalError && e.code === 'not_usable');
    expect(await waiting()).toBe(0);
  });
});
