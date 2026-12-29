import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import {
  ForbiddenError,
  SecondFactorRequiredError,
  WorkspaceError,
  type AssignableRole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import type { NotificationFeed } from '@credalent/notifications';
import { createNotificationFeed, handOverBell, pathOf } from '@credalent/notifications/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-206 and AIV-P2-207 (ADR-029 points 9, 10 and 12) against real PostgreSQL, connected as the non-owner aivera_app
// role: one owner per company, the hand-over and its 7 days to undo, and who uses a place. Synthetic cast only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [AYESHA, YARA, OMAR, RANA, HUDA, LINA] = [user(1), user(2), user(3), user(4), user(5), user(6)];
const DAY = 86_400_000;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let feed: NotificationFeed;
let now = new Date('2026-12-01T10:00:00Z');
/** Per workspace, the newest audit entry in the transaction when the bell was last told: the change's own is not there yet. */
const auditWhenTold = new Map<string, number>();

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 4 });
  const bell = handOverBell(() => now);
  const note = async (tx: Parameters<NonNullable<typeof bell.closed>>[0], workspaceId: string) => {
    const [entry] = await tx.execute<{ seq: string | null }>(
      sql`select max(seq) as seq from audit.entry where workspace_id = ${workspaceId}`,
    );
    auditWhenTold.set(workspaceId, Number(entry?.seq ?? 0));
  };
  workspaces = createWorkspaces(
    app,
    createAudit(app, () => now),
    () => now,
    undefined,
    undefined,
    {
      asked: async (tx, workspaceId, toUserId) => {
        await bell.asked?.(tx, workspaceId, toUserId);
        await note(tx, workspaceId);
      },
      closed: async (tx, workspaceId) => {
        await bell.closed?.(tx, workspaceId);
        await note(tx, workspaceId);
      },
    },
  );
  // A hand-over's row names no job, proof, guide or interview, so the bell asks none of these.
  feed = createNotificationFeed({
    workspaces,
    jobs: {} as never,
    evidence: {} as never,
    interviews: {} as never,
    now: () => now,
  });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>, secondFactor = true) =>
  workspaces.withWorkspace({ userId, secondFactor }, workspaceId, fn);
const addMember = (workspaceId: string, userId: string, role: AssignableRole) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );
/** A workspace as `createWorkspace` makes it, by Ayesha. */
const created = async (name: string) =>
  (
    await workspaces.createWorkspace({
      name,
      company: name,
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: AYESHA,
    })
  ).id;
/** A workspace as one made before the owner role, or while release 2 deployed: its creator is an admin, nobody the owner. */
const ownerless = async (name: string) => {
  const id = await created(name);
  await admin.execute(sql`update workspaces.member set role = 'admin' where workspace_id = ${id}`);
  return id;
};
/** "Gulf Talent Partners": Ayesha the owner, Yara and Omar admins, Rana a recruiter. */
const company = async (name: string) => {
  const id = await created(name);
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
const HANDED = { ...START, [AYESHA]: 'admin', [YARA]: 'owner' };
const entries = async (workspaceId: string) =>
  [
    ...(await admin.execute<{ action: string; actor: string; before: unknown; after: unknown }>(
      sql`select action, actor_id as actor, before, after from audit.entry
        where workspace_id = ${workspaceId} and action like 'owner.%' order by seq`,
    )),
  ].map((e) => ({ ...e }));
const request = async (workspaceId: string) =>
  (
    await admin.execute<{ from_user_id: string; to_user_id: string; status: string }>(
      sql`select from_user_id, to_user_id, status from workspaces.hand_over where workspace_id = ${workspaceId}`,
    )
  )[0] ?? null;
const ask = (workspaceId: string, to = YARA) => as(AYESHA, workspaceId, (ctx) => workspaces.askHandOver(ctx, to));
const accept = (workspaceId: string, userId = YARA) => as(userId, workspaceId, (ctx) => workspaces.acceptHandOver(ctx));
const undo = (workspaceId: string, userId = AYESHA) => as(userId, workspaceId, (ctx) => workspaces.undoHandOver(ctx));
const view = (workspaceId: string, userId: string) => as(userId, workspaceId, (ctx) => workspaces.getHandOver(ctx));

describe('Scenario: The owner keeps admin rights and second factor', () => {
  it('a new workspace has its creator as owner, who can do what an admin does', async () => {
    const id = await company('Owner rights');
    await as(AYESHA, id, async (ctx) => {
      expect(ctx.role).toBe('owner');
      for (const action of ['member.invite', 'workspace.settings', 'job_access.manage', 'job.create'] as const)
        await workspaces.authorize(ctx, action);
      await workspaces.inviteMember(ctx, {
        email: 'huda@example.com',
        role: 'hiring_owner',
        title: null,
        jobIds: [user(900)],
        clientIds: [],
      });
      await workspaces.updateSettings(ctx, { invitationDays: 10 });
    });
    await workspaces.changeRole({ workspaceId: id, actorUserId: AYESHA, targetUserId: RANA, role: 'admin' });
    expect((await roles(id))[RANA]).toBe('admin');
  });

  // SAFETY: mutation check: adminOnly back to `role === 'admin'` -> this test failed (the owner's settings change and
  // invitation ran without a second factor)
  it('an admin-only action from an owner session without a second factor is still refused, and nothing changes', async () => {
    const id = await company('Owner second factor');
    const without = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(AYESHA, id, fn, false);
    await expect(without((ctx) => workspaces.updateSettings(ctx, { invitationDays: 3 }))).rejects.toThrow(
      SecondFactorRequiredError,
    );
    await expect(
      without((ctx) =>
        workspaces.inviteMember(ctx, { email: 'x@example.com', role: 'admin', title: null, jobIds: [], clientIds: [] }),
      ),
    ).rejects.toThrow(SecondFactorRequiredError);
    await expect(without((ctx) => workspaces.askHandOver(ctx, YARA))).rejects.toThrow(SecondFactorRequiredError);
    await expect(without((ctx) => workspaces.authorize(ctx, 'workspace.plan'))).rejects.toThrow(
      SecondFactorRequiredError,
    );
    expect(await request(id)).toBeNull();
    // What recruiters share with admins never asked for one.
    await without((ctx) => workspaces.authorize(ctx, 'job.create'));
  });
});

describe('Scenario: Hand over', () => {
  it('nothing changes until Yara says yes; then she is the owner and Ayesha an admin, audited', async () => {
    const id = await company('Hand over');
    await ask(id);
    expect(await roles(id)).toEqual(START);
    expect(await request(id)).toEqual({ from_user_id: AYESHA, to_user_id: YARA, status: 'asked' });
    expect(await view(id, YARA)).toMatchObject({ canAccept: true, canUndo: false });
    expect(await view(id, OMAR)).toMatchObject({ canAccept: false, canUndo: false });

    await accept(id);
    expect(await roles(id)).toEqual(HANDED);
    expect(await entries(id)).toEqual([
      { action: 'owner.hand_over_asked', actor: AYESHA, before: null, after: null },
      {
        action: 'owner.handed_over',
        actor: YARA,
        before: { ownerUserId: AYESHA },
        after: { ownerUserId: YARA, previousOwnerRole: 'admin' },
      },
    ]);
    // The new owner holds the owner's rights from her next request; the old one no longer does.
    await as(YARA, id, (ctx) => workspaces.authorize(ctx, 'workspace.plan'));
    await expect(as(AYESHA, id, (ctx) => workspaces.authorize(ctx, 'workspace.plan'))).rejects.toThrow(ForbiddenError);
  });

  // SAFETY: mutation check: removed `now < undoEnds(...)` from canUndo -> the day-8 half failed (the undo was applied)
  it('within 7 days Ayesha can undo it, and on day 8 she cannot', async () => {
    const start = now;
    try {
      const early = await company('Undo on day 7');
      await ask(early);
      await accept(early);
      now = new Date(start.getTime() + 7 * DAY - 1000);
      expect(await view(early, AYESHA)).toMatchObject({ canUndo: true, undoEnds: new Date(start.getTime() + 7 * DAY) });
      await undo(early);
      expect(await roles(early)).toEqual(START);
      expect(await request(early)).toBeNull();
      expect((await entries(early)).at(-1)).toEqual({
        action: 'owner.hand_over_undone',
        actor: AYESHA,
        before: { ownerUserId: YARA },
        after: { ownerUserId: AYESHA, previousOwnerRole: 'admin' },
      });

      now = start;
      const late = await company('Undo on day 8');
      await ask(late);
      await accept(late);
      now = new Date(start.getTime() + 7 * DAY);
      expect(await view(late, AYESHA)).toMatchObject({ canUndo: false });
      await expect(undo(late)).rejects.toThrow(ForbiddenError);
      expect(await roles(late)).toEqual(HANDED);
    } finally {
      now = start;
    }
  });

  it('the owner takes the request back, or the asked admin says no: nothing else changes', async () => {
    const id = await company('Taken back');
    await ask(id);
    await as(AYESHA, id, (ctx) => workspaces.endHandOver(ctx));
    expect(await request(id)).toBeNull();
    await expect(accept(id)).rejects.toThrow(ForbiddenError);
    await ask(id);
    await as(YARA, id, (ctx) => workspaces.endHandOver(ctx));
    expect(await roles(id)).toEqual(START);
    expect((await entries(id)).map((e) => [e.action, e.after])).toEqual([
      ['owner.hand_over_asked', null],
      ['owner.hand_over_ended', { reason: 'cancelled' }],
      ['owner.hand_over_asked', null],
      ['owner.hand_over_ended', { reason: 'declined' }],
    ]);
  });
});

const forbidden = (attempt: Promise<unknown>) =>
  expect(attempt).rejects.toSatisfy(
    (error) => error instanceof ForbiddenError || (error instanceof WorkspaceError && error.code === 'forbidden'),
  );

describe('Scenario Outline: Refused on the server', () => {
  let id: string;
  beforeAll(async () => {
    id = await company('Refusals');
    await addMember(id, HUDA, 'hiring_owner');
  });
  const unchanged = async (requestBefore: unknown = null) => {
    expect(await roles(id)).toEqual({ ...START, [HUDA]: 'hiring_owner' });
    expect(await request(id)).toEqual(requestBefore);
  };
  // SAFETY: mutation check: removed the owner check from `managed` (domain/workspace.ts) -> the demote and
  // remove rows failed (the owner became a recruiter; the owner was removed)
  it.each<[string, () => Promise<unknown>]>([
    [
      'an admin demotes the owner to admin',
      () => workspaces.changeRole({ workspaceId: id, actorUserId: YARA, targetUserId: AYESHA, role: 'admin' }),
    ],
    [
      'an admin demotes the owner to recruiter',
      () => workspaces.changeRole({ workspaceId: id, actorUserId: YARA, targetUserId: AYESHA, role: 'recruiter' }),
    ],
    ['an admin removes the owner', () => as(YARA, id, (ctx) => workspaces.removeMember(ctx, AYESHA))],
    ['the owner removes themselves', () => as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, AYESHA))],
    [
      'an admin makes themselves the owner by a role change',
      () => workspaces.changeRole({ workspaceId: id, actorUserId: YARA, targetUserId: YARA, role: 'owner' }),
    ],
    ['an admin hands over', () => as(YARA, id, (ctx) => workspaces.askHandOver(ctx, OMAR))],
    ['an admin undoes a hand-over that is not theirs', () => undo(id, OMAR)],
    ['an admin opens the plan page', () => as(YARA, id, (ctx) => workspaces.authorize(ctx, 'workspace.plan'))],
    ['the owner hands over to a recruiter', () => ask(id, RANA)],
    ['the owner hands over to a hiring owner', () => ask(id, HUDA)],
    ['the owner hands over to themselves', () => ask(id, AYESHA)],
    ['the owner hands over to nobody (a person who is not a member)', () => ask(id, user(404))],
    [
      'the owner invites a person as owner',
      () =>
        as(AYESHA, id, (ctx) =>
          workspaces.inviteMember(ctx, {
            email: 'new.owner@example.com',
            role: 'owner',
            title: null,
            jobIds: [],
            clientIds: [],
          }),
        ),
    ],
    [
      'an admin invites a person as owner',
      () =>
        as(YARA, id, (ctx) =>
          workspaces.inviteMember(ctx, {
            email: 'new.owner@example.com',
            role: 'owner',
            title: null,
            jobIds: [],
            clientIds: [],
          }),
        ),
    ],
  ])('%s: 403 and nothing changes', async (_label, attempt) => {
    await forbidden(attempt());
    await unchanged();
    expect((await admin.execute(sql`select 1 from workspaces.invitation where workspace_id = ${id}`)).length).toBe(0);
  });

  // SAFETY: mutation check: removed the `handOver.toUserId === userId` test from canAccept -> the other-admin row failed
  // (Omar became the owner)
  it('only the admin who was asked accepts: a recruiter, a hiring owner and another admin get 403', async () => {
    await ask(id);
    const asked = { from_user_id: AYESHA, to_user_id: YARA, status: 'asked' };
    for (const other of [RANA, HUDA, OMAR]) {
      await forbidden(accept(id, other));
      await forbidden(as(other, id, (ctx) => workspaces.endHandOver(ctx)));
      await unchanged(asked);
    }
    // A recruiter cannot even read the request.
    await forbidden(view(id, RANA));
    await as(AYESHA, id, (ctx) => workspaces.endHandOver(ctx));
  });
});

const waits = async () =>
  (await admin.execute(sql`select 1 from pg_stat_activity where usename = 'aivera_app' and wait_event_type = 'Lock'`))
    .length;

describe('Scenario: Never two owners', () => {
  it('two accepts sent at the same time leave exactly one owner', async () => {
    const id = await company('Two accepts');
    await ask(id);
    const results = await Promise.allSettled([accept(id), accept(id)]);
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(await roles(id)).toEqual(HANDED);
    expect((await entries(id)).filter((e) => e.action === 'owner.handed_over')).toHaveLength(1);
  });

  // SAFETY: mutation check: removed .for('update') from lockMembers -> this test failed (the accept never waited)
  it('an accept waits for a role change in flight, and is refused when that change demoted the asked admin', async () => {
    const id = await company('Accept and demote');
    await ask(id);
    const other = createDb(urlFor('aivera_app'), { max: 1 });
    let accepted: Promise<void> | undefined;
    try {
      await withWorkspace(other, id, async (tx) => {
        // What a concurrent changeRole does: lock every member row, then demote Yara, not yet committed.
        await tx.execute(
          sql`select user_id from workspaces.member where workspace_id = ${id} order by user_id for update`,
        );
        await tx.execute(
          sql`update workspaces.member set role = 'recruiter' where workspace_id = ${id} and user_id = ${YARA}`,
        );
        accepted = accept(id);
        accepted.catch(() => {}); // awaited below; avoids an unhandled rejection while this transaction is open
        for (let i = 0; (await waits()) === 0; i++) {
          if (i > 200) throw new Error('acceptHandOver never waited on the lock');
          await sleep(25);
        }
      });
    } finally {
      await other.$client.end();
    }
    await expect(accepted).rejects.toThrow(ForbiddenError);
    expect(await roles(id)).toEqual({ ...START, [YARA]: 'recruiter' });
  });
});

describe('Scenario: The admin asked is gone', () => {
  // SAFETY: mutation check: removed the endRequestTo call from removeMember -> the removed half failed (the request stayed "asked")
  // SAFETY: mutation check: removed the endRequestTo call from changeRole -> the demoted half failed
  // SAFETY: mutation check: removed the endRequestTo call from pauseMember -> the paused half failed
  it.each<[string, (id: string) => Promise<unknown>]>([
    ['removed', (id) => as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, YARA))],
    ['paused', (id) => as(AYESHA, id, (ctx) => workspaces.pauseMember(ctx, YARA))],
    [
      'demoted',
      (id) => workspaces.changeRole({ workspaceId: id, actorUserId: OMAR, targetUserId: YARA, role: 'recruiter' }),
    ],
  ])('when the asked admin is %s the request ends, audited, and the owner chooses again', async (how, gone) => {
    const id = await company(`Asked admin ${how}`);
    await ask(id);
    await gone(id);
    expect(await request(id)).toMatchObject({ status: 'ended', to_user_id: YARA });
    expect((await view(id, AYESHA)).handOver).toMatchObject({ status: 'ended', toUserId: YARA });
    expect((await entries(id)).at(-1)).toMatchObject({
      action: 'owner.hand_over_ended',
      after: { reason: 'admin_gone' },
    });
    // The audit entry of the change itself is still the transaction's last (AGENTS.md 3.6).
    const [last] = await admin.execute<{ action: string }>(
      sql`select action from audit.entry where workspace_id = ${id} order by seq desc limit 1`,
    );
    expect(last?.action).toBe(how === 'demoted' ? 'member.role_changed' : `member.${how}`);
    // Made an admin again, Yara still cannot accept the request that ended.
    if (how === 'demoted') {
      await workspaces.changeRole({ workspaceId: id, actorUserId: AYESHA, targetUserId: YARA, role: 'admin' });
      await expect(accept(id)).rejects.toThrow(ForbiddenError);
    }
    await ask(id, OMAR);
    await accept(id, OMAR);
    expect((await roles(id))[OMAR]).toBe('owner');
  });

  it('a change to another member leaves the request open', async () => {
    const id = await company('Other member changed');
    await ask(id);
    await workspaces.changeRole({ workspaceId: id, actorUserId: AYESHA, targetUserId: RANA, role: 'interviewer' });
    await as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, OMAR));
    expect(await request(id)).toMatchObject({ status: 'asked' });
  });
});

// ADR-029 point 10: a workspace can still be without an owner (one made by the release-1 image while release 2
// deployed). It must behave exactly as before the owner role.
describe('A workspace with no owner behaves as before', () => {
  it('its admin does what an admin does, and nothing asks for an owner', async () => {
    const id = await ownerless('No owner');
    expect(await roles(id)).toEqual({ [AYESHA]: 'admin' });
    await as(AYESHA, id, async (ctx) => {
      for (const action of ['member.invite', 'workspace.settings', 'job.create'] as const)
        await workspaces.authorize(ctx, action);
    });
    expect(await view(id, AYESHA)).toEqual({
      handOver: null,
      canAccept: false,
      canUndo: false,
      undoEnds: null,
      undoOpen: false,
    });
    // Nobody is the owner, so nobody hands over or opens the plan.
    await addMember(id, YARA, 'admin');
    await expect(as(AYESHA, id, (ctx) => workspaces.askHandOver(ctx, YARA))).rejects.toThrow(ForbiddenError);
    await expect(as(AYESHA, id, (ctx) => workspaces.authorize(ctx, 'workspace.plan'))).rejects.toThrow(ForbiddenError);
  });

  // SAFETY: mutation check: removed the last-admin check from assertCanChangeRole -> this test failed (the last admin
  // became a recruiter, then was removed)
  it('its last admin cannot stop being one or be removed; with a second admin, that one may change them', async () => {
    const id = await ownerless('No owner, one admin');
    await addMember(id, RANA, 'recruiter');
    await expect(
      workspaces.changeRole({ workspaceId: id, actorUserId: AYESHA, targetUserId: AYESHA, role: 'recruiter' }),
    ).rejects.toThrow(new WorkspaceError('last_admin'));
    await expect(as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, AYESHA))).rejects.toThrow(
      new WorkspaceError('last_admin'),
    );
    expect(await roles(id)).toEqual({ [AYESHA]: 'admin', [RANA]: 'recruiter' });
    await addMember(id, YARA, 'admin');
    await workspaces.changeRole({ workspaceId: id, actorUserId: YARA, targetUserId: AYESHA, role: 'recruiter' });
    await expect(as(YARA, id, (ctx) => workspaces.removeMember(ctx, YARA))).rejects.toThrow(
      new WorkspaceError('last_admin'),
    );
    expect(await roles(id)).toEqual({ [AYESHA]: 'recruiter', [RANA]: 'recruiter', [YARA]: 'admin' });
  });
});

const inviteAdmin = (id: string, email: string) =>
  as(AYESHA, id, (ctx) =>
    workspaces.inviteMember(ctx, { email, role: 'admin', title: null, jobIds: [], clientIds: [] }),
  );
/** As a workspace the data step found with no active admin: nobody is the owner or an admin. */
const noAdmins = (id: string) =>
  admin.execute(sql`update workspaces.member set role = 'recruiter' where workspace_id = ${id}`);

describe('A workspace with no owner and no active admin gives it to the first admin who joins', () => {
  it('the first invited admin to accept becomes the owner; the next one an admin', async () => {
    const id = await company('No owner yet');
    const [first, second] = [await inviteAdmin(id, 'lina@example.com'), await inviteAdmin(id, 'huda@example.com')];
    await noAdmins(id);
    await workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, first.token);
    await workspaces.acceptInvitation({ userId: HUDA, email: 'huda@example.com' }, second.token);
    expect(await roles(id)).toMatchObject({ [LINA]: 'owner', [HUDA]: 'admin' });
    const [accepted] = await admin.execute<{ after: unknown }>(
      sql`select after from audit.entry where workspace_id = ${id} and action = 'invitation.accepted' order by seq limit 1`,
    );
    expect(accepted?.after).toMatchObject({ userId: LINA, role: 'owner' });
  });

  // SAFETY: mutation check: removed `store.lockWorkspace` from acceptInvitation -> this test failed (both found no
  // owner, and the second accept was refused by member_one_owner instead of joining as an admin)
  it('two invited admins accepting at the same time: one owner, one admin, both joined', async () => {
    const id = await company('Two first admins');
    const [first, second] = [await inviteAdmin(id, 'lina@example.com'), await inviteAdmin(id, 'huda@example.com')];
    await noAdmins(id);
    const results = await Promise.allSettled([
      workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, first.token),
      workspaces.acceptInvitation({ userId: HUDA, email: 'huda@example.com' }, second.token),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    const joined = await roles(id);
    expect([joined[LINA], joined[HUDA]].toSorted()).toEqual(['admin', 'owner']);
  });

  // SAFETY: mutation check: gave the role whenever there is no owner (dropped the "no admin" half) -> this test failed
  // (the joiner became the owner over the admin who made the workspace)
  it('a workspace that has an admin and no owner keeps them: a joining admin is an admin', async () => {
    const id = await ownerless('No owner, an admin');
    const { token } = await inviteAdmin(id, 'lina@example.com');
    await workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, token);
    expect(await roles(id)).toEqual({ [AYESHA]: 'admin', [LINA]: 'admin' });
  });

  // Pause is real (AIV-P2-212): "no active admin" is the data step's rule and this one's (ADR-029 point 10), so a
  // workspace whose only admin is paused is not left without anyone who can act; the paused admin comes back as an admin.
  // SAFETY: mutation check: counted a paused admin too (`onTeam(m)` for `m.status === 'active'`) -> this test failed
  // (the joiner stayed an admin and the workspace had no owner and nobody active above them)
  it('a workspace whose only admin is paused has no active admin: a joining admin becomes the owner', async () => {
    const id = await ownerless('No owner, a paused admin');
    const { token } = await inviteAdmin(id, 'lina@example.com');
    await admin.execute(sql`update workspaces.member set status = 'paused' where workspace_id = ${id}`);
    await workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, token);
    expect(
      [
        ...(await admin.execute<{ user_id: string; role: string; status: string }>(
          sql`select user_id, role, status from workspaces.member where workspace_id = ${id} order by role, status`,
        )),
      ].map((m) => [m.user_id, m.role, m.status]),
    ).toEqual([
      [AYESHA, 'admin', 'paused'],
      [LINA, 'owner', 'active'],
    ]);
  });

  it('an invited recruiter does not become the owner', async () => {
    const id = await company('No owner, recruiter joins');
    const { token } = await as(AYESHA, id, (ctx) =>
      workspaces.inviteMember(ctx, {
        email: 'lina@example.com',
        role: 'recruiter',
        title: null,
        jobIds: [],
        clientIds: [],
      }),
    );
    await noAdmins(id);
    await workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, token);
    expect((await roles(id))[LINA]).toBe('recruiter');
  });
});

// S2 of the review: the caller's role is read before the members lock, so it is asked again under it.
describe('A request from someone who stopped being the owner while it waited', () => {
  // SAFETY: mutation check: removed the `roleOf(ctx.userId) !== 'owner'` test from askHandOver -> this test failed (the
  // accepted hand-over was overwritten by a request from an admin, and its undo was gone)
  it('is refused: the accepted hand-over and its undo stay', async () => {
    const id = await company('Ask and accept');
    await ask(id);
    const other = createDb(urlFor('aivera_app'), { max: 1 });
    let asked: Promise<void> | undefined;
    try {
      await withWorkspace(other, id, async (tx) => {
        // What Yara's accept does, not yet committed: lock every member row, swap the two roles, mark it accepted.
        await tx.execute(
          sql`select user_id from workspaces.member where workspace_id = ${id} order by user_id for update`,
        );
        await tx.execute(
          sql`update workspaces.member set role = 'admin' where workspace_id = ${id} and user_id = ${AYESHA}`,
        );
        await tx.execute(
          sql`update workspaces.member set role = 'owner' where workspace_id = ${id} and user_id = ${YARA}`,
        );
        await tx.execute(sql`update workspaces.hand_over set status = 'accepted', accepted_at = ${now.toISOString()}
          where workspace_id = ${id}`);
        // Ayesha, still the owner when her request was authorised, asks Omar.
        asked = ask(id, OMAR);
        asked.catch(() => {}); // awaited below; avoids an unhandled rejection while this transaction is open
        for (let i = 0; (await waits()) === 0; i++) {
          if (i > 200) throw new Error('askHandOver never waited on the lock');
          await sleep(25);
        }
      });
    } finally {
      await other.$client.end();
    }
    await expect(asked).rejects.toThrow(ForbiddenError);
    expect(await request(id)).toEqual({ from_user_id: AYESHA, to_user_id: YARA, status: 'accepted' });
    expect(await view(id, AYESHA)).toMatchObject({ canUndo: true });
    expect((await entries(id)).map((e) => e.action)).toEqual(['owner.hand_over_asked']);
  });
});

/** A hand-over just accepted: Yara the owner, Ayesha an admin who can undo. */
const handed = async (name: string) => {
  const id = await company(name);
  await ask(id);
  await accept(id);
  return id;
};

// S3 of the review: "You can undo this for 7 days" must stay true whatever the new owner or another admin does.
describe('The old owner keeps the undo for 7 days', () => {
  const undoOpenError = new WorkspaceError('undo_open');

  // SAFETY: mutation check: removed the undoOpen refusal from askHandOver -> this test failed (the new owner's request
  // replaced the accepted hand-over and the undo was gone)
  it('the new owner cannot ask anyone else while it is open, and is told until when', async () => {
    const id = await handed('Undo kept from a new request');
    await expect(as(YARA, id, (ctx) => workspaces.askHandOver(ctx, OMAR))).rejects.toThrow(undoOpenError);
    expect(await view(id, YARA)).toMatchObject({ undoOpen: true, undoEnds: new Date(now.getTime() + 7 * DAY) });
    expect(await request(id)).toMatchObject({ status: 'accepted', to_user_id: YARA });
    await undo(id);
    expect(await roles(id)).toEqual(START);
  });

  // SAFETY: mutation check: removed assertUndoKept from changeRole -> the demote half failed; from removeMember -> the
  // remove half failed (the old owner lost the role, and with it the undo)
  // SAFETY: mutation check: removed assertUndoKept from pauseMember -> this test failed (the old owner was paused)
  it('nobody demotes, pauses or removes the old owner while it is open, not even themselves', async () => {
    const id = await handed('Undo kept from a demotion');
    for (const actor of [YARA, OMAR]) {
      await expect(
        workspaces.changeRole({ workspaceId: id, actorUserId: actor, targetUserId: AYESHA, role: 'recruiter' }),
      ).rejects.toThrow(undoOpenError);
      await expect(as(actor, id, (ctx) => workspaces.removeMember(ctx, AYESHA))).rejects.toThrow(undoOpenError);
      await expect(as(actor, id, (ctx) => workspaces.pauseMember(ctx, AYESHA))).rejects.toThrow(undoOpenError);
    }
    // Nobody changes themselves at all (AIV-P2-212); she gives the undo up instead.
    await expect(
      workspaces.changeRole({ workspaceId: id, actorUserId: AYESHA, targetUserId: AYESHA, role: 'recruiter' }),
    ).rejects.toThrow(new WorkspaceError('forbidden'));
    await expect(as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, AYESHA))).rejects.toThrow(
      new WorkspaceError('forbidden'),
    );
    expect(await roles(id)).toEqual(HANDED);
    // Another admin is changed as on any day.
    await workspaces.changeRole({ workspaceId: id, actorUserId: YARA, targetUserId: OMAR, role: 'recruiter' });
    await undo(id);
    expect(await roles(id)).toEqual({ ...START, [OMAR]: 'recruiter' });
  });

  it('once the old owner gives it up, audited, the new owner asks again and the old owner can be changed', async () => {
    const id = await handed('Undo given up');
    // Only the old owner gives it up.
    for (const other of [YARA, OMAR])
      await expect(as(other, id, (ctx) => workspaces.endHandOver(ctx))).rejects.toThrow(ForbiddenError);
    await as(AYESHA, id, (ctx) => workspaces.endHandOver(ctx));
    expect(await request(id)).toBeNull();
    expect((await entries(id)).at(-1)).toMatchObject({
      action: 'owner.hand_over_ended',
      actor: AYESHA,
      after: { reason: 'undo_given_up' },
    });
    await expect(undo(id)).rejects.toThrow(ForbiddenError);
    await as(YARA, id, (ctx) => workspaces.askHandOver(ctx, OMAR));
    await workspaces.changeRole({ workspaceId: id, actorUserId: YARA, targetUserId: AYESHA, role: 'recruiter' });
    expect(await roles(id)).toEqual({ ...HANDED, [AYESHA]: 'recruiter' });
  });

  it('after the 7 days the new owner asks again and the old owner can be removed', async () => {
    const start = now;
    try {
      const id = await handed('Undo ran out');
      now = new Date(start.getTime() + 7 * DAY);
      expect(await view(id, YARA)).toMatchObject({ undoOpen: false });
      // SAFETY: mutation check: let the old owner give up an undo whatever the day (`mine && 'undo_given_up'`) -> this
      // failed (an `undo_given_up` entry was audited for an undo that had already run out)
      await expect(as(AYESHA, id, (ctx) => workspaces.endHandOver(ctx))).rejects.toThrow(ForbiddenError);
      expect((await entries(id)).map((e) => e.action)).toEqual(['owner.hand_over_asked', 'owner.handed_over']);
      await as(YARA, id, (ctx) => workspaces.askHandOver(ctx, OMAR));
      await as(YARA, id, (ctx) => workspaces.removeMember(ctx, AYESHA));
      expect(await roles(id)).toEqual({ [YARA]: 'owner', [OMAR]: 'admin', [RANA]: 'recruiter' });
    } finally {
      now = start;
    }
  });
});

const used = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) => workspaces.seatsUsed({ tx, workspaceId }));

// AIV-P2-207 (ADR-029 point 12).
describe('Scenario: What counts, and only the workspace’s own people count', () => {
  // SAFETY: mutation check: removed `&& recruits(m.role)` from seatsUsed -> this test failed (9 places, not 5)
  it('the owner, 1 admin, 2 recruiters, 2 hiring owners, 2 interviewers, an invited recruiter and an invited interviewer use 5 places', async () => {
    const id = await created('Places');
    const team: AssignableRole[] = [
      'admin',
      'recruiter',
      'recruiter',
      'hiring_owner',
      'hiring_owner',
      'interviewer',
      'interviewer',
    ];
    for (const [n, role] of team.entries()) await addMember(id, user(100 + n), role);
    const job = user(900);
    await as(AYESHA, id, async (ctx) => {
      const base = { title: null, clientIds: [] };
      await workspaces.inviteMember(ctx, { ...base, email: 'r@example.com', role: 'recruiter', jobIds: [] });
      await workspaces.inviteMember(ctx, { ...base, email: 'i@example.com', role: 'interviewer', jobIds: [job] });
    });
    expect(await used(id)).toBe(5);

    // Another workspace's members and invitations never change the count, and its own count is its own.
    const other = await company('Places elsewhere');
    await as(AYESHA, other, (ctx) =>
      workspaces.inviteMember(ctx, { email: 'x@example.com', role: 'admin', title: null, jobIds: [], clientIds: [] }),
    );
    expect(await used(id)).toBe(5);
    expect(await used(other)).toBe(5);

    // A removed recruiter frees the place, and a revoked or expired invitation holds none.
    await as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, user(101)));
    expect(await used(id)).toBe(4);
    await admin.execute(sql`update workspaces.invitation set expires_at = ${now.toISOString()}::timestamptz - interval '1 day'
      where workspace_id = ${id}`);
    expect(await used(id)).toBe(3);
  });

  it('a hand-over moves no place: the two swap roles that both use one', async () => {
    const id = await company('Places and hand-over');
    expect(await used(id)).toBe(4);
    await ask(id);
    await accept(id);
    expect(await used(id)).toBe(4);
  });
});

const waitingFor = (workspaceId: string, userId = YARA) => as(userId, workspaceId, (ctx) => feed.count(ctx));
/** The workspace's newest audit entry, which must be newer than what its bell saw: the entry is written last (AGENTS.md 3.6). */
const lastAudit = async (workspaceId: string) => {
  const [entry] = await admin.execute<{ action: string; seq: string }>(
    sql`select action, seq from audit.entry where workspace_id = ${workspaceId} order by seq desc limit 1`,
  );
  expect(Number(entry?.seq)).toBeGreaterThan(auditWhenTold.get(workspaceId) ?? Infinity);
  return entry?.action;
};

// AIV-P2-233: the asked admin hears of the request in the bell, and of nothing once there is nothing left to answer.
describe('Feature: Tell the asked Admin that the Owner wants to hand over the workspace', () => {
  type Told = { user_id: string; kind: string; group_key: string; ref_id: string; job_id: null; candidate_id: null };
  /** Every stored notification of the workspace, oldest first, as the database holds it. */
  const told = async (workspaceId: string) =>
    [
      ...(await admin.execute<Told & { seen: boolean; closed: boolean }>(
        sql`select user_id, kind, group_key, ref_id, job_id, candidate_id, seen_at is not null as seen,
          closed_at is not null as closed
          from notifications.notification where workspace_id = ${workspaceId} order by id`,
      )),
    ].map((row) => ({ ...row }));
  it('Scenario: The asked Admin is told, by ids only, and opening it changes no role', async () => {
    const id = await company('Bell told');
    expect(await waitingFor(id)).toBe(0);
    await ask(id);
    expect(await waitingFor(id)).toBe(1);
    // Scenario: No personal data. The row holds the member, the workspace and nothing else.
    expect(await told(id)).toEqual([
      {
        user_id: YARA,
        kind: 'needs_you',
        group_key: `owner_hand_over:${id}`,
        ref_id: id,
        job_id: null,
        candidate_id: null,
        seen: false,
        closed: false,
      },
    ]);
    // The notification is stored before the audit entry, which stays the transaction's last (AGENTS.md 3.6).
    expect(await lastAudit(id)).toBe('owner.hand_over_asked');
    const [row] = (await as(YARA, id, (ctx) => feed.list(ctx))).rows;
    expect(row).toMatchObject({ subject: 'owner_hand_over', seenAt: null });
    expect(row && pathOf(row)).toBe('/app/settings/members/roles');
    await as(YARA, id, (ctx) => feed.markSeen(ctx, row?.id ?? ''));
    expect(await roles(id)).toEqual(START);
    expect(await request(id)).toMatchObject({ status: 'asked', to_user_id: YARA });
    expect((await view(id, YARA)).canAccept).toBe(true);
  });

  // SAFETY: mutation check: `asked` told every active admin, not `toUserId` alone -> this test failed (Omar had a row)
  it('Scenario: Nobody else is told, here or in another workspace', async () => {
    const [id, other] = [await company('Bell nobody else'), await company('Bell another workspace')];
    await addMember(id, HUDA, 'hiring_owner');
    await addMember(id, LINA, 'interviewer');
    await ask(id);
    expect((await told(id)).map((row) => row.user_id)).toEqual([YARA]);
    for (const userId of [AYESHA, OMAR, RANA, HUDA, LINA]) expect(await waitingFor(id, userId), userId).toBe(0);
    // The same people are members of the other workspace: nothing is stored there and Yara's bell there is empty.
    expect(await told(other)).toEqual([]);
    expect(await waitingFor(other)).toBe(0);
  });

  // SAFETY: mutation check: removed `hooks.closed` from the store's `writeHandOver` -> the accepted, asked-instead,
  // demoted, paused and removed rows failed (the row stayed open and Yara's bell still counted it)
  // SAFETY: mutation check: removed `hooks.closed` from the store's `deleteHandOver` -> the declined and taken-back rows
  // failed, and company-owner-change's "the old owner's open hand-over request ends with the change"
  // SAFETY: mutation check: told the bell after `endHandOver`'s audit entry -> the declined and taken-back rows failed
  // SAFETY: mutation check: told the admin on every write, not only an `asked` one -> the accepted, demoted, paused and
  // removed rows failed (a new row opened as the old one closed)
  it.each<[string, string, (id: string) => Promise<unknown>]>([
    ['Yara chooses "Become the owner"', 'owner.handed_over', (id) => accept(id)],
    [
      'Yara chooses "No, stay an admin"',
      'owner.hand_over_ended',
      (id) => as(YARA, id, (ctx) => workspaces.endHandOver(ctx)),
    ],
    [
      'the owner chooses "Take the request back"',
      'owner.hand_over_ended',
      (id) => as(AYESHA, id, (ctx) => workspaces.endHandOver(ctx)),
    ],
    ['the owner asks Omar instead', 'owner.hand_over_asked', (id) => ask(id, OMAR)],
    [
      'another admin makes Yara a recruiter',
      'member.role_changed',
      (id) => workspaces.changeRole({ workspaceId: id, actorUserId: OMAR, targetUserId: YARA, role: 'recruiter' }),
    ],
    [
      'another admin pauses Yara, who is resumed later',
      'member.resumed',
      async (id) => {
        await as(OMAR, id, (ctx) => workspaces.pauseMember(ctx, YARA));
        expect(await lastAudit(id)).toBe('member.paused');
        expect((await told(id))[0]?.closed).toBe(true);
        await as(OMAR, id, (ctx) => workspaces.resumeMember(ctx, YARA));
      },
    ],
    ['another admin removes Yara', 'member.removed', (id) => as(OMAR, id, (ctx) => workspaces.removeMember(ctx, YARA))],
  ])('Scenario Outline: the notification goes when %s', async (what, audited, happens) => {
    const id = await company(`Bell goes: ${what}`);
    await ask(id);
    expect(await waitingFor(id)).toBe(1);
    await happens(id);
    expect((await told(id))[0]).toMatchObject({ user_id: YARA, closed: true });
    // A removed member has no bell to count; everyone else's no longer counts it.
    if (audited !== 'member.removed') expect(await waitingFor(id)).toBe(0);
    // The close ran before the change's own audit entry.
    expect(await lastAudit(id)).toBe(audited);
    // Asking someone else tells them, and only them.
    const open = (await told(id)).filter((row) => !row.closed).map((row) => row.user_id);
    expect(open).toEqual(what.includes('Omar') ? [OMAR] : []);
  });

  it('Scenario: Asked again, she has exactly one open notification, unread', async () => {
    const id = await company('Bell asked again');
    await ask(id);
    const [first] = (await as(YARA, id, (ctx) => feed.list(ctx))).rows;
    await as(YARA, id, (ctx) => feed.markSeen(ctx, first?.id ?? ''));
    await as(YARA, id, (ctx) => workspaces.endHandOver(ctx));
    await ask(id);
    // Pressed twice: the second ask replaces the first and its row.
    await ask(id);
    const open = (await told(id)).filter((row) => !row.closed);
    expect(open).toMatchObject([{ user_id: YARA, seen: false }]);
    expect(await waitingFor(id)).toBe(1);
  });

  it('Scenario: A refused or failed request tells nobody', async () => {
    const id = await company('Bell refused');
    for (const caller of [RANA, OMAR])
      await expect(as(caller, id, (ctx) => workspaces.askHandOver(ctx, YARA))).rejects.toThrow(ForbiddenError);
    // The owner asks a recruiter: refused under the lock, before anything is stored.
    await expect(ask(id, RANA)).rejects.toThrow(ForbiddenError);
    // The change is rolled back after the request and its notification were written.
    await expect(
      as(AYESHA, id, async (ctx) => {
        await workspaces.askHandOver(ctx, YARA);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    expect(await told(id)).toEqual([]);
    expect(await request(id)).toBeNull();
  });

  it('Scenario: Her choices hold: "approvals" off in the app shows nothing new, and the card still asks her', async () => {
    const id = await company('Bell choices');
    await as(YARA, id, async (ctx) => feed.saveChoices(ctx, { ...(await feed.choices(ctx)), appOff: ['approvals'] }));
    await ask(id);
    expect(await waitingFor(id)).toBe(0);
    expect((await as(YARA, id, (ctx) => feed.list(ctx))).rows).toEqual([]);
    expect((await view(id, YARA)).canAccept).toBe(true);
  });
});
