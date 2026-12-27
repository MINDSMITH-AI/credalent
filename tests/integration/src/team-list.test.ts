import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { IdentityContract } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import {
  ForbiddenError,
  type AssignableRole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P2-208 on PostgreSQL, as the non-owner aivera_app role: the web app's own loaders for the team list and the roles
// page over the real workspaces and identity modules, and the invitations' "Send again" and "Take back". Only the
// request's wiring is stood in for. Synthetic cast only (personas.md).

const wired = vi.hoisted(() => ({}) as Record<string, unknown>);
const JOB = '0190d4a2-0000-7000-9000-000000001958';
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => wired['workspaces'],
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
vi.mock('@/server/auth', () => ({ getIdentity: () => wired['identity'] }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ listJobs: async () => [{ id: JOB, title: 'QA Automation Engineer' }] }),
}));
vi.mock('@/server/clock', () => ({ clock: () => wired['now'] }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const ISSUER = 'https://tenant.ciamlogin.credalent.example/v2.0';
const DAY = 86_400_000;

// The app's own loaders, imported by path as web-pools.test.ts does: this package does not typecheck apps/web.
type Row = {
  id: string;
  kind: 'member' | 'invitation';
  name: string | null;
  email: string;
  role: string;
  access: string[];
  status: string;
  self: boolean;
  lastActive: { at: Date; day: string } | null;
  invited: { byYou: boolean; by: string | null } | null;
};
type Members = { rows: Row[]; workspace: string; now: Date; zone: string };
type Roles = {
  cards: { role: string; people: number; invited: number | null; usesPlace: boolean }[];
  table: { id: string; marks: Record<string, string> }[];
  manages: boolean;
  handOver: { owner: string; step: string } | null;
};
const services = join(import.meta.dirname, '../../../apps/web/src/features/members/services');
const web = async () => ({
  ...((await import(/* @vite-ignore */ join(services, 'loadMembers.ts'))) as {
    loadMembers(ctx: WorkspaceContext): Promise<Members>;
    withLastActive(data: Members): Promise<Row[]>;
  }),
  ...((await import(/* @vite-ignore */ join(services, 'loadRoles.ts'))) as {
    loadRoles(ctx: WorkspaceContext): Promise<Roles>;
  }),
});

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let identity: IdentityContract;
let workspaces: WorkspacesContract;
let now = new Date('2026-12-26T06:00:00Z');

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const newUser = (name: string) =>
  identity
    .upsertUserFromIdToken({
      issuer: ISSUER,
      subject: `s-${name}`,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
      emailVerified: true,
      displayName: name,
    })
    .then((u) => u.id);
const addMember = (workspaceId: string, userId: string, role: AssignableRole) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );
/** Makes `userId` the workspace's owner, as the release that gives each workspace its owner will (ADR-029 point 10). */
/** As a workspace still without an owner (ADR-029 point 10): its creator is an admin. */
const withoutOwner = (workspaceId: string) =>
  admin.execute(
    sql`update workspaces.member set role = 'admin' where workspace_id = ${workspaceId} and role = 'owner'`,
  );
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);
const list = (userId: string, workspaceId: string) =>
  as(userId, workspaceId, async (ctx) => (await web()).loadMembers(ctx));
const rolesPage = (userId: string, workspaceId: string) =>
  as(userId, workspaceId, async (ctx) => (await web()).loadRoles(ctx));
const invite = (userId: string, workspaceId: string, email: string, role: AssignableRole, emailed = false) =>
  as(userId, workspaceId, (ctx) =>
    workspaces.inviteMember(
      ctx,
      { email, role, title: null, jobIds: role === 'recruiter' || role === 'admin' ? [] : [JOB], clientIds: [] },
      emailed ? async () => {} : undefined,
    ),
  );
const audited = async (workspaceId: string, action: string) =>
  [
    ...(await admin.execute<{ actor: string; subject: string }>(
      sql`select actor_id as actor, subject_id as subject from audit.entry
        where workspace_id = ${workspaceId} and action = ${action} order by seq`,
    )),
  ].map((e) => ({ ...e }));

let meridian: string; // Meridian Talent: Ayesha its owner
let other: string; // Gulf Talent Partners: Ayesha an admin too, and no owner yet
let ayesha: string;
let yara: string;
let olivia: string;
let maya: string;
let dana: string;
let zaid: string;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  identity = createIdentity(app, { trustedIssuer: ISSUER });
  workspaces = createWorkspaces(
    app,
    createAudit(app, () => now),
    () => now,
  );
  Object.assign(wired, { workspaces, identity });
  Object.defineProperty(wired, 'now', { get: () => now });
  ayesha = await newUser('Ayesha Perera');
  yara = await newUser('Yara R');
  olivia = await newUser('Olivia Thompson');
  maya = await newUser('Maya Haddad');
  dana = await newUser('Dana A');
  zaid = await newUser('Zaid Recruiter');
  const make = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'several',
        synthetic: true,
        creatorUserId: ayesha,
      })
    ).id;
  meridian = await make('Meridian Talent');
  await addMember(meridian, yara, 'admin');
  await addMember(meridian, olivia, 'recruiter');
  await addMember(meridian, maya, 'hiring_owner');
  await addMember(meridian, dana, 'interviewer');
  other = await make('Gulf Talent Partners');
  await withoutOwner(other);
  await addMember(other, zaid, 'recruiter');
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario Outline: Who may open what', () => {
  // The module refuses twice here: the loader's own `member.invite` check, which reads nobody first (its mutation check
  // is apps/web/src/features/members/services/loadMembers.test.ts), and again in `listJobGrants` and `listInvitations`.
  it.each([
    ['a recruiter', () => olivia],
    ['a hiring owner', () => maya],
    ['an interviewer', () => dana],
  ])('%s opening the team list gets 403, and nobody is read', async (_who, who) => {
    await expect(list(who(), meridian)).rejects.toThrow(ForbiddenError);
  });

  it.each([
    ['the owner', () => ayesha],
    ['an admin', () => yara],
  ])('%s opens the team list', async (_who, who) => {
    const { rows, workspace } = await list(who(), meridian);
    expect(workspace).toBe('Meridian Talent');
    expect(rows.filter((r) => r.kind === 'member').map((r) => [r.name, r.role])).toEqual([
      ['Ayesha Perera', 'owner'],
      ['Yara R', 'admin'],
      ['Olivia Thompson', 'recruiter'],
      ['Maya Haddad', 'hiring_owner'],
      ['Dana A', 'interviewer'],
    ]);
    expect(rows.filter((r) => r.self).map((r) => r.id)).toEqual([who()]);
  });

  // SAFETY: mutation check: removed `await workspaces.authorize(ctx, 'team.roles')` from loadRoles -> both rows of this
  // test failed (the page resolved for a hiring owner and an interviewer).
  it.each([
    ['a hiring owner', () => maya],
    ['an interviewer', () => dana],
  ])('%s opening the roles page gets 403', async (_who, who) => {
    await expect(rolesPage(who(), meridian)).rejects.toThrow(ForbiddenError);
  });

  it('a recruiter opens the roles page: the counts and the table, but no invitations, no "People" and no hand-over', async () => {
    const page = await rolesPage(olivia, meridian);
    expect(page.manages).toBe(false);
    expect(page.handOver).toBeNull();
    expect(page.cards.map((c) => [c.role, c.people, c.invited, c.usesPlace])).toEqual([
      ['owner', 1, null, true],
      ['admin', 1, null, true],
      ['recruiter', 1, null, true],
      ['hiring_owner', 1, null, false],
      ['interviewer', 1, null, false],
    ]);
    expect(page.table.find((r) => r.id === 'plan')?.marks).toEqual({
      owner: 'yes',
      admin: 'no',
      recruiter: 'no',
      hiring_owner: 'no',
      interviewer: 'no',
    });
  });

  it('the owner and an admin open it with the hand-over card; a workspace with no owner yet has none', async () => {
    expect(await rolesPage(ayesha, meridian)).toMatchObject({
      manages: true,
      handOver: { owner: 'Ayesha Perera', step: 'choose' },
    });
    expect((await rolesPage(yara, meridian)).handOver).toMatchObject({ owner: 'Ayesha Perera', step: 'none' });
    // ADR-029 point 10: a workspace can still be without an owner, and the page still reads.
    const none = await rolesPage(ayesha, other);
    expect(none.handOver).toBeNull();
    expect(none.cards.slice(0, 2).map((c) => [c.role, c.people])).toEqual([
      ['owner', 0],
      ['admin', 1],
    ]);
  });

  it.each([
    ['a recruiter', () => olivia],
    ['a hiring owner', () => maya],
    ['an interviewer', () => dana],
  ])('%s may not send an invitation again or take it back', async (_who, who) => {
    const { invitation } = await invite(ayesha, meridian, `refused.${who()}@example.com`, 'recruiter');
    await expect(as(who(), meridian, (ctx) => workspaces.reissueInvitationLink(ctx, invitation.id))).rejects.toThrow(
      ForbiddenError,
    );
    await expect(as(who(), meridian, (ctx) => workspaces.revokeInvitation(ctx, invitation.id))).rejects.toThrow(
      ForbiddenError,
    );
    await as(ayesha, meridian, (ctx) => workspaces.revokeInvitation(ctx, invitation.id));
  });
});

describe('Scenario: Another workspace is never listed', () => {
  it('Ayesha, who belongs to both, sees only the active workspace’s people and invitations', async () => {
    await invite(ayesha, other, 'only.other@example.com', 'recruiter');
    const here = await list(ayesha, meridian);
    expect(here.rows.map((r) => r.email)).not.toContain('zaid.recruiter@example.com');
    expect(here.rows.map((r) => r.email)).not.toContain('only.other@example.com');
    const there = await list(ayesha, other);
    expect(there.rows.map((r) => [r.email, r.role, r.kind])).toEqual([
      ['ayesha.perera@example.com', 'admin', 'member'],
      ['zaid.recruiter@example.com', 'recruiter', 'member'],
      ['only.other@example.com', 'recruiter', 'invitation'],
    ]);
  });

  // The second layer (ADR-005): with the repository filter out of the way, row-level security still hides the rest.
  it('row-level security hides the other workspace’s members and invitations from this one’s transaction', async () => {
    const seen = await withWorkspace(app, meridian, async (tx) => ({
      members: [...(await tx.execute<{ workspace_id: string }>(sql`select workspace_id from workspaces.member`))],
      invitations: [
        ...(await tx.execute<{ workspace_id: string }>(sql`select workspace_id from workspaces.invitation`)),
      ],
    }));
    expect(new Set([...seen.members, ...seen.invitations].map((r) => r.workspace_id))).toEqual(new Set([meridian]));
  });
});

describe('Scenario: The team list', () => {
  it('says what an invited hiring owner will see, who invited them, and when a member was last here', async () => {
    await invite(yara, meridian, 'jonas@example.com', 'hiring_owner');
    await identity.markActive(olivia);
    const data = await list(ayesha, meridian);
    const rows = await (await web()).withLastActive(data);
    const jonas = rows.find((r) => r.email === 'jonas@example.com');
    expect(jonas).toMatchObject({
      kind: 'invitation',
      role: 'hiring_owner',
      access: ['QA Automation Engineer'],
      status: 'invited',
      invited: { byYou: false, by: 'Yara R' },
    });
    expect(rows.find((r) => r.id === olivia)?.lastActive?.at).toBeInstanceOf(Date);
    expect(rows.find((r) => r.id === maya)?.lastActive).toBeNull();
    // An invitation is nobody's last visit.
    expect(jonas?.lastActive).toBeNull();
    // Yara sees the same invitation as her own.
    const hers = (await list(yara, meridian)).rows.find((r) => r.email === 'jonas@example.com');
    expect(hers?.invited).toMatchObject({ byYou: true });
  });
});

describe('Scenario: Invitations', () => {
  it('"Send again" for an ended link: a new link replaces it, the old one opens nothing, and the row reads as invited', async () => {
    // Invited by email, 8 days ago: the link ended.
    const sentAt = now;
    now = new Date(sentAt.getTime() - 8 * DAY);
    const first = await invite(ayesha, meridian, 'sofia@example.com', 'interviewer', true);
    now = sentAt;
    const before = (await list(ayesha, meridian)).rows.find((r) => r.id === first.invitation.id);
    expect(before?.status).toBe('expired');

    const again = await as(ayesha, meridian, (ctx) => workspaces.reissueInvitationLink(ctx, first.invitation.id));
    expect(again.token).not.toBe(first.token);
    // SAFETY: mutation check: `replaceInvitationToken` kept the old hash -> the old link still opened and this failed.
    expect(await workspaces.findInvitation(first.token)).toBeNull();
    expect((await workspaces.findInvitation(again.token))?.state).toBe('open');
    const after = (await list(ayesha, meridian)).rows.filter((r) => r.email === 'sofia@example.com');
    expect(after.map((r) => [r.id, r.status])).toEqual([[first.invitation.id, 'invited']]);
    expect(await audited(meridian, 'invitation.link_reissued')).toContainEqual({
      actor: ayesha,
      subject: first.invitation.id,
    });
  });

  it('"Take back": the link opens nothing, the row is gone, and it is audited with who did it', async () => {
    const { invitation, token } = await invite(ayesha, meridian, 'hana@example.com', 'recruiter');
    await as(yara, meridian, (ctx) => workspaces.revokeInvitation(ctx, invitation.id));
    expect((await workspaces.findInvitation(token))?.state).toBe('revoked');
    await expect(workspaces.acceptInvitation({ userId: zaid, email: 'hana@example.com' }, token)).rejects.toThrow();
    expect((await list(ayesha, meridian)).rows.map((r) => r.email)).not.toContain('hana@example.com');
    // SAFETY: mutation check: dropped the audit write from `revokeInvitation` -> this expectation failed.
    expect(await audited(meridian, 'invitation.revoked')).toContainEqual({ actor: yara, subject: invitation.id });
  });
});
