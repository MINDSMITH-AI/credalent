import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { createNotifications } from '@credalent/notifications/composition';
import {
  ForbiddenError,
  WorkspaceError,
  type AssignableRole,
  type Invitation,
  type InviteMembersInput,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-209 "Add one or several people by email" against real PostgreSQL, connected as the non-owner aivera_app role:
// the batch is one transaction, a request key stops a second send, only an admin (or the owner) adds people, and no
// address or word of the inviter reaches the audit log. Synthetic cast only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [AYESHA, RANA, HUDA, LINA] = [user(1), user(4), user(5), user(6)];
const QA_JOB = user(900);
const WORDS = 'Welcome! Start with the QA job.';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
const now = new Date('2026-12-01T10:00:00Z');
const notifications = createNotifications({
  encryptionKey: randomBytes(32).toString('base64'),
  origin: 'https://credalent.example',
  synthetic: true,
});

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

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);
const addMember = (workspaceId: string, userId: string, role: AssignableRole) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );
/** A workspace still without an owner (ADR-029 point 10: one made before the owner role): Ayesha its admin. */
const company = async (name: string) => {
  const { id } = await workspaces.createWorkspace({
    name,
    company: name,
    hiringFocus: 'several',
    synthetic: true,
    creatorUserId: AYESHA,
  });
  await admin.execute(sql`update workspaces.member set role = 'admin' where workspace_id = ${id} and role = 'owner'`);
  await addMember(id, RANA, 'recruiter');
  await addMember(id, HUDA, 'hiring_owner');
  await addMember(id, LINA, 'interviewer');
  return id;
};
let keys = 0;
const key = () => `0190d4a2-1111-7000-8000-${String(++keys).padStart(12, '0')}`;
const two = (changes: Partial<InviteMembersInput> = {}): InviteMembersInput => ({
  emails: ['hana@example.com', 'bilal@example.com'],
  role: 'recruiter',
  title: null,
  jobIds: [],
  clientIds: [],
  words: WORDS,
  requestKey: key(),
  ...changes,
});
const stored = async (workspaceId: string) =>
  [
    ...(await admin.execute<{ email: string; role: string; words: string | null; channel: string }>(
      sql`select email, role, words, channel from workspaces.invitation where workspace_id = ${workspaceId} order by email`,
    )),
  ].map((row) => ({ ...row }));
const queued = async (workspaceId: string) =>
  Number(
    (
      await admin.execute<{ n: string }>(
        sql`select count(*) as n from notifications.message where workspace_id = ${workspaceId}`,
      )
    )[0]?.n,
  );
const audited = async (workspaceId: string) =>
  [
    ...(await admin.execute<{ action: string; row: string }>(
      sql`select action, row_to_json(e)::text as row from audit.entry e where workspace_id = ${workspaceId} order by seq`,
    )),
  ].map((row) => ({ ...row }));
/** The caller's part: the invitation email, queued in the invitation's transaction. */
const email =
  (ctx: WorkspaceContext, sent: string[] = []) =>
  async (invitation: Invitation, token: string) => {
    sent.push(token);
    await notifications.queueEmail(ctx, {
      template: 'member-invitation',
      to: invitation.email,
      causedBy: invitation.id,
      sender: { name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha@example.com', workspace: 'Gulf' },
      data: {
        role: invitation.role,
        scope: null,
        expiresAt: invitation.expiresAt,
        link: `https://credalent.example/invite?token=${encodeURIComponent(token)}`,
        ...(invitation.words && { words: invitation.words }),
      },
    });
  };

describe('Scenario: Two recruiters', () => {
  it('each gets one invitation with their own link and her words, one email, and an audit entry written last', async () => {
    const id = await company('Two recruiters');
    const tokens: string[] = [];
    const made = await as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, two(), email(ctx, tokens)));

    expect(made.map((m) => m.invitation.email)).toEqual(['hana@example.com', 'bilal@example.com']);
    expect(new Set(tokens).size).toBe(2);
    expect(made.map((m) => m.token)).toEqual(tokens);
    expect(await stored(id)).toEqual([
      { email: 'bilal@example.com', role: 'recruiter', words: WORDS, channel: 'email' },
      { email: 'hana@example.com', role: 'recruiter', words: WORDS, channel: 'email' },
    ]);
    expect(await queued(id)).toBe(2);
    // AGENTS.md 3.6: the two entries are the transaction's last writes, after both invitations and both emails.
    const entries = await audited(id);
    expect(entries.slice(-2).map((e) => e.action)).toEqual(['member.invited', 'member.invited']);
    // The link opens the public view, which carries her words for the join page.
    const view = await workspaces.findInvitation(tokens[0] ?? '');
    expect(view?.invitation).toMatchObject({ email: 'hana@example.com', words: WORDS, invitedBy: AYESHA });
  });

  // SAFETY: mutation check: added `words: invitation.words` to record()'s `after` in invitations.ts -> this test failed
  // (the audit rows held "Welcome"); with `email: invitation.email` added too, the audit module refused the entry
  it('no address and no word of hers is in any audit value', async () => {
    const id = await company('Audit values');
    await as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, two(), email(ctx)));
    const rows = (await audited(id)).map((e) => e.row).join('\n');
    expect(rows).toContain('member.invited');
    for (const secret of ['hana@example.com', 'bilal@example.com', 'Welcome', 'QA job'])
      expect(rows).not.toContain(secret);
    const notes = await admin.execute(sql`select 1 from audit.note where workspace_id = ${id}`);
    expect([...notes]).toEqual([]);
  });

  it('the owner of a workspace that has one adds people too, and without email the channel is the link', async () => {
    const id = await company('With an owner');
    await admin.execute(
      sql`update workspaces.member set role = 'owner' where workspace_id = ${id} and user_id = ${AYESHA}`,
    );
    const made = await as(AYESHA, id, (ctx) => {
      expect(ctx.role).toBe('owner');
      return workspaces.inviteMembers(ctx, two({ words: null }));
    });
    expect(made.every((m) => typeof m.token === 'string')).toBe(true);
    expect(await stored(id)).toEqual([
      { email: 'bilal@example.com', role: 'recruiter', words: null, channel: 'link' },
      { email: 'hana@example.com', role: 'recruiter', words: null, channel: 'link' },
    ]);
  });
});

describe('Scenario: Hiring owners need jobs', () => {
  it('with no job nothing is stored; with one, each invitation names it', async () => {
    const id = await company('Hiring owners');
    await expect(
      as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, two({ role: 'hiring_owner' }), email(ctx))),
    ).rejects.toThrow(new WorkspaceError('jobs_required'));
    expect(await stored(id)).toEqual([]);
    const made = await as(AYESHA, id, (ctx) =>
      workspaces.inviteMembers(ctx, two({ role: 'hiring_owner', jobIds: [QA_JOB] }), email(ctx)),
    );
    expect(made.map((m) => m.invitation.jobIds)).toEqual([[QA_JOB], [QA_JOB]]);
  });
});

describe('Scenario Outline: A problem address sends nothing', () => {
  it.each([
    ['an incomplete email', { emails: ['hana@example.com', 'bilal@'] }],
    ['the same address twice', { emails: ['hana@example.com', ' Hana@Example.com'] }],
    ['a 21st address', { emails: Array.from({ length: 21 }, (_, n) => `person${n}@example.com`) }],
    ['no address', { emails: [] }],
    ['words over 500 characters', { words: 'x'.repeat(501) }],
    ['a key that is not a uuid', { requestKey: 'again' }],
  ])('%s is refused and no invitation is created', async (_case, changes) => {
    const id = await company(`Problem ${_case}`);
    await expect(as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, two(changes), email(ctx)))).rejects.toThrow(
      new WorkspaceError('invitations_invalid'),
    );
    expect(await stored(id)).toEqual([]);
    expect(await queued(id)).toBe(0);
  });

  it('nobody is invited as the owner', async () => {
    const id = await company('Never an owner');
    await expect(
      as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, two({ role: 'owner' }), email(ctx))),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await stored(id)).toEqual([]);
  });

  it('twenty addresses pass', async () => {
    const id = await company('Twenty');
    const emails = Array.from({ length: 20 }, (_, n) => `person${n}@example.com`);
    await as(AYESHA, id, (ctx) =>
      workspaces.inviteMembers(ctx, two({ emails, role: 'interviewer', jobIds: [QA_JOB] })),
    );
    expect(await stored(id)).toHaveLength(20);
  });
});

describe('Scenario: Refused', () => {
  // SAFETY: mutation check: removed `await authorize(ctx, 'member.invite')` from inviteMembers -> this test failed
  // (the recruiter's, the hiring owner's and the interviewer's sends each stored two invitations)
  it.each([
    ['a recruiter', RANA],
    ['a hiring owner', HUDA],
    ['an interviewer', LINA],
  ])('%s posting the batch is refused and nothing is created', async (_who, userId) => {
    const id = await company(`Refused ${_who}`);
    await expect(as(userId, id, (ctx) => workspaces.inviteMembers(ctx, two(), email(ctx)))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await stored(id)).toEqual([]);
    expect(await queued(id)).toBe(0);
    expect((await audited(id)).filter((e) => e.action === 'member.invited')).toEqual([]);
  });

  it('a refusal by the caller before anything is stored (not enough places, already in the team) creates nothing', async () => {
    const id = await company('Refused by the caller');
    await expect(
      as(AYESHA, id, (ctx) =>
        workspaces.inviteMembers(ctx, two(), email(ctx), async () => {
          throw new Error('not enough places');
        }),
      ),
    ).rejects.toThrow('not enough places');
    expect(await stored(id)).toEqual([]);
    expect(await queued(id)).toBe(0);
  });
});

describe('Scenario: Send twice', () => {
  // SAFETY: mutation check: removed `if (sent.length > 0) return ...` from inviteMembers -> this test failed (the second
  // send hit the unique index invitation_request_key; with the index dropped too, four invitations and four emails)
  it("a second send with the same key makes nothing, sends nothing, and answers the first one's people without links", async () => {
    const id = await company('Send twice');
    const input = two();
    const tokens: string[] = [];
    let fresh = 0;
    const send = () =>
      as(AYESHA, id, (ctx) =>
        workspaces.inviteMembers(ctx, input, email(ctx, tokens), async () => {
          fresh += 1;
        }),
      );
    const first = await send();
    const second = await send();

    expect(await stored(id)).toHaveLength(2);
    expect(await queued(id)).toBe(2);
    expect(tokens).toHaveLength(2);
    expect(fresh).toBe(1);
    expect(second.map((m) => m.invitation.id).toSorted()).toEqual(first.map((m) => m.invitation.id).toSorted());
    expect(second.map((m) => m.token)).toEqual([null, null]);
    expect((await audited(id)).filter((e) => e.action === 'member.invited')).toHaveLength(2);
  });

  it('two sends at the same moment make one invitation and one email each', async () => {
    const id = await company('Send twice at once');
    const input = two();
    const tokens: string[] = [];
    const send = () => as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, input, email(ctx, tokens)));
    const both = await Promise.all([send(), send()]);

    expect(await stored(id)).toHaveLength(2);
    expect(await queued(id)).toBe(2);
    expect(tokens).toHaveLength(2);
    expect(both.flat().filter((m) => m.token === null)).toHaveLength(2);
  });

  it("a new key is a new send; the key is the workspace's own", async () => {
    const id = await company('New key');
    const other = await company('New key elsewhere');
    const input = two();
    await as(AYESHA, id, (ctx) => workspaces.inviteMembers(ctx, input));
    // The same key in another workspace is that workspace's first send.
    const elsewhere = await as(AYESHA, other, (ctx) => workspaces.inviteMembers(ctx, input));
    expect(elsewhere.every((m) => m.token !== null)).toBe(true);
    expect(await stored(other)).toHaveLength(2);
  });

  // SAFETY: mutation check: dropped index invitation_request_key -> this test failed (the second insert succeeded)
  it('the database refuses a second invitation for one address under one key', async () => {
    const id = await company('Key index');
    const insert = (hash: string) =>
      withWorkspace(app, id, (tx) =>
        tx.execute(sql`insert into workspaces.invitation (id, workspace_id, email, role, token_hash, invited_by, expires_at, request_key)
          values (gen_random_uuid(), ${id}, 'hana@example.com', 'recruiter', ${hash}, ${AYESHA}, now(), ${user(777)})`),
      );
    await insert('hash-1');
    await expect(insert('hash-2')).rejects.toThrow();
  });
});

describe('Scenario: Email failing', () => {
  // SAFETY: mutation check: wrapped `alongside?.(invitation, token)` in place() in a try/catch that swallowed the error
  // -> this test failed (two invitations and one email were stored)
  it('if queuing the second email fails, no invitation of the batch is stored, nor the first email', async () => {
    const id = await company('Email failing');
    const before = (await audited(id)).length;
    await expect(
      as(AYESHA, id, (ctx) => {
        const queue = email(ctx);
        return workspaces.inviteMembers(ctx, two(), async (invitation, token) => {
          if (invitation.email === 'bilal@example.com') throw new Error('queue refused');
          await queue(invitation, token);
        });
      }),
    ).rejects.toThrow('queue refused');
    expect(await stored(id)).toEqual([]);
    expect(await queued(id)).toBe(0);
    expect(await audited(id)).toHaveLength(before);
  });

  it('the database refuses words over 500 characters', async () => {
    const id = await company('Words check');
    await expect(
      withWorkspace(app, id, (tx) =>
        tx.execute(sql`insert into workspaces.invitation (id, workspace_id, email, role, token_hash, invited_by, expires_at, words)
          values (gen_random_uuid(), ${id}, 'hana@example.com', 'recruiter', 'hash-words', ${AYESHA}, now(), ${'x'.repeat(501)})`),
      ),
    ).rejects.toThrow();
  });
});
