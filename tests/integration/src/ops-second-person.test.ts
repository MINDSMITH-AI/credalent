import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import type { CatalogueEditor } from '@credalent/jobs';
import { createCatalogueEditor } from '@credalent/jobs/composition';
import { ApprovalError, type ApprovalsContract, type OperatorAction, type OperatorTeamContract } from '@credalent/ops';
import { createApprovals, createOperatorTeam } from '@credalent/ops/composition';
import type { WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P2-200 (ADR-029 point 8): a second person's OK, against real PostgreSQL as the non-owner aivera_app role. The
// guarded changes are the real ones: a workspace suspension and a master data save. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PIA, THEO, RANIA, TOM, OMAR] = [user(9), user(10), user(11), user(12), user(13)] as [
  string,
  string,
  string,
  string,
  string,
];
const PIA_EMAIL = 'pia.platform@example.com';
const THEO_EMAIL = 'theo.platform@example.com';
const REASON = 'Unpaid invoices for 60 days';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let team: OperatorTeamContract;
let approvals: ApprovalsContract;
let workspaces: WorkspacesContract;
let editor: CatalogueEditor;
let configured: Set<string>;
let now: Date;
let gulf: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
// The platform log is append-only for every role, so each test reads it from where it started (`mark`).
let mark = 0;
const wholeLog = () =>
  admin.execute<{ action: string; actor_id: string; subject_id: string | null; note: string | null; row: string }>(
    sql`select action, actor_id, subject_id, note, e::text as row from audit.platform_entry e order by e.ctid`,
  );
const platformLog = async () => (await wholeLog()).slice(mark);
const markLog = async () => void (mark = (await wholeLog()).length);
const status = async () =>
  (await admin.execute<{ status: string }>(sql`select status from workspaces.workspace where id = ${gulf}`))[0]?.status;
const requests = () =>
  admin.execute(
    sql`select decision, decided_by, used_at is not null as used from ops.approval_request order by asked_at`,
  );
const refusal = (code: string) => (error: unknown) => error instanceof ApprovalError && error.code === code;

const suspension = (workspaceId = gulf) => ({ workspaceId, change: 'suspend' as const, reason: REASON });
const askToSuspend = async (actorId = PIA) =>
  (await approvals.ask({ actorId, action: 'workspaces.suspend', input: suspension() })).id;
/** As the console's agree action does it: the suspension as the asker, with the agreement in its transaction. */
const agreeToSuspend = (requestId: string, decider = THEO, as: { action?: OperatorAction; input?: unknown } = {}) =>
  workspaces.changeStatus({ operatorId: PIA, ...suspension() }, (tx) =>
    approvals.agree(tx, {
      actorId: decider,
      requestId,
      action: as.action ?? 'workspaces.suspend',
      input: as.input ?? suspension(),
    }),
  );
/** Refused with `code`, the workspace still active and nothing new in the platform log. */
// The attempt is made after `before` is read: a promise made first could reject during that read, unhandled.
async function expectNothingChanged(attempt: () => Promise<unknown>, code: string) {
  const before = await platformLog();
  await expect(attempt()).rejects.toSatisfy(refusal(code));
  expect(await status()).toBe('active');
  expect(await platformLog()).toEqual(before);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  audit = createAudit(app, () => now);
  const ports = { configuredOwners: () => configured, now: () => now };
  team = createOperatorTeam(app, audit, ports);
  approvals = createApprovals(app, audit, ports);
  workspaces = createWorkspaces(app, audit);
  editor = createCatalogueEditor(app, audit, () => now);
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  configured = new Set([PIA_EMAIL, THEO_EMAIL]);
  now = new Date('2026-12-26T09:00:00.000Z');
  // The app role may not delete a request (grants.sql), so the superuser clears them.
  await admin.execute(sql`delete from ops.approval_request`);
  await admin.execute(sql`delete from ops.operator`);
  // Each has signed in once, so their row names their identity user.
  await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: now });
  await team.signedIn({ email: THEO_EMAIL, userId: THEO, mfaAt: now });
  for (const [email, userId, role] of [
    ['rania.k@example.com', RANIA, 'support'],
    ['tom.b@example.com', TOM, 'admin'],
  ] as const) {
    await team.add({ actorId: PIA, email, role, lastDay: null });
    await team.signedIn({ email, userId, mfaAt: now });
  }
  gulf = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: OMAR,
    })
  ).id;
  await markLog();
});

describe('Scenario: Ask, then agree', () => {
  it('asking changes nothing; Theo agreeing suspends once, and the platform log names both people and the reason', async () => {
    const id = await askToSuspend();
    expect(await status()).toBe('active');
    expect((await approvals.waiting()).map((r) => [r.id, r.action, r.askedBy, r.expiresAt.toISOString()])).toEqual([
      [id, 'workspaces.suspend', PIA, '2026-12-27T09:00:00.000Z'],
    ]);

    now = new Date('2026-12-26T10:30:00.000Z');
    await agreeToSuspend(id);
    expect(await status()).toBe('suspended');
    expect((await platformLog()).map((e) => [e.action, e.actor_id, e.subject_id, e.note])).toEqual([
      ['approval.asked', PIA, id, null],
      ['approval.agreed', THEO, id, null],
      ['workspace.suspended', PIA, gulf, REASON],
    ]);
    expect(await requests()).toEqual([{ decision: 'agreed', decided_by: THEO, used: true }]);
    expect(await approvals.waiting()).toEqual([]);
  });

  it('no audit value holds an email or the input', async () => {
    await agreeToSuspend(await askToSuspend());
    const log = (await platformLog()).filter((e) => e.action.startsWith('approval.'));
    expect(log).toHaveLength(2);
    for (const { row } of log) {
      expect(row).not.toContain('@example.com');
      expect(row).not.toContain(REASON);
    }
  });
});

describe('Scenario: Never the same person', () => {
  // SAFETY: mutation check: removed `if (request.askedBy === actorId) throw new ApprovalError('same_person')` from decidable -> this test failed (the constraint refused instead, with a database error)
  it('Pia cannot agree to her own request: refused, and nothing changes', async () => {
    const id = await askToSuspend();
    await expectNothingChanged(() => agreeToSuspend(id, PIA), 'same_person');
    await expectNothingChanged(() => approvals.refuse({ actorId: PIA, requestId: id }), 'same_person');
    expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
  });

  // SAFETY: mutation check: dropped the constraint approval_request_two_people before the update -> this test failed
  it('the database refuses the same person as asker and decider, whatever the code does', async () => {
    const id = await askToSuspend();
    await expect(
      admin.execute(
        sql`update ops.approval_request set decided_by = asked_by, decision = 'agreed', decided_at = now(), used_at = now() where id = ${id}`,
      ),
    ).rejects.toThrow(/approval_request_two_people/);
  });
});

describe('Scenario Outline: A request that cannot be used changes nothing', () => {
  // SAFETY: mutation check: removed `gt(approvalRequest.expiresAt, now)` from the guarded update's `open` -> this test failed
  it('older than 24 hours', async () => {
    const id = await askToSuspend();
    now = new Date('2026-12-27T09:00:00.000Z');
    await expectNothingChanged(() => agreeToSuspend(id), 'not_usable');
    expect(await approvals.waiting()).toEqual([]);
    // One millisecond earlier it was still open.
    now = new Date('2026-12-27T08:59:59.999Z');
    await agreeToSuspend(id);
    expect(await status()).toBe('suspended');
  });

  // SAFETY: mutation check: removed `isNull(approvalRequest.decision)` from the guarded update's `open` -> this test, "refused" and "the guarded update alone lets one of two transactions through" failed
  it('already used', async () => {
    const id = await askToSuspend();
    await agreeToSuspend(id);
    await workspaces.changeStatus({ operatorId: THEO, workspaceId: gulf, change: 'reactivate', reason: REASON });
    const before = await platformLog();
    await expect(agreeToSuspend(id)).rejects.toSatisfy(refusal('not_usable'));
    expect(await status()).toBe('active');
    expect(await platformLog()).toEqual(before);
  });

  it('refused', async () => {
    const id = await askToSuspend();
    await approvals.refuse({ actorId: THEO, requestId: id });
    expect((await platformLog()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['approval.asked', PIA, id],
      ['approval.refused', THEO, id],
    ]);
    await expectNothingChanged(() => agreeToSuspend(id), 'not_usable');
    expect(await requests()).toEqual([{ decision: 'refused', decided_by: THEO, used: false }]);
  });

  // SAFETY: mutation check: removed `eq(approvalRequest.inputHash, inputHash)` from the guarded update -> the first two cases failed
  // SAFETY: mutation check: removed `eq(approvalRequest.action, action)` from the guarded update -> the third case failed
  it.each([
    ['a different workspace', () => ({ input: suspension(user(99)) })],
    ['another reason', () => ({ input: { ...suspension(), reason: 'A different reason entirely' } })],
    ['another action', () => ({ action: 'workspaces.reactivate' as const })],
  ])('agreed for %s', async (_label, as) => {
    const id = await askToSuspend();
    await expectNothingChanged(() => agreeToSuspend(id, THEO, as()), 'not_usable');
    expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
  });

  // SAFETY: mutation check: removed `if (!(await may(actorId))) throw new ApprovalError('role_refused')` from decidable -> this test failed
  it('agreed by someone whose role may not do it: Rania K, Support', async () => {
    const id = await askToSuspend();
    await expectNothingChanged(() => agreeToSuspend(id, RANIA), 'role_refused');
    await expectNothingChanged(() => approvals.refuse({ actorId: RANIA, requestId: id }), 'role_refused');
    // Someone who is not on the team at all.
    await expectNothingChanged(() => agreeToSuspend(id, OMAR), 'role_refused');
  });

  // SAFETY: mutation check: removed `if (!(await may(request.askedBy))) throw new ApprovalError('asker_gone')` from decidable -> all three cases failed
  it.each([
    ['paused', (id: string) => team.change({ actorId: PIA, operatorId: id, paused: true })],
    ['removed', (id: string) => team.remove({ actorId: PIA, operatorId: id })],
    ['moved to a role that may not', (id: string) => team.change({ actorId: PIA, operatorId: id, role: 'support' })],
  ])('asked by someone since %s', async (_label, leave) => {
    const id = await askToSuspend(TOM);
    const [tom] = await admin.execute<{ id: string }>(sql`select id from ops.operator where user_id = ${TOM}`);
    await leave(tom?.id ?? '');
    await expectNothingChanged(() => agreeToSuspend(id), 'asker_gone');
  });

  // SAFETY: mutation check: `refuse` checked the asker too (decidable(…, true)) -> this test failed with asker_gone
  it('a request whose asker has left can still be refused, which is how it is cleared', async () => {
    const id = await askToSuspend(TOM);
    const [tom] = await admin.execute<{ id: string }>(sql`select id from ops.operator where user_id = ${TOM}`);
    await team.remove({ actorId: PIA, operatorId: tom?.id ?? '' });
    await markLog();
    await approvals.refuse({ actorId: THEO, requestId: id });
    expect((await platformLog()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['approval.refused', THEO, id],
    ]);
    expect(await approvals.waiting()).toEqual([]);
  });

  it('a request that does not exist', async () => {
    await expectNothingChanged(() => agreeToSuspend(user(404)), 'not_usable');
  });
});

describe('Scenario: Two clicks apply once', () => {
  it('two agreements sent at the same time: one suspension, one entry of each kind', async () => {
    const id = await askToSuspend();
    const results = await Promise.allSettled([agreeToSuspend(id), agreeToSuspend(id, TOM)]);
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(await status()).toBe('suspended');
    expect((await platformLog()).map((e) => e.action)).toEqual([
      'approval.asked',
      'approval.agreed',
      'workspace.suspended',
    ]);
    // One entry per log: the workspace's own log has the suspension once too.
    expect((await audit.listOperatorEntries(gulf)).filter((e) => e.action === 'workspace.suspended')).toHaveLength(1);
  });

  it('the guarded update alone lets one of two transactions through', async () => {
    const id = await askToSuspend();
    const agree = (decider: string) =>
      app.transaction((tx) =>
        approvals.agree(tx, { actorId: decider, requestId: id, action: 'workspaces.suspend', input: suspension() }),
      );
    const results = await Promise.allSettled([agree(THEO), agree(TOM)]);
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')?.reason).toSatisfy(refusal('not_usable'));
    expect((await platformLog()).filter((e) => e.action === 'approval.agreed')).toHaveLength(1);
  });
});

// AIV-P2-227: the person who asked, and nobody else, takes their own waiting request back.
describe('Take back my own request (AIV-P2-227)', () => {
  it('Scenario: Take it back: the request leaves the list, the workspace stays active, one entry by Pia with the id and the action only', async () => {
    const id = await askToSuspend();
    now = new Date('2026-12-26T09:20:00.000Z');
    await approvals.withdraw({ actorId: PIA, requestId: id });
    expect(await approvals.waiting()).toEqual([]);
    expect(await status()).toBe('active');
    expect(await requests()).toEqual([{ decision: 'withdrawn', decided_by: PIA, used: false }]);
    const log = await platformLog();
    expect(log.map((e) => [e.action, e.actor_id, e.subject_id, e.note])).toEqual([
      ['approval.asked', PIA, id, null],
      ['approval.withdrawn', PIA, id, null],
    ]);
    const [entry] = await admin.execute<{ before: unknown; after: unknown }>(
      sql`select before, after from audit.platform_entry where action = 'approval.withdrawn' and subject_id = ${id}`,
    );
    expect(entry).toEqual({ before: null, after: { operatorAction: 'workspaces.suspend' } });
    expect(log.at(-1)?.row).not.toContain(REASON);
    expect(log.at(-1)?.row).not.toContain('@example.com');
  });

  // SAFETY: mutation check: removed `if (request.askedBy !== actorId) throw new ApprovalError('not_asker')` from withdraw -> all three cases failed (the constraint refused instead, with a database error)
  it.each([
    ['Theo, an Owner', THEO],
    ['Tom B', TOM],
    ['Rania K, Support', RANIA],
  ])(
    'Scenario: Only the person who asked may use it: %s is refused and the request still waits',
    async (_who, actor) => {
      const id = await askToSuspend();
      await expectNothingChanged(approvals.withdraw({ actorId: actor, requestId: id }), 'not_asker');
      expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
      // Theo can still agree to it.
      await agreeToSuspend(id);
      expect(await status()).toBe('suspended');
    },
  );

  // SAFETY: mutation check: removed `isNull(approvalRequest.decision)` from the guarded update's `open` -> the first, second and fourth cases failed (the first with the used_when_agreed constraint's database error)
  // SAFETY: mutation check: removed `gt(approvalRequest.expiresAt, now)` from the guarded update's `open` -> the third case failed
  it.each([
    ['agreed and applied', async (id: string) => void (await agreeToSuspend(id))],
    ['refused', (id: string) => approvals.refuse({ actorId: THEO, requestId: id })],
    ['older than 24 hours', async () => void (now = new Date('2026-12-27T09:00:00.000Z'))],
    ['already taken back', (id: string) => approvals.withdraw({ actorId: PIA, requestId: id })],
  ])('Scenario Outline: a request that is %s cannot be taken back, and nothing is written', async (_state, close) => {
    const id = await askToSuspend();
    await close(id);
    const before = { log: await platformLog(), rows: await requests(), status: await status() };
    await expect(approvals.withdraw({ actorId: PIA, requestId: id })).rejects.toSatisfy(refusal('not_usable'));
    expect({ log: await platformLog(), rows: await requests(), status: await status() }).toEqual(before);
  });

  it('a request that does not exist cannot be taken back', async () => {
    await expectNothingChanged(approvals.withdraw({ actorId: PIA, requestId: user(404) }), 'not_usable');
  });

  // SAFETY: mutation check: removed `isNull(approvalRequest.decision)` from the guarded update's `open` -> this test failed (the workspace was suspended)
  it('Scenario: A request taken back can never be used: Theo agreeing from an old page changes nothing', async () => {
    const id = await askToSuspend();
    await approvals.withdraw({ actorId: PIA, requestId: id });
    await expectNothingChanged(agreeToSuspend(id), 'not_usable');
    await expectNothingChanged(approvals.refuse({ actorId: THEO, requestId: id }), 'not_usable');
    expect(await requests()).toEqual([{ decision: 'withdrawn', decided_by: PIA, used: false }]);
  });

  // SAFETY: mutation check: removed `isNull(approvalRequest.decision)` from the guarded update's `open` -> this test failed (both succeeded, or the constraint's database error)
  it('Scenario: Taken back and agreed at the same moment: exactly one succeeds, with one closing entry', async () => {
    for (let round = 0; round < 6; round++) {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
      now = new Date(now.getTime() + 1000);
      await markLog();
      const id = (await approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() })).id;
      const pair = [approvals.withdraw({ actorId: PIA, requestId: id }), agreeToSuspend(id)];
      const [tookBack, agreed] = (await Promise.allSettled(round % 2 ? pair.toReversed() : pair)).map(
        (r) => r.status === 'fulfilled',
      );
      const [pia, theo] = round % 2 ? [agreed, tookBack] : [tookBack, agreed];
      expect([pia, theo].filter(Boolean)).toHaveLength(1);
      expect(await status()).toBe(theo ? 'suspended' : 'active');
      const closing = (await platformLog()).filter((e) => /^approval\.(agreed|withdrawn|refused)$/.test(e.action));
      expect(closing.map((e) => e.action)).toEqual([theo ? 'approval.agreed' : 'approval.withdrawn']);
    }
  });

  // SAFETY: mutation check: changed approval_request_open_idx in the test to cover every row (not only undecided ones) -> this test failed (alreadyWaiting, no new request)
  it('Scenario: Ask for the same change again at once: a new request waits, open for 24 hours', async () => {
    const first = await askToSuspend();
    await approvals.withdraw({ actorId: PIA, requestId: first });
    now = new Date('2026-12-26T09:05:00.000Z');
    const again = await approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() });
    expect(again).toEqual({ id: expect.not.stringMatching(first), alreadyWaiting: false });
    expect((await approvals.waiting()).map((r) => [r.id, r.expiresAt.toISOString()])).toEqual([
      [again.id, '2026-12-27T09:05:00.000Z'],
    ]);
  });

  // SAFETY: mutation check: restored the old constraint (`decided_by is null or decided_by <> asked_by`) in the test -> "withdrawn by Pia" and "withdrawn by Theo" failed
  // SAFETY: mutation check: dropped approval_request_two_people in the test -> the three "refuses" rows failed
  it.each([
    ['withdrawn', 'Pia', PIA, true],
    ['withdrawn', 'Theo', THEO, false],
    ['agreed', 'Pia', PIA, false],
    ['refused', 'Pia', PIA, false],
  ] as const)(
    'Scenario Outline: the database keeps the two-person rule: "%s" by %s, written straight as the app role',
    async (decision, _who, by, accepted) => {
      const id = await askToSuspend();
      const write = app.execute(
        sql`update ops.approval_request set decided_by = ${by}, decision = ${decision}, decided_at = now(),
              used_at = ${decision === 'agreed' ? sql`now()` : sql`null`} where id = ${id}`,
      );
      if (accepted) await write;
      else await expect(write).rejects.toThrow(/approval_request_two_people/);
      expect(await requests()).toEqual([
        accepted
          ? { decision: 'withdrawn', decided_by: PIA, used: false }
          : { decision: null, decided_by: null, used: false },
      ]);
    },
  );

  it('a request taken back can never be marked used, whatever the code does', async () => {
    const id = await askToSuspend();
    await approvals.withdraw({ actorId: PIA, requestId: id });
    await expect(app.execute(sql`update ops.approval_request set used_at = now() where id = ${id}`)).rejects.toThrow(
      /approval_request_used_when_agreed/,
    );
  });
});

const region = (version: number) => ({ version, revision: 0, previousKey: null, key: 'oman', label: 'Oman' });
const version = async () => (await editor.getEditor()).published.version;

describe('one open request per change', () => {
  // SAFETY: mutation check: dropped the unique index approval_request_open_idx in the test -> this test failed (two rows)
  it('asking twice for the same change stores one request and answers with it, whoever asks', async () => {
    const first = await approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() });
    const again = await approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() });
    const byTom = await approvals.ask({ actorId: TOM, action: 'workspaces.suspend', input: suspension() });
    expect([first.alreadyWaiting, again, byTom]).toEqual([
      false,
      { id: first.id, alreadyWaiting: true },
      { id: first.id, alreadyWaiting: true },
    ]);
    expect(await requests()).toHaveLength(1);
    expect((await platformLog()).map((e) => e.action)).toEqual(['approval.asked']);
    // So no second agreement is left over: once it is agreed and the workspace reactivated, nothing can suspend it again.
    await agreeToSuspend(first.id);
    await workspaces.changeStatus({ operatorId: THEO, workspaceId: gulf, change: 'reactivate', reason: REASON });
    await expect(agreeToSuspend(first.id)).rejects.toSatisfy(refusal('not_usable'));
    expect(await status()).toBe('active');
    // A decided request no longer blocks asking again; another input never did.
    expect(
      (await approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() })).alreadyWaiting,
    ).toBe(false);
  });

  it('a request left to expire is closed by the next identical ask, by nobody', async () => {
    const old = await askToSuspend();
    now = new Date('2026-12-27T09:00:00.000Z');
    const next = await approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() });
    expect(next).toEqual({ id: expect.not.stringMatching(old), alreadyWaiting: false });
    expect(await requests()).toEqual([
      { decision: 'expired', decided_by: null, used: false },
      { decision: null, decided_by: null, used: false },
    ]);
  });
});

describe('a decision racing a change to the team', () => {
  // SAFETY: mutation check: removed `.for('share')` from operatorsByUserIds -> this test failed (the pause did not wait)
  it('a pause of the asker waits for an agreement that has read their row, so the two cannot cross', async () => {
    const id = await askToSuspend(TOM);
    const [tom] = await admin.execute<{ id: string }>(sql`select id from ops.operator where user_id = ${TOM}`);
    const held = Promise.withResolvers<void>();
    const afterAgree = Promise.withResolvers<void>();
    const agreement = workspaces.changeStatus({ operatorId: TOM, ...suspension() }, async (tx) => {
      await approvals.agree(tx, { actorId: THEO, requestId: id, action: 'workspaces.suspend', input: suspension() });
      afterAgree.resolve();
      await held.promise;
    });
    await afterAgree.promise;
    let paused = false;
    const pause = team
      .change({ actorId: PIA, operatorId: tom?.id ?? '', paused: true })
      .then(() => void (paused = true));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(paused).toBe(false);
    held.resolve();
    await Promise.all([agreement, pause]);
    expect(paused).toBe(true);
    expect(await status()).toBe('suspended');
  });
});

describe('publishing master data through the same agreement', () => {
  it('a save is published once, as the person who asked, when a second person agrees', async () => {
    await team.add({ actorId: PIA, email: 'quinn.q@example.com', role: 'quality', lastDay: null });
    await team.signedIn({ email: 'quinn.q@example.com', userId: user(14), mfaAt: now });
    await markLog();
    const before = await version();
    const input = { kind: 'region', input: region(before) };
    const { id } = await approvals.ask({ actorId: user(14), action: 'master_data.publish', input });
    expect(await version()).toBe(before);
    const publish = () =>
      editor.live.saveDraftRegion(user(14), region(before), (tx) =>
        approvals.agree(tx, { actorId: PIA, requestId: id, action: 'master_data.publish', input }),
      );
    await publish();
    expect(await version()).toBe(before + 1);
    const log = (await platformLog()).map((e) => [e.action, e.actor_id]);
    expect(log[0]).toEqual(['approval.asked', user(14)]);
    expect(log[1]).toEqual(['approval.agreed', PIA]);
    expect(log.at(-1)).toEqual(['catalogue.published', user(14)]);

    // The same request again publishes nothing.
    await expect(
      editor.live.saveDraftRegion(user(14), { ...region(before + 1), key: 'qatar', label: 'Qatar' }, (tx) =>
        approvals.agree(tx, { actorId: PIA, requestId: id, action: 'master_data.publish', input }),
      ),
    ).rejects.toSatisfy(refusal('not_usable'));
    expect(await version()).toBe(before + 1);
  });

  it('a save the catalogue refuses leaves the request waiting, to refuse or to expire', async () => {
    const before = await version();
    const input = { kind: 'region', input: region(before - 1) };
    const { id } = await approvals.ask({ actorId: PIA, action: 'master_data.publish', input });
    await expect(
      editor.live.saveDraftRegion(PIA, region(before - 1), (tx) =>
        approvals.agree(tx, { actorId: THEO, requestId: id, action: 'master_data.publish', input }),
      ),
    ).rejects.toThrow();
    expect(await version()).toBe(before);
    expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
  });
});

/** Everything a dry run must leave as it was. */
const state = async () => ({
  version: await version(),
  audit: (await wholeLog()).length,
  outbox: (await admin.execute<{ n: number }>(sql`select count(*)::int as n from jobs.outbox`))[0]?.n,
  drafts: (await admin.execute<{ n: number }>(sql`select count(*)::int as n from jobs.catalogue_version`))[0]?.n,
});

describe('a dry run of a master data save (what asking and the preview run)', () => {
  // SAFETY: mutation check: removed `if (dry) throw new DryRun(changes)` from the live save -> this test failed (a version was published)
  it('answers what the save would change and leaves the version, the audit log and the outbox as they were', async () => {
    const before = await state();
    const changes = await editor.live.dryRun('saveDraftRegion', PIA, {
      ...region(before.version),
      key: 'bahrain',
      label: 'Bahrain',
    });
    expect(changes.map((c) => [c.kind, c.name])).toEqual([['added', 'Bahrain']]);
    expect(await state()).toEqual(before);
  });

  it("a save the rules refuse is refused by the dry run with the save's own error, and nothing is left", async () => {
    const before = await state();
    await expect(editor.live.dryRun('saveDraftRegion', PIA, region(before.version - 1))).rejects.toMatchObject({
      code: 'stale',
    });
    const family = { version: before.version, revision: 0, adding: true, key: 'sales_twice', label: 'sales' };
    await expect(editor.live.dryRun('saveDraftFamily', PIA, family)).rejects.toMatchObject({ code: 'duplicate' });
    // The duplicate warning is still overridden by a reason: the same save then passes its dry run.
    const insisted = { ...family, duplicateReason: 'Field sales is its own family here' };
    expect((await editor.live.dryRun('saveDraftFamily', PIA, insisted)).map((c) => c.kind)).toEqual(['added']);
    expect(await state()).toEqual(before);
  });
});

describe('the table', () => {
  it('the app role can write a decision and nothing else: a stored input and its hash cannot change', async () => {
    await askToSuspend();
    for (const change of [
      sql`update ops.approval_request set input = '{}'::jsonb`,
      sql`update ops.approval_request set input_hash = 'x'`,
      sql`update ops.approval_request set action = 'team.owner'`,
      sql`update ops.approval_request set asked_by = ${THEO}`,
      sql`update ops.approval_request set expires_at = now() + interval '1 year'`,
    ])
      await expect(app.execute(change)).rejects.toThrow(/42501/);
  });

  it('the app role cannot remove a request', async () => {
    await askToSuspend();
    await expect(app.execute(sql`delete from ops.approval_request`)).rejects.toThrow(/42501/);
  });
});
