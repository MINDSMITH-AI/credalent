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
let now = new Date('2026-12-01T10:00:00Z');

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
  );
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
/** "Gulf Talent Partners": Ayesha the owner, Yara and Omar admins, Rana a recruiter. */
const company = async (name: string) => {
  const { id } = await workspaces.createWorkspace({
    name,
    company: name,
    hiringFocus: 'several',
    synthetic: true,
    creatorUserId: AYESHA,
  });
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
  // SAFETY: mutation check: removed `target.role === 'owner' ||` from assertCanChangeRole -> the demote and remove rows
  // failed (the owner became a recruiter; the owner was removed)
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
  it.each<[string, (id: string) => Promise<unknown>]>([
    ['removed', (id) => as(AYESHA, id, (ctx) => workspaces.removeMember(ctx, YARA))],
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
    expect(last?.action).toBe(how === 'removed' ? 'member.removed' : 'member.role_changed');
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

describe('A workspace with no owner gives it to the first admin who joins', () => {
  it('the first invited admin to accept becomes the owner; the next one an admin', async () => {
    const id = await company('No owner yet');
    const invite = (email: string) =>
      as(AYESHA, id, (ctx) =>
        workspaces.inviteMember(ctx, { email, role: 'admin', title: null, jobIds: [], clientIds: [] }),
      );
    const [first, second] = [await invite('lina@example.com'), await invite('huda@example.com')];
    // As a workspace the migration found with no active admin: nobody is the owner or an admin.
    await admin.execute(sql`update workspaces.member set role = 'recruiter' where workspace_id = ${id}`);
    await workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, first.token);
    await workspaces.acceptInvitation({ userId: HUDA, email: 'huda@example.com' }, second.token);
    expect(await roles(id)).toMatchObject({ [LINA]: 'owner', [HUDA]: 'admin' });
    const [accepted] = await admin.execute<{ after: unknown }>(
      sql`select after from audit.entry where workspace_id = ${id} and action = 'invitation.accepted' order by seq limit 1`,
    );
    expect(accepted?.after).toMatchObject({ userId: LINA, role: 'owner' });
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
    await admin.execute(sql`update workspaces.member set role = 'recruiter' where workspace_id = ${id}`);
    await workspaces.acceptInvitation({ userId: LINA, email: 'lina@example.com' }, token);
    expect((await roles(id))[LINA]).toBe('recruiter');
  });
});

const used = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) => workspaces.seatsUsed({ tx, workspaceId }));

// AIV-P2-207 (ADR-029 point 12).
describe('Scenario: What counts, and only the workspace’s own people count', () => {
  // SAFETY: mutation check: removed `&& recruits(m.role)` from seatsUsed -> this test failed (9 places, not 5)
  it('the owner, 1 admin, 2 recruiters, 2 hiring owners, 2 interviewers, an invited recruiter and an invited interviewer use 5 places', async () => {
    const { id } = await workspaces.createWorkspace({
      name: 'Places',
      company: 'Places',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: AYESHA,
    });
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
