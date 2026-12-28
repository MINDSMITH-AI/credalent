import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createNotifications, queueReplacementInvitation } from '@credalent/notifications/composition';
import type { WorkspacesContract } from '@credalent/workspaces';
import { createCompanyPeople, createWorkspaceDirectory, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P5-056 (ADR-012): an operator creates a customer's workspace on trial, against real PostgreSQL as the non-owner
// aivera_app role under the unchanged tenant policies. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-00000000a0f1'; // operator
const OMAR = '0190d4a2-0000-7000-8000-00000000a0a1'; // the invited admin
const KEY = '0190d4a2-0000-7000-8000-00000000c001';
const EMAIL = 'omar.agency@example.com';
const NOW = new Date('2026-12-01T09:00:00.000Z');
let now = NOW;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const create = (requestKey = KEY, name = 'Trial Agency (example)', alongside?: () => Promise<void>) =>
  workspaces.createForCustomer(
    { operatorId: PIA, requestKey, name, type: 'agency', adminEmail: ' Omar.Agency@example.com ' },
    alongside,
  );
const limit = () => withWorkspace(app, KEY, (tx) => workspaces.trialSeatLimit({ tx, workspaceId: KEY }));
const count = async (table: string, column = 'workspace_id', id = KEY) =>
  Number(
    (await admin.execute<{ n: string }>(sql.raw(`select count(*) as n from ${table} where ${column} = '${id}'`)))[0]?.n,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  audit = createAudit(app, () => now);
  workspaces = createWorkspaces(app, audit, () => now);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Create a workspace from the console and start its trial', () => {
  it('a failed email leaves no workspace, invitation or audit entry', async () => {
    await expect(
      create(KEY, 'Trial Agency (example)', async () => {
        throw new Error('queue is down');
      }),
    ).rejects.toThrow('queue is down');
    expect(await count('workspaces.workspace', 'id')).toBe(0);
    expect(await count('workspaces.invitation')).toBe(0);
    expect(await count('audit.entry')).toBe(0);
  });

  it('creates it on a 14-day trial with 3 places, one admin invitation and no member', async () => {
    const created = await create();
    expect(created?.token.startsWith(`${KEY}.`)).toBe(true);
    const summary = await createWorkspaceDirectory(app, { now: () => now }).getSummary(KEY);
    expect(summary).toMatchObject({
      name: 'Trial Agency (example)',
      type: 'agency',
      status: 'active',
      trialEndsOn: '2026-12-15',
      trialSeats: 3,
      activeMembers: 0,
    });
    const invitations = await admin.execute<{ email: string; role: string; invited_by: string }>(
      sql`select email, role, invited_by from workspaces.invitation where workspace_id = ${KEY}`,
    );
    expect([...invitations]).toEqual([{ email: EMAIL, role: 'admin', invited_by: PIA }]);
    // SAFETY: mutation check: added the operator as an admin member in createForCustomer -> this test failed
    expect(await count('workspaces.member')).toBe(0);
    await expect(workspaces.withWorkspace({ userId: PIA }, KEY, async () => 'in')).rejects.toThrow();
  });

  // SAFETY: mutation check: added `adminEmail` to the entry's note in createForCustomer -> this test failed
  it('audits it in both logs, with the invitation by id and never the address', async () => {
    const [invitation] = await admin.execute<{ id: string }>(
      sql`select id from workspaces.invitation where workspace_id = ${KEY}`,
    );
    const platform = await admin.execute<Record<string, unknown>>(sql`select * from audit.platform_entry`);
    expect([...platform]).toHaveLength(1);
    expect(platform[0]).toMatchObject({
      action: 'workspace.created_by_operator',
      actor_id: PIA,
      subject_id: KEY,
      note: 'Created from the console',
      after: { invitationId: invitation?.id },
    });
    const entries = await audit.listOperatorEntries(KEY);
    expect(entries.map((e) => e.action)).toEqual(['workspace.created_by_operator']);
    const everything = await admin.execute(
      sql`select row_to_json(e)::text from audit.entry e union all select row_to_json(p)::text from audit.platform_entry p
          union all select row_to_json(n)::text from audit.note n`,
    );
    expect(JSON.stringify([...everything]).toLowerCase()).not.toContain(EMAIL);
  });

  it('the same request again, or twice at once, creates one', async () => {
    expect(await create()).toBeNull();
    const other = '0190d4a2-0000-7000-8000-00000000c002';
    const both = await Promise.all([
      create(other, 'Second Agency (example)'),
      create(other, 'Second Agency (example)'),
    ]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await count('workspaces.invitation', 'workspace_id', other)).toBe(1);
    expect(await count('workspaces.invitation')).toBe(1);
  });

  it('refuses a name another workspace has, in any case', async () => {
    const third = '0190d4a2-0000-7000-8000-00000000c003';
    await expect(create(third, 'trial agency (EXAMPLE)')).rejects.toMatchObject({ code: 'name_taken' });
    expect(await count('workspaces.workspace', 'id', third)).toBe(0);
    expect(await workspaces.workspaceNameTaken('Trial Agency')).toBe(false);
  });

  it('row-level security keeps the new workspace to its own scope', async () => {
    const seen = await withWorkspace(app, '0190d4a2-0000-7000-8000-00000000c009', (tx) =>
      tx.execute(sql`select id from workspaces.workspace`),
    );
    expect([...seen]).toHaveLength(0);
  });

  it('the trial limits the places while it runs, and not after', async () => {
    expect(await limit()).toBe(3);
    now = new Date('2026-12-16T00:00:00.000Z');
    expect(await limit()).toBeNull();
    now = NOW;
  });

  it('the invited admin joins with their own address', async () => {
    const fourth = '0190d4a2-0000-7000-8000-00000000c004';
    const created = await create(fourth, 'Fourth Agency (example)');
    await workspaces.acceptInvitation({ userId: OMAR, email: EMAIL }, created?.token ?? '');
    // AIV-P2-206 (ADR-029 point 10): the workspace had no owner and no admin, so the customer's first admin is its owner.
    // The operator who created it is no member of it.
    expect(await workspaces.getMembership(OMAR, fourth)).toMatchObject({ role: 'owner' });
    expect(
      [...(await admin.execute(sql`select user_id from workspaces.member where workspace_id = ${fourth}`))].map(
        (m) => m['user_id'],
      ),
    ).toEqual([OMAR]);
    // A hiring owner is on the team and takes no place.
    await admin.execute(sql`
      insert into workspaces.member (workspace_id, user_id, role, status)
      values (${fourth}, ${PIA}, 'hiring_owner', 'active')`);
    const summary = await createWorkspaceDirectory(app, { now: () => now }).getSummary(fourth);
    expect(summary).toMatchObject({ activeMembers: 2, placeMembers: 1 });
  });

  // AIV-P2-204: the console made the invitation, so its inviter is no member; "Send again" still renews it.
  it("an operator's invitation is sent again: a new link, not signed as the operator's, and the old one dead", async () => {
    const fifth = '0190d4a2-0000-7000-8000-00000000c005';
    const created = await create(fifth, 'Fifth Agency (example)');
    const [invitation] = await admin.execute<{ id: string }>(
      sql`select id from workspaces.invitation where workspace_id = ${fifth}`,
    );
    const sent: { token: string; inviterActive: boolean }[] = [];
    await expect(
      createCompanyPeople(app, audit, () => now).resendInvitation(
        { operatorId: PIA, workspaceId: fifth, invitationId: invitation?.id ?? '' },
        async (_tx, _invitation, token, inviterActive) => {
          sent.push({ token, inviterActive });
        },
        async () => false,
      ),
    ).resolves.toBe('sent');
    expect(sent).toMatchObject([{ inviterActive: false }]);
    const person = { userId: OMAR, email: EMAIL };
    await expect(workspaces.acceptInvitation(person, created?.token ?? '')).rejects.toMatchObject({
      code: 'invitation_invalid',
    });
    await workspaces.acceptInvitation(person, sent[0]?.token ?? '');
    // The first admin of a workspace with no owner joins as its owner (ADR-029 point 10).
    expect(await workspaces.getMembership(OMAR, fifth)).toMatchObject({ role: 'owner' });
  });
});

const people = () => createCompanyPeople(app, audit, () => now);
const invitationEmail = (invitation: { id: string; email: string; expiresAt: Date }) => ({
  template: 'member-invitation' as const,
  to: invitation.email,
  causedBy: invitation.id,
  sender: { name: 'Rania K', shortName: 'Rania', email: 'rania.k@example.com', workspace: 'Agency (example)' },
  data: { role: 'admin' as const, scope: null, expiresAt: invitation.expiresAt, link: 'https://credalent.example' },
});
const statuses = async (id: string) =>
  (
    await admin.execute<{ caused_by: string; status: string }>(
      sql`select caused_by, status from notifications.message where workspace_id = ${id}`,
    )
  ).map((row) => [row.caused_by, row.status]);
const rows = async (id: string) => [
  ...(await admin.execute(
    sql`select id::text, email, token_hash, revoked_at from workspaces.invitation where workspace_id = ${id} order by id`,
  )),
];

// AIV-P5-084: the first admin's invitation, sent again or moved to another address while nobody has joined.
describe('Feature: Correct or resend a new workspace’s first admin invitation', () => {
  const TYPO = 'omar.agnecy@example.com';
  const week = 7 * 86_400_000;
  const tokens: string[] = [];
  const send = async (_tx: unknown, _invitation: unknown, token: string) => void tokens.push(token);
  let madeSoFar = 0;

  /** A workspace made from the console, its admin's invitation and that invitation's link. */
  async function made(adminEmail = TYPO) {
    const id = `0190d4a2-0000-7000-8000-00000000d0${String((madeSoFar += 1)).padStart(2, '0')}`;
    const created = await workspaces.createForCustomer({
      operatorId: PIA,
      requestKey: id,
      name: `Agency ${madeSoFar} (example)`,
      type: 'agency',
      adminEmail,
    });
    const found = await people().firstAdminInvitation(id);
    if (!created || !found) throw new Error('setup failed');
    const input = { operatorId: PIA, workspaceId: id, invitationId: found.id, channel: 'email' as const };
    return { id, token: created.token, found, input };
  }
  const omar = { userId: OMAR, email: EMAIL };
  const joinAs = (email: string, token: string) => workspaces.acceptInvitation({ userId: OMAR, email }, token);
  const refused = { code: 'invitation_invalid' };

  // SAFETY: mutation check: `changeFirstAdmin` without closing the old invitation -> this test failed
  // SAFETY: mutation check: the new address added to the audit entry's `after` -> this test failed
  it('Scenario: Change a mistyped address: the old link opens nothing, the new one works, and the logs hold ids', async () => {
    const { id, token, found, input } = await made();
    await expect(people().changeFirstAdmin({ ...input, email: ' Omar.Agency@example.com ' }, send)).resolves.toBe(
      'sent',
    );
    await expect(joinAs(TYPO, token)).rejects.toMatchObject(refused);
    const after = await people().firstAdminInvitation(id);
    expect(after).toMatchObject({ email: EMAIL, expired: false });
    const platform = await admin.execute<Record<string, unknown>>(
      sql`select * from audit.platform_entry where action = 'invitation.address_changed'`,
    );
    expect([...platform]).toMatchObject([
      { actor_id: PIA, subject_id: after?.id, after: { workspaceId: id, replacedInvitationId: found.id } },
    ]);
    const theirs = await admin.execute<{ action: string }>(
      sql`select action from audit.entry where workspace_id = ${id} and actor_type = 'operator'`,
    );
    expect(theirs.map((e) => e.action).toSorted()).toEqual([
      'invitation.address_changed',
      'workspace.created_by_operator',
    ]);
    const everything = await admin.execute(
      sql`select row_to_json(e)::text from audit.entry e union all select row_to_json(p)::text from audit.platform_entry p
          union all select row_to_json(n)::text from audit.note n`,
    );
    expect(JSON.stringify([...everything]).toLowerCase()).not.toMatch(/omar\.(agnecy|agency)/);
    await joinAs(EMAIL, tokens.at(-1) ?? '');
    expect(await workspaces.getMembership(OMAR, id)).toMatchObject({ role: 'owner' });
  });

  it.each([
    ['still open', 60_000],
    ['expired', week + 60_000],
  ])('Scenario: Send again, the link %s: a new one for 7 days, and the old one opens nothing', async (_, later) => {
    const { id, token, found, input } = await made(EMAIL);
    now = new Date(NOW.getTime() + later);
    try {
      await expect(people().resendFirstAdmin({ ...input, seen: found.expiresAt }, send)).resolves.toBe('sent');
      expect(await people().firstAdminInvitation(id)).toMatchObject({
        id: found.id,
        email: EMAIL,
        expiresAt: new Date(now.getTime() + week),
        expired: false,
      });
      await expect(joinAs(EMAIL, token)).rejects.toMatchObject(refused);
      await joinAs(EMAIL, tokens.at(-1) ?? '');
      expect(await workspaces.getMembership(OMAR, id)).toMatchObject({ role: 'owner' });
    } finally {
      now = NOW;
    }
  });

  // SAFETY: mutation check: `resendFirstAdmin` without comparing `seen` -> this test failed
  // SAFETY: mutation check: `lockWorkspace` replaced by a plain read -> this test failed (both "Send again" sent)
  it('two presses at once send one, for either action', async () => {
    const one = await made();
    const change = () => people().changeFirstAdmin({ ...one.input, email: EMAIL }, send);
    expect((await Promise.all([change(), change()])).toSorted()).toEqual(['changed', 'sent']);
    const two = await made();
    now = new Date(NOW.getTime() + 60_000);
    try {
      const again = () => people().resendFirstAdmin({ ...two.input, seen: two.found.expiresAt }, send);
      expect((await Promise.all([again(), again()])).toSorted()).toEqual(['changed', 'sent']);
    } finally {
      now = NOW;
    }
  });

  // SAFETY: mutation check: both "has anyone joined" checks removed -> this test failed
  it('Scenario: Someone has joined: neither does anything, even for a later admin invitation', async () => {
    const { id, token, found } = await made(EMAIL);
    await joinAs(EMAIL, token);
    expect(await people().firstAdminInvitation(id)).toBeNull();
    // The company's own admin has since invited another: that one is theirs to manage.
    const theirs = '0190d4a2-0000-7000-8000-00000000e001';
    await admin.execute(sql`
      insert into workspaces.invitation (id, workspace_id, email, role, token_hash, channel, invited_by, expires_at)
      values (${theirs}, ${id}, 'layla@example.com', 'admin', 'synthetic-hash', 'email', ${OMAR}, ${found.expiresAt.toISOString()})`);
    const before = await rows(id);
    const sends = tokens.length;
    const input = { operatorId: PIA, workspaceId: id, invitationId: theirs, channel: 'email' as const };
    await expect(people().resendFirstAdmin({ ...input, seen: found.expiresAt }, send)).resolves.toBe('joined');
    await expect(people().changeFirstAdmin({ ...input, email: TYPO }, send)).resolves.toBe('joined');
    expect(await rows(id)).toEqual(before);
    expect(tokens).toHaveLength(sends);
    expect(await people().firstAdminInvitation(id)).toBeNull();
  });

  // SAFETY: mutation check: `onFirstAdmin`'s `lockWorkspace` replaced by a plain read -> both cases failed
  it.each(['resendFirstAdmin', 'changeFirstAdmin'] as const)(
    '%s while the admin is joining waits for the join, and changes nothing',
    async (action) => {
      const { id, token, found, input } = await made(EMAIL);
      const held = Promise.withResolvers<void>();
      const started = Promise.withResolvers<void>();
      const joining = workspaces.acceptInvitation(omar, token, async () => {
        started.resolve();
        await held.promise;
      });
      await started.promise;
      const sends = tokens.length;
      const pressed = people()[action]({ ...input, seen: found.expiresAt, email: TYPO }, send);
      // The press waits for the join's lock on the workspace row.
      await vi.waitFor(async () => {
        const waiting = await admin.execute(
          sql`select 1 from pg_stat_activity where usename = 'aivera_app' and wait_event_type = 'Lock'`,
        );
        expect(waiting).toHaveLength(1);
      });
      held.resolve();
      await joining;
      await expect(pressed).resolves.toBe('joined');
      expect(tokens).toHaveLength(sends);
      expect(await rows(id)).toHaveLength(1);
      expect(await workspaces.getMembership(OMAR, id)).toMatchObject({ role: 'owner' });
    },
  );

  // SAFETY: mutation check: `acceptInvitation` without its lock before the invitation's -> this test failed
  it('an admin joining takes the workspace before the invitation, so a press at once cannot deadlock it', async () => {
    const { id, token, found } = await made(EMAIL);
    let joining: Promise<unknown> = Promise.resolve();
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select 1 from workspaces.workspace where id = ${id} for no key update`);
      joining = workspaces.acceptInvitation(omar, token);
      await vi.waitFor(async () => {
        // Not `admin`: its one connection is held by this transaction.
        const waiting = await app.execute(
          sql`select 1 from pg_stat_activity where usename = 'aivera_app' and wait_event_type = 'Lock'`,
        );
        expect(waiting).toHaveLength(1);
      });
      await tx.execute(sql`select 1 from workspaces.invitation where id = ${found.id} for update nowait`);
    });
    await joining;
    expect(await workspaces.getMembership(OMAR, id)).toMatchObject({ role: 'owner' });
  });

  // SAFETY: mutation check: `queueReplacementInvitation` without `cancelQueued` -> this test failed
  it('the email still queued for the old address is cancelled, the new one goes, and no other is touched', async () => {
    const mail = createNotifications({
      encryptionKey: Buffer.alloc(32, 7).toString('base64'),
      origin: 'https://credalent.example',
      synthetic: true,
      now: () => now,
    });
    const queued = async () => {
      const one = await made();
      await withWorkspace(app, one.id, (tx) =>
        mail.queueEmail({ tx, workspaceId: one.id }, invitationEmail({ ...one.found, email: TYPO })),
      );
      return one;
    };
    const changed = await queued();
    const other = await queued();
    await people().changeFirstAdmin({ ...changed.input, email: EMAIL }, (tx, invitation) =>
      queueReplacementInvitation(mail, { tx, workspaceId: changed.id }, changed.found.id, invitationEmail(invitation)),
    );
    const after = await people().firstAdminInvitation(changed.id);
    expect((await statuses(changed.id)).toSorted()).toEqual(
      [
        [changed.found.id, 'cancelled'],
        [after?.id, 'queued'],
      ].toSorted(),
    );
    expect(await statuses(other.id)).toEqual([[other.found.id, 'queued']]);
  });

  it('a workspace that is not active sends nothing', async () => {
    const { id, found, input } = await made();
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${id}`);
    expect(await people().firstAdminInvitation(id)).toBeNull();
    await expect(people().resendFirstAdmin({ ...input, seen: found.expiresAt }, send)).resolves.toBe('not_active');
    await expect(people().changeFirstAdmin({ ...input, email: EMAIL }, send)).resolves.toBe('not_active');
  });
});
