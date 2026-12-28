import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { WorkspacesContract } from '@credalent/workspaces';
import { createCompanyPeople, createWorkspaceDirectory, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
  app = createDb(urlFor('aivera_app'), { max: 2 });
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
