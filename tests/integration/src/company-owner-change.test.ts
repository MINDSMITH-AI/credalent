import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import {
  ForbiddenError,
  type AssignableRole,
  type OwnerReplacement,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { handOverBell } from '@credalent/notifications/composition';
import { createOwnerChangeSweep, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P2-205 (ADR-029 points 6 and 10) against real PostgreSQL, connected as the non-owner aivera_app role: two
// operators replace a company's owner who has left, the owner's 3 days to stop it, and the worker's step with an
// injected clock. Synthetic cast only: Pia Platform and Theo are operators; Ayesha Perera owns "Meridian Talent".
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [AYESHA, YARA, OMAR, RANA, PIA, THEO] = [user(1), user(2), user(3), user(4), user(91), user(92)];
const DAY = 86_400_000;
const T0 = new Date('2026-12-01T10:00:00Z');
const REASON = 'The owner left the company in November and nobody can hand over.';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let now = T0;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 4 });
  workspaces = createWorkspaces(
    app,
    createAudit(app, () => now),
    () => now,
    undefined,
    undefined,
    handOverBell(() => now),
  );
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(() => {
  now = T0;
});

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);
const addMember = (workspaceId: string, userId: string, role: AssignableRole) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );
const setMember = (workspaceId: string, userId: string, set: { role?: string; status?: string }) =>
  admin.execute(
    sql`update workspaces.member set role = coalesce(${set.role ?? null}, role), status = coalesce(${set.status ?? null}, status)
      where workspace_id = ${workspaceId} and user_id = ${userId}`,
  );
const setStatus = (workspaceId: string, status: string) =>
  admin.execute(sql`update workspaces.workspace set status = ${status} where id = ${workspaceId}`);
/** A company with Ayesha the owner, Yara and Omar admins, Rana a recruiter. */
const company = async (name: string) => {
  const { id } = await workspaces.createWorkspace({
    name,
    company: name,
    hiringFocus: 'several',
    synthetic: true,
    creatorUserId: AYESHA,
  });
  // The creator is the owner already (ADR-029 point 10); stated here so the fixture does not rest on it.
  await setMember(id, AYESHA, { role: 'owner' });
  await addMember(id, YARA, 'admin');
  await addMember(id, OMAR, 'admin');
  await addMember(id, RANA, 'recruiter');
  return id;
};
const roles = async (workspaceId: string) =>
  Object.fromEntries(
    (
      await admin.execute<{ user_id: string; role: string }>(
        sql`select user_id, role from workspaces.member where workspace_id = ${workspaceId} and status = 'active'`,
      )
    ).map((m) => [m.user_id, m.role]),
  );
const START = { [AYESHA]: 'owner', [YARA]: 'admin', [OMAR]: 'admin', [RANA]: 'recruiter' };
const CHANGED = { ...START, [AYESHA]: 'admin', [YARA]: 'owner' };
type Logged = { action: string; actor: string; note: string | null; before: unknown; after: unknown };
/** The company's own log and the platform log, for this workspace's change of owner. */
const logs = async (workspaceId: string) => ({
  company: [
    ...(await admin.execute<Logged & { actor_type: string }>(
      sql`select action, actor_type, actor_id as actor, note, before, after from audit.entry
        where workspace_id = ${workspaceId} and action like 'owner.change%' order by seq`,
    )),
  ].map((e) => ({ ...e })),
  platform: [
    ...(await admin.execute<Logged>(
      sql`select action, actor_id as actor, note, before, after from audit.platform_entry
        where subject_id = ${workspaceId} and action like 'owner.change%' order by occurred_at`,
    )),
  ].map((e) => ({ ...e })),
});
const waiting = async (workspaceId: string) =>
  (
    await admin.execute<{ from_user_id: string; to_user_id: string; asked_by: string; agreed_by: string; at: string }>(
      sql`select from_user_id, to_user_id, asked_by, agreed_by, apply_at::text as at from workspaces.owner_change
        where workspace_id = ${workspaceId}`,
    )
  )[0] ?? null;
type Replace = Parameters<WorkspacesContract['replaceOwner']>;
const replace = (workspaceId: string, over: Partial<Replace[0]> = {}, alongside?: Replace[1]) =>
  workspaces.replaceOwner(
    { askedBy: PIA, agreedBy: THEO, workspaceId, toUserId: YARA, reason: REASON, ownerCanBeTold: true, ...over },
    alongside,
  );
const code = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );
const job = (workspaceId: string) => workspaces.applyOwnerChange(workspaceId);
const stop = (workspaceId: string, userId = AYESHA, told?: Parameters<WorkspacesContract['stopOwnerChange']>[1]) =>
  as(userId, workspaceId, (ctx) => workspaces.stopOwnerChange(ctx, told));

/** Resolves once another transaction waits on a lock, so the first is released only after the second is stuck. */
async function waitForLockWait() {
  for (let tries = 0; tries < 200; tries += 1) {
    const [row] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock'`,
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('no transaction waited on a lock');
}

describe('Scenario: Change the owner', () => {
  it('once Theo agrees Ayesha stays the owner, is told the date in the same transaction, and both logs record it', async () => {
    const id = await company('Meridian Talent');
    const told: OwnerReplacement[] = [];
    const stored = await replace(id, {}, async (_tx, replacement) => void told.push(replacement));
    const applyAt = new Date(T0.getTime() + 3 * DAY);
    expect(stored).toEqual({ fromUserId: AYESHA, toUserId: YARA, applyAt });
    expect(told).toEqual([stored]);
    expect(await roles(id)).toEqual(START);
    expect(await waiting(id)).toEqual({
      from_user_id: AYESHA,
      to_user_id: YARA,
      asked_by: PIA,
      agreed_by: THEO,
      at: '2026-12-04 10:00:00+00',
    });
    // Who asked (the actor), who agreed, and the reason as the note: opaque ids, no name or email in a value.
    const entry = {
      action: 'owner.change_waiting',
      actor: PIA,
      note: REASON,
      before: { ownerUserId: AYESHA },
      after: { ownerUserId: YARA, agreedBy: THEO },
    };
    expect(await logs(id)).toEqual({ company: [{ ...entry, actor_type: 'operator' }], platform: [entry] });
    expect(await as(AYESHA, id, (ctx) => workspaces.getOwnerChange(ctx))).toEqual({ toUserId: YARA, applyAt });
    expect(await as(YARA, id, (ctx) => workspaces.getOwnerChange(ctx))).toBeNull();
  });

  it('an email that cannot be queued stores nothing: the owner is told or the change does not wait', async () => {
    const id = await company('Told or nothing');
    await expect(replace(id, {}, () => Promise.reject(new Error('mail down')))).rejects.toThrow('mail down');
    expect(await waiting(id)).toBeNull();
    expect(await logs(id)).toEqual({ company: [], platform: [] });
  });

  // SAFETY: mutation check: removed `now() < change.applyAt` from applyOwnerChange -> this test failed (Yara was the
  // owner a millisecond before the 3 days had passed)
  it('nothing is applied before 3 days have passed; then Yara is the owner and Ayesha an admin', async () => {
    const id = await company('Three days');
    await replace(id);
    for (const later of [0, DAY, 3 * DAY - 1]) {
      now = new Date(T0.getTime() + later);
      expect(await job(id)).toBe('none');
      expect(await roles(id)).toEqual(START);
    }
    now = new Date(T0.getTime() + 3 * DAY);
    expect(await job(id)).toBe('applied');
    expect(await roles(id)).toEqual(CHANGED);
    expect(await waiting(id)).toBeNull();
    const applied = {
      action: 'owner.changed',
      actor: PIA,
      note: null,
      before: { ownerUserId: AYESHA },
      after: { ownerUserId: YARA, previousOwnerRole: 'admin', agreedBy: THEO },
    };
    const { company: own, platform } = await logs(id);
    expect(own.at(-1)).toEqual({ ...applied, actor_type: 'operator' });
    expect(platform.at(-1)).toEqual(applied);
  });

  it('a redelivered job, and two at once, apply it once', async () => {
    const id = await company('Applied once');
    await replace(id);
    now = new Date(T0.getTime() + 4 * DAY);
    expect((await Promise.all([job(id), job(id), job(id)])).toSorted()).toEqual(['applied', 'none', 'none']);
    expect(await job(id)).toBe('none');
    expect(await roles(id)).toEqual(CHANGED);
    const { company: own, platform } = await logs(id);
    expect(own.map((e) => e.action)).toEqual(['owner.change_waiting', 'owner.changed']);
    expect(platform.map((e) => e.action)).toEqual(['owner.change_waiting', 'owner.changed']);
  });

  it("the worker's pass sweeps every workspace and counts only", async () => {
    const [due, early, none] = [await company('Sweep due'), await company('Sweep early'), await company('Sweep none')];
    await replace(due);
    now = new Date(T0.getTime() + DAY);
    await replace(early);
    now = new Date(T0.getTime() + 3 * DAY);
    const sweep = createOwnerChangeSweep({
      db: app,
      audit: createAudit(app, () => now),
      workspaceIds: async () => [due, early, none, user(404)],
      now: () => now,
      handOver: {},
    });
    expect(await sweep()).toEqual({ applied: 1, cancelled: 0, failed: 0 });
    expect(await roles(due)).toEqual(CHANGED);
    expect(await roles(early)).toEqual(START);
    expect(await sweep()).toEqual({ applied: 0, cancelled: 0, failed: 0 });
    // A workspace whose change cannot be written is counted with the kind of error, and stays for the next pass.
    now = new Date(T0.getTime() + 4 * DAY);
    const failing = createOwnerChangeSweep({
      db: app,
      audit: { ...createAudit(app, () => now), record: () => Promise.reject(new TypeError('ayesha@example.com')) },
      workspaceIds: async () => [early],
      now: () => now,
      handOver: {},
    });
    expect(await failing()).toEqual({ applied: 0, cancelled: 0, failed: 1, errorType: 'TypeError' });
    expect(await roles(early)).toEqual(START);
    expect(await sweep()).toEqual({ applied: 1, cancelled: 0, failed: 0 });
  });

  // Through the worker's own pass, which builds its workspaces itself.
  // SAFETY: mutation check: createOwnerChangeSweep did not pass `config.handOver` on -> this test failed (Omar's bell
  // still counted a request that is gone)
  it("the old owner's open hand-over request ends with the change", async () => {
    const id = await company('Request ends');
    await as(AYESHA, id, (ctx) => workspaces.askHandOver(ctx, OMAR));
    await replace(id);
    now = new Date(T0.getTime() + 3 * DAY);
    const sweep = createOwnerChangeSweep({
      db: app,
      audit: createAudit(app, () => now),
      workspaceIds: async () => [id],
      now: () => now,
      handOver: handOverBell(() => now),
    });
    expect(await sweep()).toEqual({ applied: 1, cancelled: 0, failed: 0 });
    expect([...(await admin.execute(sql`select 1 from workspaces.hand_over where workspace_id = ${id}`))]).toEqual([]);
    expect((await logs(id)).platform.at(-1)?.after).toMatchObject({ handOverEnded: true });
    // Omar's bell row for the request goes with it (AIV-P2-233).
    expect([
      ...(await admin.execute(
        sql`select user_id, closed_at is not null as closed from notifications.notification where workspace_id = ${id}`,
      )),
    ]).toEqual([{ user_id: OMAR, closed: true }]);
  });
});

describe('A second person (ADR-029 point 8)', () => {
  // SAFETY: mutation check: removed `if (askedBy === agreedBy) throw new ForbiddenError()` from replaceOwner -> this
  // test failed on its first line (the database's own check then refused the row with a constraint error, not a 403)
  it('one operator who both asked and agreed is refused, and nothing is stored', async () => {
    const id = await company('One operator');
    await expect(replace(id, { agreedBy: PIA })).rejects.toThrow(ForbiddenError);
    expect(await waiting(id)).toBeNull();
    expect(await logs(id)).toEqual({ company: [], platform: [] });
  });

  // SAFETY: mutation check: dropped owner_change_two_people_check from the table -> this test failed (the row was stored)
  it('the database refuses a row with one operator, whatever the code does', async () => {
    const id = await company('One operator row');
    await expect(
      withWorkspace(app, id, (tx) =>
        tx.execute(sql`insert into workspaces.owner_change (workspace_id, from_user_id, to_user_id, asked_by, agreed_by, apply_at)
          values (${id}, ${AYESHA}, ${YARA}, ${PIA}, ${PIA}, now())`),
      ),
    ).rejects.toThrow();
    expect(await waiting(id)).toBeNull();
  });
});

/** The change ended there and then, in both logs, and no later run brings it back. */
const expectEnded = async (id: string, ended: 'people_changed' | 'workspace_not_active', after: object) => {
  expect(await waiting(id)).toBeNull();
  const cancelled = {
    action: 'owner.change_cancelled',
    actor: PIA,
    note: null,
    before: null,
    after: { ownerChangeEnded: ended },
  };
  const { company: own, platform } = await logs(id);
  expect(own.at(-1)).toEqual({ ...cancelled, actor_type: 'operator' });
  expect(platform.at(-1)).toEqual(cancelled);
  for (const days of [3, 30]) {
    now = new Date(T0.getTime() + days * DAY);
    expect(await job(id)).toBe('none');
  }
  expect(await roles(id)).toEqual(after);
  expect((await logs(id)).platform.map((e) => e.action)).toEqual(['owner.change_waiting', 'owner.change_cancelled']);
};

describe('Scenario Outline: Refused or cancelled', () => {
  // SAFETY: mutation check: removed the `adminIds.includes(toUserId)` rule from ownerChangeRefusal -> this test failed
  // (a recruiter's change was stored)
  it('the chosen person is a recruiter, paused, removed or not of this workspace: refused, nothing stored', async () => {
    const id = await company('Not an admin');
    const other = await company('Another company');
    const outsider = user(50);
    await addMember(other, outsider, 'admin');
    await setMember(id, OMAR, { status: 'paused' });
    expect(await code(replace(id, { toUserId: RANA }))).toBe('not_admin');
    expect(await code(replace(id, { toUserId: OMAR }))).toBe('not_admin');
    await setMember(id, OMAR, { status: 'removed' });
    expect(await code(replace(id, { toUserId: OMAR }))).toBe('not_admin');
    expect(await code(replace(id, { toUserId: outsider }))).toBe('not_admin');
    expect(await code(replace(id, { toUserId: AYESHA }))).toBe('not_admin');
    expect(await waiting(id)).toBeNull();
    expect(await logs(id)).toEqual({ company: [], platform: [] });
  });

  it('no email, no reason, a suspended or unknown workspace, no owner, a second change, an open undo: refused', async () => {
    const id = await company('Refusals');
    // Scenario: No email, no change of owner.
    expect(await code(replace(id, { ownerCanBeTold: false }))).toBe('owner_not_told');
    expect(await code(replace(id, { reason: ' too short ' }))).toBe('reason_required');
    expect(await code(replace(user(404)))).toBe('not_found');
    await setStatus(id, 'suspended');
    expect(await code(replace(id))).toBe('status_conflict');
    await setStatus(id, 'active');
    expect(await waiting(id)).toBeNull();

    await replace(id);
    expect(await code(replace(id, { toUserId: OMAR }))).toBe('owner_change_waiting');
    expect(await waiting(id)).toMatchObject({ to_user_id: YARA });

    const ownerless = await company('No owner');
    await setMember(ownerless, AYESHA, { role: 'admin' });
    expect(await code(replace(ownerless))).toBe('no_owner');
    expect(await roles(ownerless)).toEqual({ ...START, [AYESHA]: 'admin' });

    // A hand-over accepted days ago can still be undone: the company can sort it out itself.
    const handed = await company('Undo open');
    await as(AYESHA, handed, (ctx) => workspaces.askHandOver(ctx, YARA));
    await as(YARA, handed, (ctx) => workspaces.acceptHandOver(ctx));
    expect(await code(replace(handed, { toUserId: OMAR }))).toBe('undo_open');
  });

  // SAFETY: mutation check: made ownerChangeHolds return true -> this test failed (Yara, a recruiter by then, became
  // the owner)
  it('the chosen person stops being an admin, is paused or removed before the 3 days: cancelled, nothing changes', async () => {
    for (const [name, set] of [
      ['Demoted', { role: 'recruiter' }],
      ['Paused', { status: 'paused' }],
      ['Removed', { status: 'removed' }],
    ] as const) {
      now = T0;
      const id = await company(`Chosen ${name}`);
      await replace(id);
      await setMember(id, YARA, set);
      const before = await roles(id);
      now = new Date(T0.getTime() + 3 * DAY);
      expect(await job(id)).toBe('cancelled');
      expect(await roles(id)).toEqual(before);
      expect(before[AYESHA]).toBe('owner');
      expect(await waiting(id)).toBeNull();
      const cancelled = {
        action: 'owner.change_cancelled',
        actor: PIA,
        note: null,
        before: null,
        after: { ownerChangeEnded: 'people_changed' },
      };
      const { company: own, platform } = await logs(id);
      expect(own.at(-1)).toEqual({ ...cancelled, actor_type: 'operator' });
      expect(platform.at(-1)).toEqual(cancelled);
      // Cancelled for good: making Yara an admin again brings nothing back.
      await setMember(id, YARA, { role: 'admin', status: 'active' });
      expect(await job(id)).toBe('none');
      expect((await roles(id))[AYESHA]).toBe('owner');
    }
  });

  // SAFETY: mutation check: removed `endOwnerChange(…, 'people_changed', userId)` from changeRole, from pauseMember
  // and from removeMember, one at a time -> this test failed for each
  // (the change still waited after the demotion, the pause or the removal)
  it('the chosen person stops being an admin and is one again before the 3 days: ended when it happened, nothing changes', async () => {
    const demoted = await company('Demoted then restored');
    await replace(demoted);
    const role = (to: 'recruiter' | 'admin') =>
      workspaces.changeRole({ workspaceId: demoted, actorUserId: AYESHA, targetUserId: YARA, role: to });
    await role('recruiter');
    expect(await waiting(demoted)).toBeNull();
    await role('admin');
    await expectEnded(demoted, 'people_changed', START);

    now = T0;
    const paused = await company('Paused then resumed');
    await replace(paused);
    await as(AYESHA, paused, (ctx) => workspaces.pauseMember(ctx, YARA));
    expect(await waiting(paused)).toBeNull();
    await as(AYESHA, paused, (ctx) => workspaces.resumeMember(ctx, YARA));
    await expectEnded(paused, 'people_changed', START);

    now = T0;
    const removed = await company('Removed');
    await replace(removed);
    await as(AYESHA, removed, (ctx) => workspaces.removeMember(ctx, YARA));
    const { [YARA]: _gone, ...rest } = START;
    await expectEnded(removed, 'people_changed', rest);

    // Another admin's demotion ends nothing: the change does not name them.
    now = T0;
    const other = await company('Another admin demoted');
    await replace(other);
    await workspaces.changeRole({ workspaceId: other, actorUserId: AYESHA, targetUserId: OMAR, role: 'recruiter' });
    expect(await waiting(other)).toMatchObject({ to_user_id: YARA });
  });

  // SAFETY: mutation check: removed `endOwnerChange` from acceptHandOver -> this test failed (the change still
  // waited after the hand-over)
  it('the owner hands over by themselves and undoes it within the 3 days: ended at the hand-over, nothing changes', async () => {
    const id = await company('Handed over then undone');
    await replace(id);
    await as(AYESHA, id, (ctx) => workspaces.askHandOver(ctx, OMAR));
    await as(OMAR, id, (ctx) => workspaces.acceptHandOver(ctx));
    expect(await waiting(id)).toBeNull();
    expect(await roles(id)).toEqual({ ...START, [AYESHA]: 'admin', [OMAR]: 'owner' });
    await as(AYESHA, id, (ctx) => workspaces.undoHandOver(ctx));
    await expectEnded(id, 'people_changed', START);
  });

  // SAFETY: mutation check: removed `endOwnerChange(store, workspaceId, 'workspace_not_active')` from changeStatus ->
  // this test failed (the change still waited in the suspended workspace, where the owner cannot stop it)
  it('a suspension ends the change: the owner could not stop it there, so reactivating brings nothing back, ever', async () => {
    const id = await company('Suspended meanwhile');
    await replace(id);
    now = new Date(T0.getTime() + 3_600_000);
    const status = (change: 'suspend' | 'reactivate') =>
      workspaces.changeStatus({ operatorId: THEO, workspaceId: id, change, reason: 'Unpaid invoices for 60 days' });
    await status('suspend');
    expect(await waiting(id)).toBeNull();
    // The owner is refused in a suspended workspace: that is why the change must not wait there.
    await expect(stop(id)).rejects.toThrow();
    now = new Date(T0.getTime() + 3 * DAY - 60_000);
    await status('reactivate');
    const { company: own } = await logs(id);
    expect(own.at(-1)).toMatchObject({
      action: 'owner.change_cancelled',
      actor: PIA,
      after: { ownerChangeEnded: 'workspace_not_active' },
    });
    for (const days of [3, 30, 365]) {
      now = new Date(T0.getTime() + days * DAY);
      expect(await job(id)).toBe('none');
    }
    expect(await roles(id)).toEqual(START);
    expect(await waiting(id)).toBeNull();
  });

  // SAFETY: mutation check: removed the `workspace?.status !== 'active'` branch from applyOwnerChange -> this test failed
  // (the suspended workspace's owner was changed)
  it('the workspace is suspended when the job runs: cancelled, and reactivating it brings nothing back', async () => {
    const id = await company('Suspended at the job');
    await replace(id);
    await setStatus(id, 'suspended');
    now = new Date(T0.getTime() + 3 * DAY);
    expect(await job(id)).toBe('cancelled');
    expect((await logs(id)).platform.at(-1)).toMatchObject({
      action: 'owner.change_cancelled',
      after: { ownerChangeEnded: 'workspace_not_active' },
    });
    await setStatus(id, 'active');
    expect(await job(id)).toBe('none');
    expect(await roles(id)).toEqual(START);
  });
});

describe('Scenario: The owner stops it', () => {
  // SAFETY: mutation check: replaced stopOwnerChange's refusal under the lock (`change?.fromUserId !== ctx.userId ||
  // activeRole(...) !== 'owner'`) with `!change` -> this test failed (Omar, the owner after a hand-over, stopped a
  // change that names Ayesha). Admins and recruiters are refused by `owner.hand_over` before it.
  it('someone other than the current owner calls "Stop": refused, and the change still waits', async () => {
    const id = await company('Stop by others');
    await replace(id);
    for (const other of [YARA, OMAR, RANA, user(77)])
      await expect(stop(id, other)).rejects.toThrow(/forbidden|not a member|ForbiddenError/i);
    expect(await waiting(id)).toMatchObject({ to_user_id: YARA });
    expect((await logs(id)).company.map((e) => e.action)).toEqual(['owner.change_waiting']);
    // Nor an owner the change does not name (set in the database: a hand-over would have ended the change).
    await setMember(id, AYESHA, { role: 'admin' });
    await setMember(id, OMAR, { role: 'owner' });
    await expect(stop(id, OMAR)).rejects.toThrow(ForbiddenError);
    await expect(stop(id, AYESHA)).rejects.toThrow(/forbidden|ForbiddenError/i);
    expect(await waiting(id)).toMatchObject({ to_user_id: YARA });
    // And an owner with nothing waiting has nothing to stop.
    const quiet = await company('Nothing waits');
    await expect(stop(quiet)).rejects.toThrow(ForbiddenError);
  });

  it('Ayesha stops it: nothing changes, ever, both operators are named to be told, and both logs record it', async () => {
    const id = await company('Stopped');
    await replace(id);
    now = new Date(T0.getTime() + DAY);
    const told: unknown[] = [];
    await stop(id, AYESHA, async ({ askedBy, agreedBy }) => void told.push({ askedBy, agreedBy }));
    expect(told).toEqual([{ askedBy: PIA, agreedBy: THEO }]);
    expect(await waiting(id)).toBeNull();
    const stopped = {
      action: 'owner.change_stopped',
      actor: AYESHA,
      note: null,
      before: null,
      after: { ownerChangeEnded: 'stopped' },
    };
    const { company: own, platform } = await logs(id);
    expect(own.at(-1)).toEqual({ ...stopped, actor_type: 'user' });
    expect(platform.at(-1)).toEqual(stopped);
    for (const days of [3, 30, 365]) {
      now = new Date(T0.getTime() + days * DAY);
      expect(await job(id)).toBe('none');
    }
    expect(await roles(id)).toEqual(START);
    // Stopped once: a second press has nothing to stop.
    await expect(stop(id)).rejects.toThrow(ForbiddenError);
  });

  it('a stop whose operators cannot be told rolls back whole, and can be pressed again', async () => {
    const id = await company('Stop rolls back');
    await replace(id);
    await expect(stop(id, AYESHA, () => Promise.reject(new Error('mail down')))).rejects.toThrow('mail down');
    expect(await waiting(id)).toMatchObject({ to_user_id: YARA });
    await stop(id);
    expect(await waiting(id)).toBeNull();
  });

  // SAFETY: mutation check: removed the second `readOwnerChange` (under the members lock) from applyOwnerChange, so the
  // job used the row it read before the lock -> this test failed (the job applied a change the owner had stopped)
  it('a stop wins a race with the job: the job waits for it and then applies nothing', async () => {
    const id = await company('Stop wins');
    await replace(id);
    now = new Date(T0.getTime() + 3 * DAY);
    const held = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    // The stop holds the members lock, uncommitted, while the job starts.
    const stopping = as(AYESHA, id, async (ctx) => {
      await workspaces.stopOwnerChange(ctx);
      stopped.resolve();
      await held.promise;
    });
    await stopped.promise;
    const running = job(id);
    await waitForLockWait();
    held.resolve();
    await stopping;
    expect(await running).toBe('none');
    expect(await roles(id)).toEqual(START);
    expect((await logs(id)).platform.map((e) => e.action)).toEqual(['owner.change_waiting', 'owner.change_stopped']);
  });

  it('the job wins when it commits first: the stop is then refused, and it was applied once', async () => {
    const id = await company('Job first');
    await replace(id);
    now = new Date(T0.getTime() + 3 * DAY);
    expect(await job(id)).toBe('applied');
    await expect(stop(id)).rejects.toThrow(ForbiddenError);
    expect(await roles(id)).toEqual(CHANGED);
  });
});

describe('Workspace isolation of workspaces.owner_change (AGENTS.md 3.4)', () => {
  // SAFETY: mutation check: replaced owner_change_tenant_isolation with USING (true) WITH CHECK (true) -> this test
  // failed (saw, changed and wrote the other workspace's row)
  it('with no repository filter, row-level security shows and changes only this workspace’s row', async () => {
    const here = await company('Isolated here');
    const there = await company('Isolated there');
    await replace(here);
    await replace(there);
    const seen = await withWorkspace(app, here, async (tx) => ({
      rows: [...(await tx.execute<{ workspace_id: string }>(sql`select workspace_id from workspaces.owner_change`))],
      changed: [
        ...(await tx.execute(
          sql`update workspaces.owner_change set apply_at = now() where workspace_id = ${there} returning 1`,
        )),
      ],
      deleted: [
        ...(await tx.execute(sql`delete from workspaces.owner_change where workspace_id = ${there} returning 1`)),
      ],
    }));
    expect(seen).toEqual({ rows: [{ workspace_id: here }], changed: [], deleted: [] });
    const third = await company('Isolated third');
    await expect(
      withWorkspace(app, here, (tx) =>
        tx.execute(sql`insert into workspaces.owner_change (workspace_id, from_user_id, to_user_id, asked_by, agreed_by, apply_at)
          values (${third}, ${AYESHA}, ${YARA}, ${PIA}, ${THEO}, now())`),
      ),
    ).rejects.toThrow();
    // With no workspace open the table shows nothing, and the table's owner is held to the policy too.
    expect([...(await app.execute(sql`select 1 from workspaces.owner_change`))]).toEqual([]);
    expect(
      (
        await admin.execute<{ forced: boolean }>(
          sql`select relforcerowsecurity as forced from pg_class where oid = 'workspaces.owner_change'::regclass`,
        )
      )[0]?.forced,
    ).toBe(true);
    expect(await waiting(there)).not.toBeNull();
  });
});
