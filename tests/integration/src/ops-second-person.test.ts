import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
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
const askToSuspend = () => approvals.ask({ actorId: PIA, action: 'workspaces.suspend', input: suspension() });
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
async function expectNothingChanged(attempt: Promise<unknown>, code: string) {
  const before = await platformLog();
  await expect(attempt).rejects.toSatisfy(refusal(code));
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
  const audit = createAudit(app, () => now);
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
    await expectNothingChanged(agreeToSuspend(id, PIA), 'same_person');
    await expectNothingChanged(approvals.refuse({ actorId: PIA, requestId: id }), 'same_person');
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
    await expectNothingChanged(agreeToSuspend(id), 'not_usable');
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
    await expectNothingChanged(agreeToSuspend(id), 'not_usable');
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
    await expectNothingChanged(agreeToSuspend(id, THEO, as()), 'not_usable');
    expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
  });

  // SAFETY: mutation check: removed `if (!(await may(actorId))) throw new ApprovalError('role_refused')` from decidable -> this test failed
  it('agreed by someone whose role may not do it: Rania K, Support', async () => {
    const id = await askToSuspend();
    await expectNothingChanged(agreeToSuspend(id, RANIA), 'role_refused');
    await expectNothingChanged(approvals.refuse({ actorId: RANIA, requestId: id }), 'role_refused');
    // Someone who is not on the team at all.
    await expectNothingChanged(agreeToSuspend(id, OMAR), 'role_refused');
  });

  // SAFETY: mutation check: removed `if (!(await may(request.askedBy))) throw new ApprovalError('asker_gone')` from decidable -> all three cases failed
  it.each([
    ['paused', (id: string) => team.change({ actorId: PIA, operatorId: id, paused: true })],
    ['removed', (id: string) => team.remove({ actorId: PIA, operatorId: id })],
    ['moved to a role that may not', (id: string) => team.change({ actorId: PIA, operatorId: id, role: 'support' })],
  ])('asked by someone since %s', async (_label, leave) => {
    const id = await approvals.ask({ actorId: TOM, action: 'workspaces.suspend', input: suspension() });
    const [tom] = await admin.execute<{ id: string }>(sql`select id from ops.operator where user_id = ${TOM}`);
    await leave(tom?.id ?? '');
    await expectNothingChanged(agreeToSuspend(id), 'asker_gone');
  });

  it('a request that does not exist', async () => {
    await expectNothingChanged(agreeToSuspend(user(404)), 'not_usable');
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

const region = (version: number) => ({ version, revision: 0, previousKey: null, key: 'oman', label: 'Oman' });
const version = async () => (await editor.getEditor()).published.version;

describe('publishing master data through the same agreement', () => {
  it('a save is published once, as the person who asked, when a second person agrees', async () => {
    await team.add({ actorId: PIA, email: 'quinn.q@example.com', role: 'quality', lastDay: null });
    await team.signedIn({ email: 'quinn.q@example.com', userId: user(14), mfaAt: now });
    await markLog();
    const before = await version();
    const input = { kind: 'region', input: region(before) };
    const id = await approvals.ask({ actorId: user(14), action: 'master_data.publish', input });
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
    const id = await approvals.ask({ actorId: PIA, action: 'master_data.publish', input });
    await expect(
      editor.live.saveDraftRegion(PIA, region(before - 1), (tx) =>
        approvals.agree(tx, { actorId: THEO, requestId: id, action: 'master_data.publish', input }),
      ),
    ).rejects.toThrow();
    expect(await version()).toBe(before);
    expect(await requests()).toEqual([{ decision: null, decided_by: null, used: false }]);
  });
});

describe('the table', () => {
  it('the app role cannot remove a request', async () => {
    await askToSuspend();
    await expect(app.execute(sql`delete from ops.approval_request`)).rejects.toThrow(/42501/);
  });
});
