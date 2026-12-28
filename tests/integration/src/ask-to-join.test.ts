import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { createIdentity } from '@credalent/identity/composition';
import {
  ForbiddenError,
  WorkspaceError,
  type AssignableRole,
  type Role,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { workspacesOpenTo } from '../../../modules/workspaces/src/infrastructure/join.ts';

// AIV-P2-218 "Let colleagues with the company's email ask to join" on PostgreSQL, as the non-owner aivera_app role: the
// named read, both isolation layers, every refusal, concurrency and the 30 days, then the web app's own loaders and
// actions over the real modules. The places limit is feature-guards.test.ts. Synthetic cast only (personas.md).

const who = vi.hoisted(() => ({ userId: '' as string | null, users: null as unknown, now: new Date(0), db: '' }));
const web = vi.hoisted(() => new URL('../../../apps/web/src/', import.meta.url).pathname);
const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock('@credalent/observability', async (original) => ({
  ...(await original<object>()),
  log: {
    error: (...line: unknown[]) => logged.push(line),
    warn: (...line: unknown[]) => logged.push(line),
    info: () => {},
  },
}));
vi.mock('../../../apps/web/src/server/auth', () => ({
  getSessionUserId: async () => who.userId,
  sessionProof: async () => ({ mfaAt: Math.floor(Date.now() / 1000) }),
  getIdentity: () => who.users,
}));
vi.mock('../../../apps/web/src/server/clock', () => ({ clock: () => who.now }));
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../apps/web/node_modules/next/headers.js', () => ({ headers: async () => new Headers() }));
const stop = vi.hoisted(() => (what: string) => () => {
  throw new Error(`NEXT_${what}`);
});
vi.mock('../../../apps/web/node_modules/next/navigation.js', () => ({
  forbidden: () => {
    throw Object.assign(new Error('NEXT_403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  },
  unauthorized: stop('401'),
  notFound: stop('404'),
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));
const load = (path: string) => import(/* @vite-ignore */ join(web, path));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const ISSUER = 'https://tenant.credalent.example';
const DAY = 86_400_000;
const START = new Date('2026-12-27T10:00:00Z');
const JOB = '0190d4a2-0000-7000-9000-000000001970';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
type Person = { userId: string; email: string };
let ayesha: Person;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

let people = 0;
/** A new account, as a verified sign-in makes one. */
const person = async (domain = 'example.com', name = 'Hana Saleh'): Promise<Person> => {
  const email = `person${++people}@${domain}`;
  const user = await (who.users as ReturnType<typeof createIdentity>).upsertUserFromIdToken({
    issuer: ISSUER,
    subject: `s-${people}`,
    email,
    emailVerified: true,
    displayName: name,
  });
  return { userId: user.id, email: user.email };
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('PILOT_MODE', 'off');
  vi.stubEnv('DATABASE_URL', urlFor('aivera_app'));
  app = createDb(urlFor('aivera_app'), { max: 6 });
  who.now = START;
  who.users = createIdentity(app, { trustedIssuer: ISSUER });
  workspaces = createWorkspaces(
    app,
    createAudit(app, () => who.now),
    () => who.now,
  );
  ayesha = await person('example.com', 'Ayesha Perera');
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);
const addMember = (workspaceId: string, userId: string, role: Role, status = 'active') =>
  admin.execute(
    sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, ${status})`,
  );
/** A workspace with an admin of its own whose email is `domain`'s, and asking turned on unless `on` says not. */
const company = async (
  name: string,
  { domain = `${name.toLowerCase().replaceAll(' ', '-')}.example.com`, on = true } = {},
) => {
  const boss = await person(domain, 'Ayesha Perera');
  const { id } = await workspaces.createWorkspace({
    name,
    company: name,
    hiringFocus: 'several',
    synthetic: true,
    creatorUserId: boss.userId,
  });
  if (on) await as(boss.userId, id, (ctx) => workspaces.turnOnJoin(ctx, boss.email));
  return { id, boss, domain };
};
const memberOf = async (workspaceId: string, userId: string) =>
  (
    await admin.execute<{ role: string; status: string }>(
      sql`select role, status from workspaces.member where workspace_id = ${workspaceId} and user_id = ${userId}`,
    )
  )[0] ?? null;
const requests = async (workspaceId: string) => [
  ...(await admin.execute<{ id: string; user_id: string; status: string }>(
    sql`select id, user_id, status from workspaces.join_request where workspace_id = ${workspaceId} order by asked_at, id`,
  )),
];
const audited = async (workspaceId: string) => [
  ...(await admin.execute<{ action: string; actor: string; row: string }>(
    sql`select action, actor_id as actor, row_to_json(e)::text as row from audit.entry e where workspace_id = ${workspaceId} order by seq`,
  )),
];
const actions = async (workspaceId: string) => (await audited(workspaceId)).map((e) => e.action);
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error: unknown) =>
      error instanceof WorkspaceError ? error.code : error instanceof ForbiddenError ? '403' : error,
  );
const askedOf = async (workspaceId: string, asker: Person) => {
  await workspaces.askToJoin(asker, workspaceId);
  const [request] = (await requests(workspaceId)).filter((r) => r.user_id === asker.userId && r.status === 'open');
  if (!request) throw new Error('no request stored');
  return request.id;
};
/** A yes, with the address read from identity as the web app reads it. */
const accept = (
  ctx: WorkspaceContext,
  requestId: string,
  access: Parameters<WorkspacesContract['acceptJoinRequest']>[2],
) =>
  workspaces.acceptJoinRequest(
    ctx,
    requestId,
    access,
    async (userId) => (await (who.users as ReturnType<typeof createIdentity>).getUser(userId, ctx))?.email ?? null,
  );
const invite = (workspaceId: string, by: Person, email: string, role: AssignableRole = 'recruiter') =>
  as(by.userId, workspaceId, (ctx) =>
    workspaces.inviteMember(ctx, {
      email,
      role,
      title: null,
      jobIds: role === 'interviewer' ? [JOB] : [],
      clientIds: [],
    }),
  );
/** Until `n` of the app's connections wait for a person's turn. */
const waiting = async (n: number) =>
  expect(
    [
      ...(await admin.execute(
        sql`select 1 from pg_stat_activity where usename = 'aivera_app' and wait_event = 'advisory'`,
      )),
    ].length,
  ).toBe(n);
const RECRUITER = { role: 'recruiter', jobIds: [], clientIds: [] } as const;
const recruiter = () => ({ ...RECRUITER, jobIds: [], clientIds: [] });

describe('Scenario: Ask and say yes', () => {
  // SAFETY: mutation check: called store.activateMember in askToJoin after the insert (joining by asking) -> this test
  // failed at "not a member"
  it('a colleague asks, is not a member and sees it waiting; Ayesha says yes and they are a recruiter, audited last', async () => {
    const { id, boss, domain } = await company('Ask and yes');
    const hana = await person(domain);
    expect(await workspaces.joinOffers(hana)).toEqual([{ workspaceId: id, name: 'Ask and yes', waiting: false }]);

    const requestId = await askedOf(id, hana);
    expect(await memberOf(id, hana.userId)).toBeNull();
    expect(await workspaces.activeWorkspace(hana.userId)).toBeNull();
    expect(await workspaces.joinOffers(hana)).toEqual([{ workspaceId: id, name: 'Ask and yes', waiting: true }]);
    expect(await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).toEqual({
      domain,
      requests: [
        {
          id: requestId,
          userId: hana.userId,
          askedAt: START,
          expiresAt: new Date(START.getTime() + 30 * DAY),
          before: false,
        },
      ],
    });

    await as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter()));
    expect(await memberOf(id, hana.userId)).toEqual({ role: 'recruiter', status: 'active' });
    // Their next page opens the workspace.
    expect(await workspaces.activeWorkspace(hana.userId)).toBe(id);
    expect(await workspaces.joinOffers(hana)).toEqual([]);
    const entries = await audited(id);
    expect(entries.slice(-3).map((e) => [e.action, e.actor])).toEqual([
      ['join.turned_on', boss.userId],
      ['join_request.asked', hana.userId],
      ['join_request.accepted', boss.userId],
    ]);
  });

  it('a hiring owner is given their jobs with the yes, each grant audited before the answer', async () => {
    const { id, boss, domain } = await company('Yes with jobs');
    const maya = await person(domain);
    const requestId = await askedOf(id, maya);
    const yes = (jobIds: string[]) =>
      as(boss.userId, id, (ctx) => accept(ctx, requestId, { role: 'hiring_owner', jobIds, clientIds: [] }));
    expect(await refusal(yes([]))).toBe('jobs_required');
    expect(await memberOf(id, maya.userId)).toBeNull();
    await yes([JOB, JOB]);
    expect(await memberOf(id, maya.userId)).toEqual({ role: 'hiring_owner', status: 'active' });
    const grants = await as(boss.userId, id, (ctx) => workspaces.listJobGrants(ctx));
    expect(grants.map((g) => [g.userId, g.jobId])).toEqual([[maya.userId, JOB]]);
    expect((await actions(id)).slice(-2)).toEqual(['job_access.granted', 'join_request.accepted']);
  });

  it('the owner of a workspace that has one answers too, and someone removed before may be let in again', async () => {
    const { id, boss, domain } = await company('With an owner');
    await admin.execute(
      sql`update workspaces.member set role = 'owner' where workspace_id = ${id} and user_id = ${boss.userId}`,
    );
    const left = await person(domain);
    await addMember(id, left.userId, 'admin', 'removed');
    const requestId = await askedOf(id, left);
    await askedOf(id, await person(domain));
    // SAFETY: mutation check: `before` always false in getJoin -> this test failed (the admin was not told)
    expect(
      (await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests.map((r) => r.before).toSorted(),
    ).toEqual([false, true]);
    expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests.find((r) => r.before)?.userId).toBe(
      left.userId,
    );
    await as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter()));
    expect(await memberOf(id, left.userId)).toEqual({ role: 'recruiter', status: 'active' });
  });
});

describe('Scenario: No, or no answer', () => {
  it('"No": nobody joins, and they may ask again', async () => {
    const { id, boss, domain } = await company('Says no');
    const omar = await person(domain);
    const requestId = await askedOf(id, omar);
    await as(boss.userId, id, (ctx) => workspaces.declineJoinRequest(ctx, requestId));
    expect(await memberOf(id, omar.userId)).toBeNull();
    expect((await actions(id)).at(-1)).toBe('join_request.declined');
    expect((await workspaces.joinOffers(omar))[0]?.waiting).toBe(false);
    await askedOf(id, omar);
    expect((await requests(id)).map((r) => r.status).toSorted()).toEqual(['declined', 'open']);
  });

  // SAFETY: mutation check: dropped gt(expiresAt, at) from answerJoinRequest -> this test failed (the lapsed yes added them)
  it('after 30 days the request has lapsed: it is not listed, a yes or no is refused, and asking again renews it', async () => {
    const { id, boss, domain } = await company('Lapsed');
    const omar = await person(domain);
    const requestId = await askedOf(id, omar);
    const answer = (work: (ctx: WorkspaceContext) => Promise<void>) => refusal(as(boss.userId, id, work));
    try {
      who.now = new Date(START.getTime() + 30 * DAY - 1);
      expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests).toHaveLength(1);
      who.now = new Date(START.getTime() + 30 * DAY);
      expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests).toEqual([]);
      expect(await answer((ctx) => accept(ctx, requestId, recruiter()))).toBe('join_request_invalid');
      expect(await answer((ctx) => workspaces.declineJoinRequest(ctx, requestId))).toBe('join_request_invalid');
      expect(await memberOf(id, omar.userId)).toBeNull();
      expect((await workspaces.joinOffers(omar))[0]?.waiting).toBe(false);
      // The one open row takes the new dates, so the unique index never stops them.
      expect(await askedOf(id, omar)).toBe(requestId);
      expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests).toEqual([
        {
          id: requestId,
          userId: omar.userId,
          askedAt: who.now,
          expiresAt: new Date(START.getTime() + 60 * DAY),
          before: false,
        },
      ]);
    } finally {
      who.now = START;
    }
  });
});

describe('Scenario Outline: Refused, and nothing is stored', () => {
  it('an admin with a public email address turns it on', async () => {
    const { id, boss } = await company('Public address', { on: false });
    for (const email of ['ayesha@gmail.com', 'ayesha@yahoo.co.uk', ''])
      expect(await refusal(as(boss.userId, id, (ctx) => workspaces.turnOnJoin(ctx, email)))).toBe('join_public_domain');
    expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).domain).toBeNull();
    expect(await actions(id)).not.toContain('join.turned_on');
  });

  // SAFETY: mutation check: `openTo(domain)` read every workspace (dropped the domain filter from workspacesOpenTo and
  // the policy's condition), and `open` was made true -> this test failed (each outsider's request was stored)
  it('a person of another domain, a subdomain, a public provider or no email asks: one answer for all, as for a workspace that does not exist', async () => {
    const { id, domain } = await company('Other domain');
    const nowhere = '0190d4a2-0000-7000-8000-00000000dead';
    for (const email of [`x@sub.${domain}`, 'x@other.example.com', 'x@gmail.com', '', `x@evil-${domain}`]) {
      const asker = { userId: (await person()).userId, email };
      expect(await workspaces.joinOffers(asker)).toEqual([]);
      expect(await refusal(workspaces.askToJoin(asker, id))).toBe('join_not_offered');
      expect(await refusal(workspaces.askToJoin(asker, nowhere))).toBe('join_not_offered');
    }
    expect(await requests(id)).toEqual([]);
  });

  it('a workspace of the same domain that did not turn it on is never named, nor one that is not active', async () => {
    const quiet = await company('Quiet', { domain: 'shared.example.com', on: false });
    const loud = await company('Loud', { domain: 'shared.example.com' });
    const paused = await company('Suspended', { domain: 'shared.example.com' });
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${paused.id}`);
    const hana = await person('shared.example.com');
    expect((await workspaces.joinOffers(hana)).map((o) => o.name)).toEqual(['Loud']);
    for (const id of [quiet.id, paused.id])
      expect(await refusal(workspaces.askToJoin(hana, id))).toBe('join_not_offered');
    expect(await requests(quiet.id)).toEqual([]);
    expect(await requests(paused.id)).toEqual([]);
    expect(loud.id).not.toBe(quiet.id);
  });

  // SAFETY: mutation check: removed `await authorize(ctx, 'member.invite')` from each join use case -> every row failed
  it.each<[string, AssignableRole]>([
    ['a recruiter', 'recruiter'],
    ['a hiring owner', 'hiring_owner'],
    ['an interviewer', 'interviewer'],
  ])('%s turns it on or off, reads the requests or answers one', async (_who, role) => {
    const { id, domain } = await company(`Refused ${role}`);
    const member = await person(domain);
    await addMember(id, member.userId, role);
    const requestId = await askedOf(id, await person(domain));
    const before = await actions(id);
    const tries: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
      (ctx) => workspaces.turnOnJoin(ctx, member.email),
      (ctx) => workspaces.turnOffJoin(ctx),
      (ctx) => workspaces.getJoin(ctx),
      (ctx) => accept(ctx, requestId, recruiter()),
      (ctx) => workspaces.declineJoinRequest(ctx, requestId),
    ];
    for (const work of tries) expect(await refusal(as(member.userId, id, work))).toBe('403');
    expect((await requests(id)).map((r) => r.status)).toEqual(['open']);
    expect(await actions(id)).toEqual(before);
  });

  it('a second open request; and of two sent at the same moment one is stored', async () => {
    const { id, domain } = await company('Twice');
    const hana = await person(domain);
    await askedOf(id, hana);
    expect(await refusal(workspaces.askToJoin(hana, id))).toBe('join_already_asked');
    const omar = await person(domain);
    const both = await Promise.all([1, 2, 3].map(() => refusal(workspaces.askToJoin(omar, id))));
    expect(both.toSorted()).toEqual(['done', 'join_already_asked', 'join_already_asked']);
    expect(await requests(id)).toHaveLength(2);
    expect((await actions(id)).filter((a) => a === 'join_request.asked')).toHaveLength(2);
  });

  // SAFETY: mutation check: dropped index join_request_one_open -> this test failed (the second insert succeeded)
  it('the database refuses a second open request of one person', async () => {
    const { id } = await company('One open');
    const insert = () =>
      withWorkspace(app, id, (tx) =>
        tx.execute(sql`insert into workspaces.join_request (id, workspace_id, user_id, asked_at, expires_at)
          values (gen_random_uuid(), ${id}, ${ayesha.userId}, now(), now())`),
      );
    await insert();
    await expect(insert()).rejects.toThrow();
  });

  // SAFETY: mutation check: removed the role check from acceptJoinRequest -> this test failed (an owner was added)
  it('nobody is added as the owner', async () => {
    const { id, boss, domain } = await company('Never an owner');
    const hana = await person(domain);
    const requestId = await askedOf(id, hana);
    const owner = { role: 'owner', jobIds: [], clientIds: [] } as const;
    expect(
      await refusal(as(boss.userId, id, (ctx) => accept(ctx, requestId, { ...owner, jobIds: [], clientIds: [] }))),
    ).toBe('403');
    expect(await memberOf(id, hana.userId)).toBeNull();
  });

  // SAFETY: mutation check: dropped `onTeam(member)` from joinOffers and askToJoin, and the already_member check from
  // acceptJoinRequest -> this test failed (the paused person was offered it, then active again)
  it('a paused person is on the team: never offered it, cannot ask, and a yes never brings them back', async () => {
    const { id, boss, domain } = await company('Paused');
    const olivia = await person(domain);
    const requestId = await askedOf(id, olivia);
    await addMember(id, olivia.userId, 'recruiter', 'paused');
    expect(await workspaces.joinOffers(olivia)).toEqual([]);
    expect(await refusal(workspaces.askToJoin(olivia, id))).toBe('join_not_offered');
    expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests).toEqual([]);
    const asAdmin = { role: 'admin', jobIds: [], clientIds: [] } as const;
    expect(
      await refusal(as(boss.userId, id, (ctx) => accept(ctx, requestId, { ...asAdmin, jobIds: [], clientIds: [] }))),
    ).toBe('already_member');
    expect(await memberOf(id, olivia.userId)).toEqual({ role: 'recruiter', status: 'paused' });
    // The refusal rolled the answer back with it.
    expect((await requests(id)).map((r) => r.status)).toEqual(['open']);
  });

  it('a request answered already, or an unknown one', async () => {
    const { id, boss, domain } = await company('Answered');
    const requestId = await askedOf(id, await person(domain));
    const yes = () => refusal(as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter())));
    expect((await Promise.all([yes(), yes()])).filter((answer) => answer === 'done')).toHaveLength(1);
    expect(await yes()).toBe('join_request_invalid');
    expect((await actions(id)).filter((a) => a === 'join_request.accepted')).toHaveLength(1);
  });
});

describe('A request and another way in', () => {
  // SAFETY: mutation check: removed endJoinRequests from acceptInvitation and removeMember -> this test failed (the old
  // request was listed again, and a yes let the removed person back in)
  it('joining by an invitation ends their request, so it is gone when they are removed later', async () => {
    const { id, boss, domain } = await company('Joined by invitation');
    const hana = await person(domain);
    const requestId = await askedOf(id, hana);
    const { token } = await invite(id, boss, hana.email);
    await workspaces.acceptInvitation(hana, token);
    expect((await requests(id)).map((r) => r.status)).toEqual(['ended']);
    expect((await actions(id)).slice(-2)).toEqual(['join_request.ended', 'invitation.accepted']);
    await as(boss.userId, id, (ctx) => workspaces.removeMember(ctx, hana.userId));
    expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests).toEqual([]);
    expect(await refusal(as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter())))).toBe(
      'join_request_invalid',
    );
    expect((await memberOf(id, hana.userId))?.status).toBe('removed');
  });

  // SAFETY: mutation check: removed endJoinRequests from removeMember -> this test failed (the request was still open)
  it('removing someone ends a request of theirs that is still open, audited before the removal', async () => {
    const { id, boss, domain } = await company('Removed with a request');
    const omar = await person(domain);
    await askedOf(id, omar);
    // Added without an invitation, as the demo seed adds people.
    await addMember(id, omar.userId, 'recruiter');
    await as(boss.userId, id, (ctx) => workspaces.removeMember(ctx, omar.userId));
    expect((await requests(id)).map((r) => r.status)).toEqual(['ended']);
    expect((await actions(id)).slice(-2)).toEqual(['join_request.ended', 'member.removed']);
  });

  // SAFETY: mutation check: skipped the closeInvitation loop in acceptJoinRequest -> this test failed (two places used)
  it('a yes takes back their own open invitation here, audited, so they hold one place; nobody else’s', async () => {
    const { id, boss, domain } = await company('Invited and asked');
    const hana = await person(domain);
    const requestId = await askedOf(id, hana);
    const mine = await invite(id, boss, hana.email.toUpperCase());
    await invite(id, boss, 'someone.else@example.com');
    const other = await company('Also invited her');
    await invite(other.id, other.boss, hana.email);
    await as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter()));
    // Another workspace's invitation to her is not this one's to take back.
    expect(
      (await as(other.boss.userId, other.id, (ctx) => workspaces.listInvitations(ctx))).map((i) => i.email),
    ).toEqual([hana.email]);
    // Ayesha, Hana and the other invitation.
    expect(await as(boss.userId, id, (ctx) => workspaces.seatsUsed(ctx))).toBe(3);
    const open = await as(boss.userId, id, (ctx) => workspaces.listInvitations(ctx));
    expect(open.map((i) => i.email)).toEqual(['someone.else@example.com']);
    expect((await actions(id)).slice(-2)).toEqual(['invitation.revoked', 'join_request.accepted']);
    expect(await refusal(workspaces.acceptInvitation(hana, mine.token))).toBe('invitation_invalid');
  });

  // SAFETY: mutation check: skipped the addGroupMember loop in acceptJoinRequest -> this test failed (in no group)
  it('a yes keeps the group they were invited into, so they never join seeing every job (AIV-P2-216)', async () => {
    const { id, boss, domain } = await company('Invited into a group');
    const hana = await person(domain);
    const requestId = await askedOf(id, hana);
    const group = await as(boss.userId, id, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Banking', leaderUserId: boss.userId }),
    );
    await as(boss.userId, id, (ctx) =>
      workspaces.inviteMember(ctx, {
        email: hana.email,
        role: 'recruiter',
        title: null,
        jobIds: [],
        clientIds: [],
        groupId: group.id,
      }),
    );
    await as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter()));
    expect((await as(boss.userId, id, (ctx) => workspaces.listGroups(ctx)))[0]?.memberUserIds).toContain(hana.userId);
    expect((await actions(id)).slice(-3)).toEqual([
      'group.member_added',
      'invitation.revoked',
      'join_request.accepted',
    ]);
  });

  // SAFETY: mutation check: removed lockPerson from acceptJoinRequest -> both rows of this test failed (the yes did not
  // wait, so it and the acceptance both ran on "not a member")
  it.each<['yes' | 'invitation']>([['yes'], ['invitation']])(
    'of a yes and an accepted invitation at the same moment, with the %s first in line, one decides the role',
    async (first) => {
      const { id, boss, domain } = await company(`Same moment ${first}`);
      const hana = await person(domain);
      const requestId = await askedOf(id, hana);
      const { token } = await invite(id, boss, hana.email, 'interviewer');
      const yes = () => refusal(as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter())));
      const joining = () => refusal(workspaces.acceptInvitation(hana, token));
      const order = first === 'yes' ? [yes, joining] : [joining, yes];
      const results: Promise<unknown>[] = [];
      // The lock both take is held here until both wait for it, in this order.
      await app.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`workspaces.person:${id}:${hana.userId}`}, 0))`,
        );
        for (const [n, run] of order.entries()) {
          results.push(run());
          await vi.waitFor(() => waiting(n + 1), { timeout: 10_000, interval: 50 });
        }
      });
      const [won, lost] = await Promise.all(results);
      expect(won).toBe('done');
      // The yes takes the invitation back; the acceptance makes them a member before the yes looks again.
      expect(lost).toBe(first === 'yes' ? 'invitation_invalid' : 'already_member');
      expect(await memberOf(id, hana.userId)).toEqual({
        role: first === 'yes' ? 'recruiter' : 'interviewer',
        status: 'active',
      });
      const grants = await as(boss.userId, id, (ctx) => workspaces.listJobGrants(ctx));
      expect(grants).toHaveLength(first === 'yes' ? 0 : 1);
    },
  );
});

describe('Scenario: Turned off', () => {
  // The opted-in filter: a workspace is found only through its join_domain row, which turning off deletes.
  // SAFETY: mutation check: deleteJoinDomain answered true and kept the row -> this test failed (still offered)
  it('the offer is gone, every open request ends with its own entry, and a yes after that is refused', async () => {
    const { id, boss, domain } = await company('Turned off');
    const [hana, omar] = [await person(domain), await person(domain)];
    const requestId = await askedOf(id, hana);
    await askedOf(id, omar);
    await as(boss.userId, id, (ctx) => workspaces.turnOffJoin(ctx));
    expect(await workspaces.joinOffers(hana)).toEqual([]);
    expect(await refusal(workspaces.askToJoin(hana, id))).toBe('join_not_offered');
    expect((await requests(id)).map((r) => r.status)).toEqual(['ended', 'ended']);
    expect((await actions(id)).slice(-3)).toEqual(['join_request.ended', 'join_request.ended', 'join.turned_off']);
    expect(await refusal(as(boss.userId, id, (ctx) => accept(ctx, requestId, recruiter())))).toBe(
      'join_request_invalid',
    );
    expect(await memberOf(id, hana.userId)).toBeNull();
    // Off already, then on twice: one entry for each change that was one.
    await as(boss.userId, id, (ctx) => workspaces.turnOffJoin(ctx));
    await as(boss.userId, id, (ctx) => workspaces.turnOnJoin(ctx, boss.email));
    await as(boss.userId, id, (ctx) => workspaces.turnOnJoin(ctx, boss.email));
    expect((await actions(id)).slice(-2)).toEqual(['join.turned_off', 'join.turned_on']);
  });

  it('ends only the requests that still wait: a lapsed one has ended by itself and gets no entry', async () => {
    const { id, boss, domain } = await company('Turned off with a lapsed one');
    const [omar, hana] = [await person(domain), await person(domain)];
    await askedOf(id, omar);
    try {
      who.now = new Date(START.getTime() + 30 * DAY);
      await askedOf(id, hana);
      expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).requests).toHaveLength(1);
      await as(boss.userId, id, (ctx) => workspaces.turnOffJoin(ctx));
      expect((await actions(id)).filter((a) => a === 'join_request.ended')).toHaveLength(1);
      expect((await requests(id)).map((r) => [r.user_id, r.status])).toEqual([
        [omar.userId, 'open'],
        [hana.userId, 'ended'],
      ]);
    } finally {
      who.now = START;
    }
  });

  // SAFETY: mutation check: `open` made true in askToJoin (the domain not asked again under the lock) -> this test failed
  // (the request was stored after asking was turned off)
  it('an ask that waited behind the turning off is refused, not stored', async () => {
    const { id, domain } = await company('Turned off meanwhile');
    const hana = await person(domain);
    let asked: Promise<unknown> | undefined;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`delete from workspaces.join_domain where workspace_id = ${id}`);
      asked = refusal(workspaces.askToJoin(hana, id));
      await vi.waitFor(
        async () =>
          expect(
            [
              ...(await tx.execute(
                sql`select 1 from pg_stat_activity where usename = 'aivera_app' and wait_event_type = 'Lock'`,
              )),
            ].length,
          ).toBe(1),
        { timeout: 10_000, interval: 50 },
      );
    });
    expect(await asked).toBe('join_not_offered');
    expect(await requests(id)).toEqual([]);
  });
});

describe('Scenario: Another workspace', () => {
  it("another workspace's admin cannot see, accept or decline the request", async () => {
    const here = await company('Here');
    const there = await company('There');
    const requestId = await askedOf(here.id, await person(here.domain));
    const theirs = (work: (ctx: WorkspaceContext) => Promise<unknown>) =>
      refusal(as(there.boss.userId, there.id, work));
    expect((await as(there.boss.userId, there.id, (ctx) => workspaces.getJoin(ctx))).requests).toEqual([]);
    expect(await theirs((ctx) => accept(ctx, requestId, recruiter()))).toBe('join_request_invalid');
    expect(await theirs((ctx) => workspaces.declineJoinRequest(ctx, requestId))).toBe('join_request_invalid');
    expect((await requests(here.id)).map((r) => r.status)).toEqual(['open']);
  });

  // SAFETY: mutation check: replaced join_domain_tenant_isolation and join_request_tenant_isolation with USING (true) ->
  // this test failed (saw the other workspace's rows, and updated them)
  it('with no repository filter, row-level security shows and changes only this workspace’s rows', async () => {
    const here = await company('Isolated here');
    const there = await company('Isolated there');
    for (const { id, domain } of [here, there]) await askedOf(id, await person(domain));
    const seen = await withWorkspace(app, here.id, async (tx) => ({
      domains: [...(await tx.execute<{ workspace_id: string }>(sql`select workspace_id from workspaces.join_domain`))],
      requests: [
        ...(await tx.execute<{ workspace_id: string }>(sql`select workspace_id from workspaces.join_request`)),
      ],
      changed: [
        ...(await tx.execute(
          sql`update workspaces.join_request set expires_at = now() where workspace_id = ${there.id} returning 1`,
        )),
      ],
    }));
    expect(seen).toEqual({
      domains: [{ workspace_id: here.id }],
      requests: [{ workspace_id: here.id }],
      changed: [],
    });
    // With no workspace open, neither table shows a row.
    expect([...(await app.execute(sql`select 1 from workspaces.join_domain`))]).toEqual([]);
    expect([...(await app.execute(sql`select 1 from workspaces.join_request`))]).toEqual([]);
  });
});

const underDomain = <T>(domain: string, work: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>) =>
  app.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.join_domain', ${domain}, true)`);
    return work(tx);
  });

describe('The named read (ADR-005 point 4)', () => {
  // SAFETY: mutation check: replaced policy join_domain_own_read with USING (true) -> this test failed (saw every domain)
  it('shows only the rows of the domain named, with no repository filter, and nothing else of the workspace', async () => {
    const one = await company('Named one');
    await company('Named two');
    const seen = await underDomain(one.domain, async (tx) => ({
      domains: [...(await tx.execute(sql`select workspace_id, domain from workspaces.join_domain`))],
      others: [
        ...(await tx.execute(sql`select 1 from workspaces.workspace`)),
        ...(await tx.execute(sql`select 1 from workspaces.member`)),
        ...(await tx.execute(sql`select 1 from workspaces.join_request`)),
      ],
      // Read-only: the row of a workspace that is not open cannot be changed or taken away.
      written: [...(await tx.execute(sql`delete from workspaces.join_domain returning 1`))],
    }));
    expect(seen).toEqual({ domains: [{ workspace_id: one.id, domain: one.domain }], others: [], written: [] });
  });

  it('is refused inside a workspace transaction, answers ids only, and leaves the setting empty', async () => {
    const { id, domain } = await company('Named guard');
    await expect(withWorkspace(app, id, (tx) => workspacesOpenTo(tx, domain))).rejects.toThrow(
      'workspacesOpenTo needs a transaction with no workspace open',
    );
    await app.transaction(async (tx) => {
      expect(await workspacesOpenTo(tx, domain)).toEqual([id]);
      expect([...(await tx.execute(sql`select 1 from workspaces.join_domain`))]).toEqual([]);
    });
  });
});

describe('Scenario: No personal data leaks', () => {
  it('no audit value holds the domain, an email or a name', async () => {
    const { id, boss, domain } = await company('No leak');
    const hana = await person(domain, 'Hana Saleh');
    await as(boss.userId, id, async (ctx) => accept(ctx, await askedOf(id, hana), recruiter()));
    const omar = await person(domain, 'Omar Haddad');
    const second = await askedOf(id, omar);
    await as(boss.userId, id, (ctx) => workspaces.declineJoinRequest(ctx, second));
    await askedOf(id, omar);
    await as(boss.userId, id, (ctx) => workspaces.turnOffJoin(ctx));
    const rows = (await audited(id)).map((e) => e.row).join('\n');
    expect(rows).toContain('join_request.accepted');
    expect(rows).not.toMatch(/example\.com|Hana|Saleh|Omar|Haddad|@/);
  });

  it('a synthetic workspace is purged with its requests', async () => {
    const { id, boss, domain } = await company('Purged');
    await askedOf(id, await person(domain));
    await as(boss.userId, id, (ctx) => workspaces.purgeSyntheticWorkspace(ctx));
    expect(await requests(id)).toEqual([]);
  });
});

const ask = async (userId: string | null, workspaceId: string) => {
  who.userId = userId;
  const { askToJoin } = (await load('features/members/services/askToJoin.ts')) as {
    askToJoin(input: { workspaceId: string }): Promise<{ error: string | null }>;
  };
  return askToJoin({ workspaceId });
};
const send = async (userId: string, name: 'switchJoin' | 'answerJoin', input: object) => {
  who.userId = userId;
  const loaded = (await load('features/members/services/joinRequests.ts')) as Record<
    string,
    (input: object) => Promise<unknown>
  >;
  return loaded[name]?.(input);
};

describe('the web app’s own actions', () => {
  // SAFETY: mutation check: `turnOnJoin(ctx, user?.email ?? '')` took a domain posted with the switch -> refused by the
  // strict schema; made the schema loose and read it -> this test failed (evil.example.com was stored)
  it('"Turn on" uses the admin’s own stored email; a posted domain is refused; a public address says so', async () => {
    const { id, boss, domain } = await company('Web on', { on: false });
    expect(await send(boss.userId, 'switchJoin', { on: true, domain: 'evil.example.com' })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(await send(boss.userId, 'switchJoin', { on: true })).toEqual({ ok: true });
    expect((await as(boss.userId, id, (ctx) => workspaces.getJoin(ctx))).domain).toBe(domain);
    const gmail = await company('Web public', { domain: 'gmail.com', on: false });
    expect(await send(gmail.boss.userId, 'switchJoin', { on: true })).toEqual({ ok: false, error: 'publicEmail' });
  });

  it('a colleague asks; a recruiter is sent to the 403 page; the admin sees them by name and says yes', async () => {
    const { id, boss, domain } = await company('Web yes');
    const hana = await person(domain);
    const olivia = await person(domain, 'Olivia Thompson');
    await addMember(id, olivia.userId, 'recruiter');
    expect(await ask(hana.userId, id)).toEqual({ error: null });
    // Asked already: the page read again says it is waiting, which is no error.
    expect(await ask(hana.userId, id)).toEqual({ error: null });
    expect(await requests(id)).toHaveLength(1);

    const { loadJoin } = (await load('features/members/services/loadJoin.ts')) as {
      loadJoin(ctx: WorkspaceContext): Promise<{ on: boolean; domain: string; requests: { id: string }[] }>;
    };
    await expect(as(olivia.userId, id, loadJoin)).rejects.toBeInstanceOf(ForbiddenError);
    const facts = await as(boss.userId, id, loadJoin);
    expect(facts).toMatchObject({
      on: true,
      domain,
      requests: [{ name: 'Hana Saleh', email: hana.email, label: 'Hana Saleh', asked: { day: 'today' } }],
    });
    const yes = { answer: 'yes', requestId: facts.requests[0]?.id, role: 'recruiter', jobIds: [], clientIds: [] };
    await expect(send(olivia.userId, 'answerJoin', yes)).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(await send(boss.userId, 'answerJoin', { ...yes, role: 'owner' })).toMatchObject({ ok: false });
    expect(await send(boss.userId, 'answerJoin', { ...yes, role: 'interviewer', jobIds: [JOB] })).toEqual({
      ok: false,
      error: 'jobsRequired',
    });
    expect(await memberOf(id, hana.userId)).toBeNull();
    expect(await send(boss.userId, 'answerJoin', yes)).toEqual({ ok: true });
    expect(await memberOf(id, hana.userId)).toEqual({ role: 'recruiter', status: 'active' });
    expect(await send(boss.userId, 'answerJoin', yes)).toEqual({ ok: false, error: 'gone' });
    // Someone with a workspace asks nobody.
    await expect(ask(hana.userId, id)).rejects.toThrow('NEXT_REDIRECT');
  });

  // "No hint to outsiders": the same answer, and nothing logged that names a domain or a person.
  it('an outsider gets one answer for a workspace that exists and one that does not; the sixth ask in an hour is refused', async () => {
    const { id } = await company('Web outsider');
    const stranger = await person('other.example.com');
    logged.length = 0;
    const nowhere = '0190d4a2-0000-7000-8000-00000000dead';
    for (const target of [id, nowhere, id, nowhere, id])
      expect(await ask(stranger.userId, target)).toEqual({ error: 'failed' });
    expect(await ask(stranger.userId, id)).toEqual({ error: 'tooMany' });
    expect(await requests(id)).toEqual([]);
    expect(JSON.stringify(logged)).not.toMatch(/example\.com|Hana/);
    expect(logged).toEqual([]);
    const { loadJoinOffers } = (await load('features/members/services/loadJoinOffers.ts')) as {
      loadJoinOffers(user: { id: string; email: string }): Promise<unknown[]>;
    };
    expect(await loadJoinOffers({ id: stranger.userId, email: stranger.email })).toEqual([]);
  });

  it('with no session nothing is asked', async () => {
    const { id } = await company('Web signed out');
    await expect(ask(null, id)).rejects.toThrow('NEXT_REDIRECT;/sign-in');
    expect(await requests(id)).toEqual([]);
  });
});
