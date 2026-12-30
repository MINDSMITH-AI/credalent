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
import { withWorkspace } from '@credalent/db/with-workspace';
import type { ComposeInput } from '@credalent/notifications';
import { createMessageConsole, createMessageSweep } from '@credalent/notifications/composition';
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
// In the order it was written: an entry's id is a UUIDv7 that counts up within this process. Not `ctid`: a rolled-back
// write leaves a dead row whose place a later entry takes once the page is pruned, which put it before `mark`.
const wholeLog = () =>
  admin.execute<{ action: string; actor_id: string; subject_id: string | null; note: string | null; row: string }>(
    sql`select action, actor_id, subject_id, note, e::text as row from audit.platform_entry e order by e.id`,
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
      alsoNeeds: [],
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
    await expectNothingChanged(() => approvals.refuse({ actorId: PIA, requestId: id, alsoNeeds: [] }), 'same_person');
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
    await approvals.refuse({ actorId: THEO, requestId: id, alsoNeeds: [] });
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
    await expectNothingChanged(
      () => approvals.refuse({ actorId: RANIA, requestId: id, alsoNeeds: [] }),
      'role_refused',
    );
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
    await approvals.refuse({ actorId: THEO, requestId: id, alsoNeeds: [] });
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
        approvals.agree(tx, {
          actorId: decider,
          requestId: id,
          action: 'workspaces.suspend',
          input: suspension(),
          alsoNeeds: [],
        }),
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
      await expectNothingChanged(() => approvals.withdraw({ actorId: actor, requestId: id }), 'not_asker');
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
    ['refused', (id: string) => approvals.refuse({ actorId: THEO, requestId: id, alsoNeeds: [] })],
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
    await expectNothingChanged(() => approvals.withdraw({ actorId: PIA, requestId: user(404) }), 'not_usable');
  });

  // SAFETY: mutation check: removed `isNull(approvalRequest.decision)` from the guarded update's `open` -> this test failed (the workspace was suspended)
  it('Scenario: A request taken back can never be used: Theo agreeing from an old page changes nothing', async () => {
    const id = await askToSuspend();
    await approvals.withdraw({ actorId: PIA, requestId: id });
    await expectNothingChanged(() => agreeToSuspend(id), 'not_usable');
    await expectNothingChanged(() => approvals.refuse({ actorId: THEO, requestId: id, alsoNeeds: [] }), 'not_usable');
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

// AIV-P2-226: a message to more than 500 people, through the same agreement. The notifications module is the real one;
// who is in the workspace is made up (opaque ids), so 620 people need no 620 accounts.
const MINA = user(15); // Marketing
const crowdPerson = (i: number) => `0190d4a2-0000-7000-8000-7${String(i).padStart(11, '0')}`;
let crowdSize = 620;
const newsReads = () => ({
  workspaceIds: async () => [gulf],
  inWorkspace: <T>(workspaceId: string, work: Parameters<typeof withWorkspace<T>>[2]) =>
    withWorkspace(app, workspaceId, work),
  members: (async () =>
    Array.from({ length: crowdSize }, (_, i) => ({ userId: crowdPerson(i), role: 'recruiter' }))) as never,
  problemWorkspaces: async () => [],
});
const newsConsole = () => createMessageConsole({ db: app, audit, reads: newsReads(), now: () => now }).messages;
const newsFanOut = () => createMessageSweep({ db: app, reads: newsReads(), now: () => now })();
const newsMessage = (over: Partial<ComposeInput> = {}): ComposeInput => ({
  roles: ['admin', 'recruiter'],
  scope: 'all',
  problemId: null,
  workspaceIds: [],
  service: false,
  kind: 'good_to_know',
  title: 'Planned maintenance on Friday',
  body: 'Credalent is read-only on Friday from 22:00 to 23:00 Gulf time.',
  button: 'Read more',
  target: 'help',
  at: null,
  ...over,
});
/** What the console stores for the request: the kind and the validated message, with the planned one's id. */
const storedInput = (id: string | null, m: ComposeInput) => ({ kind: 'message', input: { id, message: m } });
const askNews = async (m: ComposeInput, id: string | null = null, actorId = PIA) =>
  (await approvals.ask({ actorId, action: 'news.send_many', input: storedInput(id, m) })).id;
/** The rights a message itself needs, as the console reads them from the stored request (`messageRights`). */
const rightsOf = (m: ComposeInput): OperatorAction[] => [
  ...(m.kind === 'act_now' ? (['news.act_now'] as const) : []),
  ...(m.scope === 'chosen' ? (['workspaces.view'] as const) : []),
];
/** As the console's agree action does it: the send as the asker, with the agreement first in its transaction. */
const agreeNews = (requestId: string, m: ComposeInput, id: string | null = null, decider = THEO, asker = PIA) => {
  const agreed = (tx: Parameters<Parameters<typeof app.transaction>[0]>[0]) =>
    approvals.agree(tx, {
      actorId: decider,
      requestId,
      action: 'news.send_many',
      input: storedInput(id, m),
      alsoNeeds: rightsOf(m),
    });
  return id === null ? newsConsole().create(asker, m, agreed) : newsConsole().change(asker, id, m, agreed);
};
const storedNews = () =>
  admin.execute<{ id: string; title: string; created_by: string; expected_count: number; agreed: boolean }>(
    sql`select id, title, created_by, expected_count, second_person_agreed as agreed from notifications.broadcast
        order by created_at, id`,
  );
const toldNews = async () =>
  (
    await admin.execute<{ people: number; rows: number }>(
      sql`select count(distinct user_id)::int as people, count(*)::int as rows from notifications.notification
          where subject = 'operator_message'`,
    )
  )[0];
const stillUnused = async () => expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);

describe('News to more than 500 people needs a second person (AIV-P2-226)', () => {
  beforeEach(async () => {
    crowdSize = 620;
    await admin.execute(sql`delete from notifications.notification`);
    await admin.execute(sql`delete from notifications.broadcast_recipient`);
    await admin.execute(sql`delete from notifications.broadcast`);
    await team.add({ actorId: PIA, email: 'mina.m@example.com', role: 'marketing', lastDay: null });
    await team.signedIn({ email: 'mina.m@example.com', userId: MINA, mfaAt: now });
    await markLog();
  });

  it('Scenario: Ask, then agree: nothing is stored or sent until Theo agrees; then one message, as Pia, to all 620 once each', async () => {
    const m = newsMessage();
    const id = await askNews(m);
    expect(await storedNews()).toEqual([]);
    expect(await newsFanOut()).toEqual({ sent: 0, failed: 0 });
    expect(await toldNews()).toEqual({ people: 0, rows: 0 });

    await agreeNews(id, m);
    const [sent] = await storedNews();
    expect(await storedNews()).toHaveLength(1);
    expect(sent).toMatchObject({ created_by: PIA, expected_count: 620, agreed: true });
    expect(await newsFanOut()).toEqual({ sent: 1, failed: 0 });
    expect(await newsFanOut()).toEqual({ sent: 0, failed: 0 });
    expect(await toldNews()).toEqual({ people: 620, rows: 620 });
    const log = await platformLog();
    expect(log.map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['approval.asked', PIA, id],
      ['approval.agreed', THEO, id],
      ['news.created', PIA, sent?.id],
    ]);
    // The words stay in the request and the message: no audit value holds a title, a text or an email.
    for (const { row } of log) {
      expect(row).not.toContain('maintenance');
      expect(row).not.toContain('read-only');
      expect(row).not.toContain('@example.com');
    }
    expect(await requests()).toEqual([{ decision: 'agreed', decided_by: THEO, used: true }]);
  });

  it('a Marketing operator may ask, and another role that may send to many agrees', async () => {
    const m = newsMessage();
    const id = await askNews(m, null, MINA);
    const agreed = (tx: Parameters<Parameters<typeof app.transaction>[0]>[0]) =>
      approvals.agree(tx, {
        actorId: TOM,
        requestId: id,
        action: 'news.send_many',
        input: storedInput(null, m),
        alsoNeeds: [],
      });
    await newsConsole().create(MINA, m, agreed);
    expect((await storedNews()).map((b) => [b.created_by, b.agreed])).toEqual([[MINA, true]]);
  });

  // SAFETY: mutation check: removed `if (request.askedBy === actorId) throw new ApprovalError('same_person')` from decidable -> the first case failed (a database error from approval_request_two_people instead); removed the `may(actorId)` check -> the second failed (a message was stored)
  it.each([
    ['Pia Platform, for her own request', PIA, 'same_person'],
    ['Rania K, Support', RANIA, 'role_refused'],
  ])(
    'Scenario Outline: Nobody gets around the second person: %s is refused, nothing is stored or sent',
    async (_who, decider, code) => {
      const m = newsMessage();
      const id = await askNews(m);
      await expect(agreeNews(id, m, null, decider)).rejects.toSatisfy(refusal(code));
      expect(await storedNews()).toEqual([]);
      expect((await platformLog()).map((e) => e.action)).toEqual(['approval.asked']);
      await stillUnused();
    },
  );

  // SAFETY: mutation check: `may` in decidable checked `request.action` alone (ignored `alsoNeeds`) -> all three cases and the asker test below failed (the message was sent, or the request was refused by Mina)
  it.each([
    ['an "Act now" message', { kind: 'act_now' as const }],
    ['a message to workspaces chosen from a list', { scope: 'chosen' as const }],
    ['an "Act now" message to chosen workspaces', { kind: 'act_now' as const, scope: 'chosen' as const }],
  ])(
    'Scenario Outline: Nobody gets around the second person: %s: Marketing may neither agree nor refuse, an Admin agrees',
    async (_what, over) => {
      const m = newsMessage({ ...over, ...('scope' in over && { workspaceIds: [gulf] }) });
      const id = await askNews(m);
      await expect(agreeNews(id, m, null, MINA)).rejects.toSatisfy(refusal('role_refused'));
      await expect(approvals.refuse({ actorId: MINA, requestId: id, alsoNeeds: rightsOf(m) })).rejects.toSatisfy(
        refusal('role_refused'),
      );
      expect(await storedNews()).toEqual([]);
      expect((await platformLog()).map((e) => e.action)).toEqual(['approval.asked']);
      await stillUnused();
      // Without the message's own rights named, Marketing's role would do: they are what refuses her.
      await agreeNews(id, m, null, TOM);
      expect((await storedNews()).map((b) => [b.created_by, b.agreed])).toEqual([[PIA, true]]);
    },
  );

  it('an asker who has since lost "act now" (an Admin moved to Marketing) no longer sends one; a plain message of theirs still goes', async () => {
    const urgent = newsMessage({ kind: 'act_now' });
    const plain = newsMessage({ title: 'A plain one' });
    const [first, second] = [await askNews(urgent, null, TOM), await askNews(plain, null, TOM)];
    const [tom] = await admin.execute<{ id: string }>(sql`select id from ops.operator where user_id = ${TOM}`);
    await team.change({ actorId: PIA, operatorId: tom?.id ?? '', role: 'marketing' });
    await expect(agreeNews(first, urgent, null, THEO, TOM)).rejects.toSatisfy(refusal('asker_gone'));
    expect(await storedNews()).toEqual([]);
    await agreeNews(second, plain, null, THEO, TOM);
    expect((await storedNews()).map((b) => [b.title, b.created_by])).toEqual([['A plain one', TOM]]);
  });

  // SAFETY: mutation check: removed `eq(approvalRequest.inputHash, inputHash)` from the guarded update -> this test failed (other words were sent on Pia's request)
  it('the agreement is for exactly the words and audience that were asked: any other message is refused', async () => {
    const id = await askNews(newsMessage());
    await expect(agreeNews(id, newsMessage({ title: 'Something else entirely' }))).rejects.toSatisfy(
      refusal('not_usable'),
    );
    await expect(agreeNews(id, newsMessage({ kind: 'act_now' }))).rejects.toSatisfy(refusal('not_usable'));
    expect(await storedNews()).toEqual([]);
    await stillUnused();
  });

  // SAFETY: mutation check: ran `agreed` on a transaction of its own, before the send's (create and change) -> the second case failed (the request was used with no message changed); the first and third are refused before any transaction opens
  it.each([
    [
      'the time planned for the message has passed',
      async () => {
        const m = newsMessage({ at: { day: '2026-12-26', time: '16:00' } });
        const id = await askNews(m);
        now = new Date('2026-12-26T12:00:00.000Z');
        return () => agreeNews(id, m);
      },
      'past_time',
    ],
    [
      'the planned message it changes has gone',
      async () => {
        crowdSize = 300;
        const planned = await newsConsole().create(PIA, newsMessage({ at: { day: '2026-12-26', time: '16:00' } }));
        crowdSize = 620;
        const m = newsMessage({ at: { day: '2026-12-26', time: '16:00' }, title: 'Maintenance moves to Saturday' });
        const id = await askNews(m, planned);
        await newsConsole().end(PIA, planned);
        await markLog();
        return () => agreeNews(id, m, planned);
      },
      'not_planned',
    ],
    [
      'nobody is left in the audience',
      async () => {
        const m = newsMessage();
        const id = await askNews(m);
        crowdSize = 0;
        await markLog();
        return () => agreeNews(id, m);
      },
      'no_audience',
    ],
  ])('Scenario Outline: What can no longer be sent changes nothing: %s', async (_state, given, code) => {
    const attempt = await given();
    const before = { log: await platformLog(), messages: await storedNews() };
    await expect(attempt()).rejects.toThrow(code);
    expect({ log: await platformLog(), messages: await storedNews() }).toEqual(before);
    expect((await requests()).at(-1)).toEqual({ decision: null, decided_by: null, used: false });
    expect(await toldNews()).toEqual({ people: 0, rows: 0 });
  });

  it('Scenario: Two agreements at once send once: one message, each person told once, one entry of each kind', async () => {
    const m = newsMessage();
    const id = await askNews(m);
    const results = await Promise.allSettled([agreeNews(id, m), agreeNews(id, m, null, TOM)]);
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')?.reason).toSatisfy(refusal('not_usable'));
    expect(await storedNews()).toHaveLength(1);
    await newsFanOut();
    expect(await toldNews()).toEqual({ people: 620, rows: 620 });
    expect((await platformLog()).map((e) => e.action)).toEqual(['approval.asked', 'approval.agreed', 'news.created']);
  });

  it('Scenario: Changing an agreed message needs a new agreement: the change waits, and the planned message keeps its words', async () => {
    const at = { day: '2026-12-26', time: '16:00' };
    const first = newsMessage({ at });
    await agreeNews(await askNews(first), first);
    const [planned] = await storedNews();
    const changed = newsMessage({ at, body: 'Credalent is read-only on Saturday from 22:00 to 23:00 Gulf time.' });
    // Alone it is refused by the module; asked, nothing changes until someone agrees.
    await expect(newsConsole().change(PIA, planned?.id ?? '', changed)).rejects.toThrow('needs_second_person');
    const id = await askNews(changed, planned?.id);
    expect((await newsConsole().get(planned?.id ?? ''))?.body).toBe(first.body);
    await agreeNews(id, changed, planned?.id, TOM);
    const after = await newsConsole().get(planned?.id ?? '');
    expect([after?.body, after?.secondPersonAgreed, after?.createdBy]).toEqual([changed.body, true, PIA]);
    expect((await platformLog()).map((e) => [e.action, e.actor_id]).slice(-3)).toEqual([
      ['approval.asked', PIA],
      ['approval.agreed', TOM],
      ['news.changed', PIA],
    ]);
  });

  it('a request Pia took back (AIV-P2-227) sends nothing when Theo agrees from an old page', async () => {
    const m = newsMessage();
    const id = await askNews(m);
    await approvals.withdraw({ actorId: PIA, requestId: id });
    await expect(agreeNews(id, m)).rejects.toSatisfy(refusal('not_usable'));
    expect(await storedNews()).toEqual([]);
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
      await approvals.agree(tx, {
        actorId: THEO,
        requestId: id,
        action: 'workspaces.suspend',
        input: suspension(),
        alsoNeeds: [],
      });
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
        approvals.agree(tx, { actorId: PIA, requestId: id, action: 'master_data.publish', input, alsoNeeds: [] }),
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
        approvals.agree(tx, { actorId: PIA, requestId: id, action: 'master_data.publish', input, alsoNeeds: [] }),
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
        approvals.agree(tx, { actorId: THEO, requestId: id, action: 'master_data.publish', input, alsoNeeds: [] }),
      ),
    ).rejects.toThrow();
    expect(await version()).toBe(before);
    expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
  });
});

const skillState = async (key: string) => (await editor.getEditor()).published.skills.find((k) => k.key === key)?.state;

// AIV-P2-244: a restore goes through the same agreement as any master data save (the `entryState` kind).
describe('restoring an archived skill through the same agreement', () => {
  const REASON_RESTORE = 'Archived by mistake yesterday';
  const change = async (skill: string, to: 'archived' | 'draft') => ({
    version: await version(),
    revision: 0,
    entry: 'skill' as const,
    skill,
    to,
    reason: REASON_RESTORE,
  });

  it('asking changes nothing; the asker cannot agree; refused and expired change nothing; agreeing restores a draft', async () => {
    const skill = (await editor.getEditor()).published.skills.find((k) => k.state === 'published')?.key ?? '';
    await editor.live.setEntryState(PIA, await change(skill, 'archived'));
    const before = await version();
    const input = { kind: 'entryState', input: await change(skill, 'draft') };
    const ask = async () => (await approvals.ask({ actorId: PIA, action: 'master_data.publish', input })).id;
    const agree = async (requestId: string, decider: string) =>
      editor.live.setEntryState(PIA, await change(skill, 'draft'), (tx) =>
        approvals.agree(tx, { actorId: decider, requestId, action: 'master_data.publish', input, alsoNeeds: [] }),
      );
    const unchanged = async () => [await version(), await skillState(skill)];

    const first = await ask();
    expect(await unchanged()).toEqual([before, 'archived']);
    await expect(agree(first, PIA)).rejects.toSatisfy(refusal('same_person'));
    await approvals.refuse({ actorId: THEO, requestId: first, alsoNeeds: [] });
    await expect(agree(first, THEO)).rejects.toSatisfy(refusal('not_usable'));
    const second = await ask();
    now = new Date(now.getTime() + 25 * 3_600_000);
    await expect(agree(second, THEO)).rejects.toSatisfy(refusal('not_usable'));
    expect(await unchanged()).toEqual([before, 'archived']);

    await markLog();
    await agree(await ask(), THEO);
    expect(await unchanged()).toEqual([before + 1, 'draft']);
    // Who asked, who agreed, and the reason; the version's entry is the last write.
    const log = (await platformLog()).filter((e) => e.action !== 'approval.expired'); // closes the expired ask
    expect(log.map((e) => [e.action, e.actor_id])).toEqual([
      ['approval.asked', PIA],
      ['approval.agreed', THEO],
      ['catalogue.draft_opened', PIA],
      ['catalogue.entry_edited', PIA],
      ['catalogue.published', PIA],
    ]);
    expect(log.at(-1)?.note).toBe(REASON_RESTORE);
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
