import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { closeNotifications, storeNotification } from '@credalent/notifications/composition';
import {
  ForbiddenError,
  SecondFactorRequiredError,
  SupportAccessError,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import {
  createSupportAccess,
  createSupportAccessSweep,
  createWorkspaces,
  supportAccessWaitsAsSystem,
  type SupportAccessContract,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P5-060, ADR-030: time-limited support access, against real PostgreSQL as the non-owner aivera_app role under the
// tenant policies. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const OMAR = '0190d4a2-0000-7000-8000-00000000c0a1'; // Omar Agency, admin of Gulf Talent Partners
const LAYLA = '0190d4a2-0000-7000-8000-00000000c0a2'; // Layla Haddad, recruiter
const HUDA = '0190d4a2-0000-7000-8000-00000000c0a4'; // Huda Client, hiring owner
const TARIQ = '0190d4a2-0000-7000-8000-00000000c0b1'; // Tariq Agency, admin of Harbour Talent
const PIA = '0190d4a2-0000-7000-8000-00000000c0f1'; // operator
const THEO = '0190d4a2-0000-7000-8000-00000000c0f2'; // operator, also an admin of Gulf Talent Partners

/** 21 Nov 2026, 09:12 Gulf time, as the ticket's background. */
const ASKED = new Date('2026-11-21T09:12:00+04:00');
const HOUR = 60 * 60_000;
const after = (hours: number, ms = 0) => new Date(ASKED.getTime() + hours * HOUR + ms);
let now = ASKED;
const clock = () => now;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let access: SupportAccessContract;
let gulf: string;
let harbour: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const rows = async (query: ReturnType<typeof sql>) => [...(await admin.execute<Record<string, unknown>>(query))];
const entries = (workspaceId = gulf) =>
  rows(sql`select action, actor_type, actor_id, note from audit.entry
    where workspace_id = ${workspaceId} and action like 'support_access.%' order by seq`);
const platform = () =>
  rows(sql`select action, actor_id, note from audit.platform_entry
    where action like 'support_access.%' order by id`);
const openRows = () =>
  rows(sql`select user_id, kind, closed_at from notifications.notification where subject = 'support_access'`);

const as = <T>(
  userId: string,
  fn: (ctx: WorkspaceContext) => Promise<T>,
  { workspaceId = gulf, secondFactor = true } = {},
) => workspaces.withWorkspace({ userId, secondFactor }, workspaceId, fn);

const ask = (operatorId = PIA, reason = 'Ticket 4418: email not delivered', workspaceId = gulf) =>
  access.console.askAccess({ operatorId, workspaceId, reason });
const approve = (id: string, userId = OMAR, options = {}) =>
  as(userId, (ctx) => access.member.approve(ctx, id), options);
const grantedUntil = (userId = LAYLA) => as(userId, (ctx) => access.member.grantedUntil(ctx));
const code = (name: SupportAccessError['code']) => new SupportAccessError(name);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 5 });
  audit = createAudit(app, clock);
  workspaces = createWorkspaces(app, audit, clock);
  access = createSupportAccess(app, audit, {
    isOperator: async (userId) => userId === PIA || userId === THEO,
    hooks: {
      asked: (tx, request, userIds) =>
        storeNotification(
          { tx, workspaceId: request.workspaceId },
          { userIds, subject: 'support_access', groupKey: `support_access:${request.id}`, refId: request.id, at: now },
        ),
      closed: (tx, request) =>
        closeNotifications(
          { tx, workspaceId: request.workspaceId },
          { subject: 'support_access', refId: request.id, at: now },
        ),
    },
    now: clock,
  });
  const create = async (name: string, creator: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'several',
        synthetic: true,
        creatorUserId: creator,
      })
    ).id;
  gulf = await create('Gulf Talent Partners', OMAR);
  harbour = await create('Harbour Talent', TARIQ);
  for (const [userId, role] of [
    [LAYLA, 'recruiter'],
    [HUDA, 'hiring_owner'],
    [THEO, 'admin'],
  ] as const)
    await withWorkspace(app, gulf, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${gulf}, ${userId}, ${role}, 'active')`,
      ),
    );
});

afterAll(async () => {
  await app.$client.end();
  await admin.$client.end();
  await container.stop();
});

beforeEach(async () => {
  now = ASKED;
  await admin.execute(sql`truncate workspaces.support_access, notifications.notification cascade`);
  // The audit logs are append-only: each test counts what it adds.
});

/** What a step adds to the workspace's log and the platform's. */
async function added(step: () => Promise<unknown>) {
  const [before, platformBefore] = [(await entries()).length, (await platform()).length];
  await step();
  return {
    workspace: (await entries()).slice(before),
    platform: (await platform()).slice(platformBefore),
  };
}

/** What a workspace's transaction reads of the table with no filter of its own. */
const seen = (workspaceId: string) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute(sql`select id from workspaces.support_access`))]);

describe('Feature: Ask a workspace admin for time-limited support access', () => {
  it('records the request with its reason in both logs, tells the admins and grants nothing', async () => {
    const logs = await added(() => ask());
    expect(logs.workspace).toEqual([
      {
        action: 'support_access.requested',
        actor_type: 'operator',
        actor_id: PIA,
        note: 'Ticket 4418: email not delivered',
      },
    ]);
    expect(logs.platform).toEqual([
      { action: 'support_access.requested', actor_id: PIA, note: 'Ticket 4418: email not delivered' },
    ]);
    expect((await openRows()).map((r) => [r['user_id'], r['kind'], r['closed_at']]).toSorted()).toEqual([
      [OMAR, 'needs_you', null],
      [THEO, 'needs_you', null],
    ]);
    await expect(access.activeSupportGrant(gulf)).resolves.toBeNull();
    await expect(grantedUntil()).resolves.toBeNull();
  });

  it('needs a reason, and keeps one open request per workspace, also when two operators ask at once', async () => {
    await expect(ask(PIA, '   ')).rejects.toEqual(code('reason_required'));
    expect(await openRows()).toEqual([]);
    const both = await Promise.allSettled([ask(PIA), ask(THEO)]);
    expect(both.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(both.find((r) => r.status === 'rejected')).toMatchObject({ reason: code('already_open') });
    await expect(ask()).rejects.toEqual(code('already_open'));
    await expect(rows(sql`select status from workspaces.support_access`)).resolves.toEqual([{ status: 'requested' }]);
    await expect(ask(PIA, 'Another workspace', harbour)).resolves.toMatchObject({ status: 'requested' });
  });

  it('is approved by the admin, ends by itself after 24 hours and the end is audited once', async () => {
    const { id } = await ask();
    now = after(0, 8 * 60_000);
    const approved = now;
    const logs = await added(() => approve(id));
    expect(logs.workspace).toMatchObject([{ action: 'support_access.approved', actor_type: 'user', actor_id: OMAR }]);
    expect(logs.platform).toMatchObject([{ action: 'support_access.approved', actor_id: OMAR }]);
    expect((await openRows()).every((r) => r['closed_at'] !== null)).toBe(true);
    const end = new Date(approved.getTime() + 24 * HOUR);
    for (const userId of [OMAR, LAYLA, HUDA]) await expect(grantedUntil(userId)).resolves.toEqual(end);

    now = new Date(end.getTime() - 1);
    await expect(access.activeSupportGrant(gulf)).resolves.toMatchObject({ id, expiresAt: end });
    // SAFETY: mutation check: `now < access.expiresAt` changed to `<=` in domain/supportAccess.ts -> this test failed
    now = end;
    const ended = await added(async () => {
      const found = await Promise.all([access.activeSupportGrant(gulf), access.activeSupportGrant(gulf)]);
      expect(found).toEqual([null, null]);
      await access.sweep(gulf);
    });
    expect(ended.workspace).toMatchObject([{ action: 'support_access.expired', actor_type: 'system' }]);
    expect(ended.platform).toMatchObject([{ action: 'support_access.expired', actor_id: PIA }]);
    await expect(grantedUntil()).resolves.toBeNull();
    await expect(rows(sql`select status, ended_by, ended_at from workspaces.support_access`)).resolves.toMatchObject([
      { status: 'ended', ended_by: null },
    ]);
  });

  it.each([
    ['refuses it', 'refused', 'support_access.refused'],
    ['ends it early', 'ended', 'support_access.ended'],
  ] as const)('the admin %s, on the record', async (_what, status, action) => {
    const { id } = await ask();
    if (status === 'ended') await approve(id);
    const logs = await added(() =>
      as(OMAR, (ctx) => (status === 'ended' ? access.member.end(ctx, id) : access.member.refuse(ctx, id))),
    );
    expect(logs.workspace).toMatchObject([{ action, actor_type: 'user', actor_id: OMAR }]);
    expect(logs.platform).toMatchObject([{ action, actor_id: OMAR }]);
    await expect(access.activeSupportGrant(gulf)).resolves.toBeNull();
    await expect(access.console.currentAccess(gulf)).resolves.toMatchObject({ access: { status } });
    // Over is over: a second click changes and records nothing.
    const again = await added(() => expect(approve(id)).rejects.toEqual(code('not_open')));
    expect(again).toEqual({ workspace: [], platform: [] });
  });

  it('lapses when nobody answers in 24 hours, found by the worker pass, once', async () => {
    const { id } = await ask();
    now = after(24);
    const sweep = createSupportAccessSweep({
      db: app,
      audit,
      workspaceIds: async () => [gulf, harbour],
      closed: (tx, request) =>
        closeNotifications(
          { tx, workspaceId: request.workspaceId },
          { subject: 'support_access', refId: request.id, at: now },
        ),
      now: clock,
    });
    const logs = await added(async () => {
      await expect(sweep()).resolves.toEqual({ failed: 0 });
      await sweep();
    });
    expect(logs.workspace).toMatchObject([{ action: 'support_access.lapsed', actor_type: 'system' }]);
    expect((await openRows()).every((r) => r['closed_at'] !== null)).toBe(true);
    await expect(approve(id)).rejects.toEqual(code('not_open'));
    // Asking again is open.
    await expect(ask()).resolves.toMatchObject({ status: 'requested' });
  });

  it('the operator who asked takes it back; another operator cannot', async () => {
    await ask();
    await expect(access.console.takeBackAccess({ operatorId: THEO, workspaceId: gulf })).rejects.toEqual(
      code('not_open'),
    );
    const logs = await added(() => access.console.takeBackAccess({ operatorId: PIA, workspaceId: gulf }));
    expect(logs.workspace).toMatchObject([{ action: 'support_access.withdrawn', actor_type: 'operator' }]);
    expect((await openRows()).every((r) => r['closed_at'] !== null)).toBe(true);
  });

  it('only an admin with a second factor answers, never an operator, never another workspace', async () => {
    const { id } = await ask();
    const logs = await added(async () => {
      // SAFETY: mutation check: `support_access.approve` given to recruiters too in domain/permissions.ts -> this failed
      for (const userId of [LAYLA, HUDA]) await expect(approve(id, userId)).rejects.toBeInstanceOf(ForbiddenError);
      // SAFETY: mutation check: `authorize(ctx, 'support_access.approve')` removed from `approve` -> this test failed
      await expect(approve(id, OMAR, { secondFactor: false })).rejects.toBeInstanceOf(SecondFactorRequiredError);
      // SAFETY: mutation check: the `isOperator` condition removed from `answer` -> this test failed
      await expect(approve(id, THEO)).rejects.toEqual(code('operator_cannot_answer'));
      // Another workspace's admin: the request is not there (404).
      await expect(approve(id, TARIQ, { workspaceId: harbour })).rejects.toEqual(code('not_found'));
      await expect(as(LAYLA, (ctx) => access.member.view(ctx))).rejects.toBeInstanceOf(ForbiddenError);
    });
    expect(logs).toEqual({ workspace: [], platform: [] });
    await expect(rows(sql`select status from workspaces.support_access`)).resolves.toEqual([{ status: 'requested' }]);
    // Reading what waits needs no second factor; answering does.
    await expect(as(OMAR, (ctx) => access.member.view(ctx), { secondFactor: false })).resolves.toMatchObject({ id });
  });

  it('can always be refused or ended while the workspace is suspended, but not approved', async () => {
    const { id } = await ask();
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${gulf}`);
    try {
      await expect(approve(id)).rejects.toBeInstanceOf(ForbiddenError);
      await as(OMAR, (ctx) => access.member.refuse(ctx, id));
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
    }
  });

  it('cannot be asked of a suspended workspace, whose admin could not approve', async () => {
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${gulf}`);
    try {
      await expect(ask()).rejects.toEqual(code('not_available'));
      await expect(access.console.currentAccess(gulf)).resolves.toMatchObject({ canAsk: false });
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
    }
  });

  // What the worker re-checks when a held access email comes due.
  it('a held email waits only while the request does and its member is an admin', async () => {
    const { id } = await ask();
    const waits = (userId: string) =>
      withWorkspace(app, gulf, (tx) => supportAccessWaitsAsSystem(tx, gulf, id, userId, now));
    await expect(waits(OMAR)).resolves.toBe(true);
    await expect(waits(LAYLA)).resolves.toBe(false);
    now = after(24);
    await expect(waits(OMAR)).resolves.toBe(false);
    now = ASKED;
    await access.console.takeBackAccess({ operatorId: PIA, workspaceId: gulf });
    await expect(waits(OMAR)).resolves.toBe(false);
  });

  it('goes with a purged demo workspace', async () => {
    const demo = await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: TARIQ,
    });
    await ask(PIA, 'Ticket 4418', demo.id);
    await as(TARIQ, (ctx) => workspaces.purgeSyntheticWorkspace(ctx), { workspaceId: demo.id });
    await expect(rows(sql`select id from workspaces.support_access where workspace_id = ${demo.id}`)).resolves.toEqual(
      [],
    );
  });

  it('is invisible to another workspace also with the repository filter removed', async () => {
    await ask();
    await expect(seen(gulf)).resolves.toHaveLength(1);
    // SAFETY: mutation check: `alter table workspaces.support_access disable row level security` before this read
    // -> this test failed
    await expect(seen(harbour)).resolves.toEqual([]);
  });
});
