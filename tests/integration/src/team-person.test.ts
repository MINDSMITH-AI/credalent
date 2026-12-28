import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db, type Tx } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import type { IdentityContract } from '@credalent/identity';
import { createIdentity, createOAuth } from '@credalent/identity/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createNotifications, createReminderQueue } from '@credalent/notifications/composition';
import { ForbiddenError, WorkspaceError, type Role, type WorkspacesContract } from '@credalent/workspaces';
import {
  activeMemberAsSystem,
  canInterviewAsSystem,
  channelContextAsSystem,
  createWorkspaceDirectory,
  createWorkspaces,
  membersByRoleAsSystem,
  recruitersAsSystem,
  recruitsAsSystem,
} from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, untilLockWait, whileHeld } from './lockWait.ts';

// AIV-P2-212 and AIV-P2-213 on PostgreSQL, as the non-owner aivera_app role: one person's page and its changes, and
// handing over their work before removing them, through the web app's own actions and loader over the real modules. Only
// the session and Next's request are stood in for. Synthetic cast only (personas.md).
const who = vi.hoisted(() => ({ userId: '', users: null as unknown }));
const web = vi.hoisted(() => new URL('../../../apps/web/src/', import.meta.url).pathname);
vi.mock('../../../apps/web/src/server/auth', () => ({
  getSessionUserId: async () => who.userId,
  sessionProof: async () => ({ mfaAt: Math.floor(Date.now() / 1000) }),
  getIdentity: () => who.users,
}));
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../apps/web/node_modules/next/headers.js', () => ({ headers: async () => new Headers() }));
const stop = vi.hoisted(() => (what: string) => (to?: string) => {
  throw Object.assign(new Error(`NEXT_${what} ${to ?? ''}`), {
    ...(what === '403' && { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
  });
});
vi.mock('../../../apps/web/node_modules/next/navigation.js', () => ({
  forbidden: stop('403'),
  unauthorized: stop('401'),
  notFound: stop('404'),
  redirect: stop('REDIRECT'),
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const ISSUER = 'https://tenant.credalent.example';
const encryptionKey = randomBytes(32).toString('base64');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let identity: IdentityContract;
let workspaces: WorkspacesContract;
const PEOPLE = ['ayesha', 'yara', 'olivia', 'karim', 'maya', 'jonas', 'dana', 'zaid'] as const;
const id = {} as Record<(typeof PEOPLE)[number], string>;
/**
 * A fresh company each test, still without an owner (ADR-029 point 10: one made before the owner role): Ayesha and Yara
 * its admins, unless a test makes one the owner.
 */
let ws = '';
let qa = '';
let vp = '';
/** Zaid's own company, where Olivia works too. */
let other = '';

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
// This package does not typecheck apps/web: its files are loaded by path once the environment is set.
const load = (path: string) => import(/* @vite-ignore */ join(web, path));
type Give = { kind: string; id: string; to: string };
type Answer = { ok: boolean; error?: string; left?: { kind: string; label: string }[] };
const remove = async (as: string, userId: string, give: Give[] = []): Promise<Answer> => {
  who.userId = as;
  return (await load('features/members/services/personActions.ts')).removeFromTeam({ userId, give });
};
const signOut = async (as: string, userId: string): Promise<{ ok: boolean }> => {
  who.userId = as;
  return (await load('features/members/services/personActions.ts')).signOutPerson({ userId });
};
const access = async (as: string, userId: string, intent: 'pause' | 'resume'): Promise<Answer> => {
  who.userId = as;
  return (await load('features/members/services/personActions.ts')).pausePerson({ userId, intent });
};
const manage = async (as: string, fields: Record<string, string | string[]>) => {
  who.userId = as;
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) for (const each of [value].flat()) form.append(key, each);
  return (await load('features/members/services/memberActions.ts')).manageMember(
    { error: null, done: 0, link: null },
    form,
  ) as Promise<{ error: string | null; done: number }>;
};
type Person = {
  status: string;
  jobIds: string[];
  askedToOwn: boolean;
  work: {
    kind: string;
    items: { id: string; label: string }[];
    choices: { value: string; label: string }[];
  }[];
  lately: { action: string }[];
};
const page = async (as: string, userId: string, workspaceId = ws): Promise<Person | null> => {
  const { loadPerson } = await load('features/members/services/loadPerson.ts');
  return workspaces.withWorkspace({ userId: as, secondFactor: true }, workspaceId, (ctx) => loadPerson(ctx, userId));
};
const NO_ACCESS = /NEXT_REDIRECT \/no-access/;

const rows = async <T extends Record<string, unknown>>(query: SQL) =>
  [...(await admin.execute<T>(query))].map((row) => ({ ...row }));
const addMember = (workspaceId: string, userId: string, role: Role, status = 'active') =>
  admin.execute(
    sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, ${status})`,
  );
const setStatus = (userId: string, status: string) =>
  admin.execute(
    sql`update workspaces.member set status = ${status} where workspace_id = ${ws} and user_id = ${userId}`,
  );
const makeOwner = (userId: string) =>
  admin.execute(sql`update workspaces.member set role = 'owner' where workspace_id = ${ws} and user_id = ${userId}`);
const memberOf = async (userId: string, workspaceId = ws) =>
  (
    await rows<{ role: string; status: string }>(
      sql`select role, status from workspaces.member where workspace_id = ${workspaceId} and user_id = ${userId}`,
    )
  )[0];
const grantsOf = async (userId: string) =>
  (
    await rows<{ job_id: string }>(
      sql`select job_id from workspaces.job_grant where workspace_id = ${ws} and user_id = ${userId}`,
    )
  ).map((g) => g.job_id);
const audited = (workspaceId = ws) =>
  rows<{ action: string; actor: string; subject: string; after: unknown }>(
    sql`select action, actor_id as actor, subject_id as subject, after from audit.entry
      where workspace_id = ${workspaceId} order by seq`,
  );
/** Everything a hand-over or a removal writes, to prove that a refused one wrote nothing. */
const state = async () => ({
  members: await rows(
    sql`select user_id, role, status from workspaces.member where workspace_id = ${ws} order by user_id`,
  ),
  groups: await rows(
    sql`select group_id, user_id from workspaces.work_group_member where workspace_id = ${ws} order by group_id, user_id`,
  ),
  grants: await rows(
    sql`select user_id, job_id from workspaces.job_grant where workspace_id = ${ws} order by user_id, job_id`,
  ),
  jobs: await rows(sql`select id, hiring_owner_user_id from jobs.job where workspace_id = ${ws} order by id`),
  interviews: await rows(
    sql`select id, interviewer_user_id from interviews.interview where workspace_id = ${ws} order by id`,
  ),
  offers: await rows(
    sql`select id, interviewer_user_id from interviews.time_offers where workspace_id = ${ws} order by id`,
  ),
  requests: await rows(sql`select id, requested_by from evidence.request where workspace_id = ${ws} order by id`),
  support: await rows(sql`select id, asker_user_id from support.request where workspace_id = ${ws} order by id`),
  audit: (await audited()).length,
});

const person = async (name: string) => {
  const personId = uuidv7();
  await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic, created_at)
    values (${personId}, ${ws}, ${name}, '{}', '{}', true, now())`);
  return personId;
};
const interview = async (
  jobId: string,
  interviewer: string,
  {
    candidate,
    application = uuidv7(),
    at = null as Date | null,
    status = at ? 'scheduled' : 'to_schedule',
  }: {
    candidate: string;
    application?: string;
    at?: Date | null;
    status?: string;
  },
) => {
  const interviewId = uuidv7();
  await admin.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id, round,
      interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
    values (${interviewId}, ${ws}, ${application}, ${jobId}, ${candidate}, 1, ${interviewer},
      ${at?.toISOString() ?? null}, ${status}, ${uuidv7()}, '{}', ${id.ayesha}, now())`);
  return interviewId;
};
const request = async (jobId: string, by: string, candidate: string, status = 'sent') => {
  const requestId = uuidv7();
  await admin.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by, status, sent_at, created_at)
    values (${requestId}, ${ws}, ${candidate}, ${jobId}, ${by}, ${status}, ${status === 'draft' ? null : sql`now()`}, now())`);
  return requestId;
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('DATABASE_URL', urlFor('aivera_app'));
  // Email leaves here, so the new interviewer's is queued; nothing sends it.
  vi.stubEnv('AUTH_URL', 'http://localhost:3000');
  vi.stubEnv('NOTIFICATIONS_ENCRYPTION_KEY', encryptionKey);
  vi.stubEnv('OUTBOUND', 'on');
  app = createDb(urlFor('aivera_app'), { max: 4 });
  workspaces = createWorkspaces(app, createAudit(app));
  identity = createIdentity(app, { trustedIssuer: ISSUER });
  who.users = identity;
  for (const name of PEOPLE)
    id[name] = (
      await identity.upsertUserFromIdToken({
        issuer: ISSUER,
        subject: name,
        email: `${name}@example.com`,
        emailVerified: true,
        displayName: `${name} synthetic`,
      })
    ).id;
  other = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: id.zaid,
    })
  ).id;
  await addMember(other, id.olivia, 'recruiter');
});

beforeEach(async () => {
  ws = (
    await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: id.ayesha,
    })
  ).id;
  await admin.execute(sql`update workspaces.member set role = 'admin' where workspace_id = ${ws} and role = 'owner'`);
  await addMember(ws, id.yara, 'admin');
  await addMember(ws, id.olivia, 'recruiter');
  await addMember(ws, id.karim, 'recruiter');
  await addMember(ws, id.maya, 'hiring_owner');
  await addMember(ws, id.jonas, 'hiring_owner');
  await addMember(ws, id.dana, 'interviewer');
  await admin.execute(sql`insert into workspaces.active_workspace (user_id, workspace_id)
    select user_id, workspace_id from workspaces.member where workspace_id = ${ws}
    on conflict (user_id) do update set workspace_id = excluded.workspace_id`);
  const jobs = createJobs(workspaces, createAudit(app));
  const job = (title: string) =>
    workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      jobs.createJob(ctx, { title, jobType: 'software_engineering', description: 'Synthetic.', synthetic: true }),
    );
  qa = (await job('QA Automation Engineer')).id;
  vp = (await job('VP of Product')).id;
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const system = <T>(work: (tx: Tx) => Promise<T>, workspaceId = ws) => withWorkspace(app, workspaceId, work);

/** Olivia's Claude connection, bound to `ws`: what the MCP endpoint answers `whoami` with. */
const connect = async () => {
  await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
    workspaces.setConnector(ctx, { enabled: true, reason: 'Pilot recruiters asked for it' }),
  );
  const oauth = createOAuth(app);
  const verifier = 'v'.repeat(43);
  const client = {
    client_id: 'https://claude.ai/oauth/client-metadata.json',
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  };
  const { code } = await oauth.issueCode(
    id.olivia,
    {
      ...client,
      response_type: 'code',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: 'http://localhost:3000/api/mcp',
      clientName: 'Claude',
    },
    { workspaceId: ws, scope: 'read' },
  );
  const { accessToken } = await oauth.exchangeCode({
    ...client,
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
  });
  const { POST } = await load('app/api/mcp/route.ts');
  return async (): Promise<{ status: number; result: { isError?: boolean; content: { text: string }[] } }> => {
    const answer: Response = await POST(
      new Request('http://localhost:3000/api/mcp', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'list_jobs', arguments: {} },
        }),
      }),
    );
    return { status: answer.status, result: ((await answer.json()) as { result: never }).result };
  };
};

describe('Scenario: Pause and resume', () => {
  // Through the app's own entry points. Olivia's connection is bound to this workspace and she works in another too, so
  // only the pause stops her; Karim works here alone, so no other workspace answers his API request.
  // SAFETY: mutation check: made withWorkspace refuse only someone removed or unknown -> this test failed (her web step
  // ran). The assistant's call stops before it, at her active memberships: removed stopIfPaused from mcpTool -> this test
  // failed (it still ran nothing, but told her to create a workspace)
  it('the next web, API and connected-assistant requests are refused; once resumed, each works as before', async () => {
    const mcp = await connect();
    const { GET } = await load('app/api/notifications/route.ts');
    const { workspaceSteps } = await load('server/workspace.ts');
    const requests = async () => {
      who.userId = id.olivia;
      // An action already open on this workspace: its next step.
      const step = await workspaceSteps(ws)(async (ctx: { role: string }) => ctx.role).catch((e: Error) => e.message);
      const { status, result } = await mcp();
      who.userId = id.karim;
      return {
        web: step,
        mcp: [status, result.isError ? result.content[0]?.text : 'ran'],
        api: ((await GET()) as Response).status,
      };
    };
    const works = { web: 'recruiter', mcp: [200, 'ran'], api: 200 };
    expect(await requests()).toEqual(works);
    for (const target of [id.olivia, id.karim]) expect(await access(id.ayesha, target, 'pause')).toEqual({ ok: true });
    expect(await requests()).toEqual({
      web: expect.stringContaining('NEXT_403'),
      mcp: [200, 'Your access to Meridian Talent is paused. Ask your workspace admin.'],
      api: 403,
    });
    for (const target of [id.olivia, id.karim]) expect(await access(id.ayesha, target, 'resume')).toEqual({ ok: true });
    expect(await requests()).toEqual(works);
  });

  it('a pause changes the status alone, and a resume gives back the same role, jobs and groups; both are audited', async () => {
    await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, async (ctx) => {
      await workspaces.grantJobAccess(ctx, { userId: id.maya, jobId: qa });
      await workspaces.createGroup(ctx, { name: 'Product', leaderUserId: id.karim, jobIds: [vp] });
    });
    const before = await state();
    expect(before.groups).toHaveLength(1);
    for (const target of [id.maya, id.karim]) {
      expect(await access(id.ayesha, target, 'pause')).toEqual({ ok: true });
      expect(await state()).toEqual({
        ...before,
        members: before.members.map((m) => (m['user_id'] === target ? { ...m, status: 'paused' } : m)),
        audit: expect.any(Number),
      });
      expect(await access(id.ayesha, target, 'resume')).toEqual({ ok: true });
      expect(await state()).toEqual({ ...before, audit: expect.any(Number) });
    }
    expect((await audited()).slice(before.audit).map((e) => [e.action, e.actor, e.subject])).toEqual(
      [id.maya, id.karim].flatMap((target) => [
        ['member.paused', id.ayesha, target],
        ['member.resumed', id.ayesha, target],
      ]),
    );
  });

  // SAFETY: mutation check: removed the status check from pauseMember, then from resumeMember -> this test failed each time (it
  // answered ok and wrote an audit entry)
  it('pausing someone paused, or resuming someone active, changes nothing and says so', async () => {
    const twice = async (intent: 'pause' | 'resume') => {
      const before = await state();
      expect(await access(id.ayesha, id.olivia, intent)).toEqual({ ok: false, error: 'changed' });
      expect(await state()).toEqual(before);
    };
    await twice('resume');
    await access(id.ayesha, id.olivia, 'pause');
    await twice('pause');
    // Nor does either bring back someone who was removed.
    await setStatus(id.olivia, 'removed');
    for (const intent of ['pause', 'resume'] as const)
      await expect(access(id.ayesha, id.olivia, intent)).rejects.toThrow(NO_ACCESS);
    expect((await memberOf(id.olivia))?.status).toBe('removed');
  });

  // This workspace has no owner: its last active admin cannot be paused, as the one who pauses is always another.
  // SAFETY: mutation check: removed assertMayManage from pauseMember -> this test failed (no active admin was left), as did
  // the owner, oneself and other-workspace refusals below; removed from resumeMember -> those three failed
  it('with no owner, one admin pauses the other and then cannot pause themselves', async () => {
    expect(await access(id.ayesha, id.yara, 'pause')).toEqual({ ok: true });
    await expect(access(id.ayesha, id.ayesha, 'pause')).rejects.toThrow(NO_ACCESS);
    expect((await memberOf(id.ayesha))?.status).toBe('active');
  });

  // SAFETY: mutation check: removed .for('update') from lockMembers -> this test failed (it waited for the row it
  // writes, then paused Yara too: no active admin was left)
  it('two admins pause each other at the same moment: the second waits, is paused by then, and changes nobody', async () => {
    const late = await whileHeld(
      { admin, db: app, workspaceId: ws },
      async (tx) => {
        // What Yara's pause of Ayesha does, not yet committed: lock every member, then pause her.
        await tx.execute(
          sql`select user_id from workspaces.member where workspace_id = ${ws} order by user_id for update`,
        );
        await tx.execute(
          sql`update workspaces.member set status = 'paused' where workspace_id = ${ws} and user_id = ${id.ayesha}`,
        );
      },
      () => access(id.ayesha, id.yara, 'pause'),
    );
    expect(late).toMatchObject({ message: expect.stringMatching(NO_ACCESS) });
    expect((await memberOf(id.yara))?.status).toBe('active');
  });
});

describe('Scenario: Pause: what someone paused still has, and is left out of', () => {
  beforeEach(async () => {
    expect(await access(id.ayesha, id.olivia, 'pause')).toEqual({ ok: true });
  });

  // The one context behind the web app, the MCP endpoint and the connected assistant.
  // SAFETY: mutation check: made withWorkspace refuse only someone removed or unknown -> this test failed (her request ran)
  it('is refused on the next request in this workspace and works as before in the other', async () => {
    const open = (workspaceId: string) =>
      workspaces.withWorkspace({ userId: id.olivia }, workspaceId, async (ctx) => ctx.role);
    await expect(open(ws)).rejects.toThrow(ForbiddenError);
    await expect(workspaces.switchWorkspace({ userId: id.olivia }, ws, 'connector')).rejects.toThrow(ForbiddenError);
    expect(await open(other)).toBe('recruiter');
    // Her app opens on the workspace that still takes her.
    expect(await workspaces.activeWorkspace(id.olivia)).toBe(other);
    const listed = (await workspaces.listMyWorkspaces(id.olivia)).map((w) => w.id);
    expect(listed).toContain(other);
    expect(listed).not.toContain(ws);
    expect(await workspaces.getMembership(id.olivia, ws)).toBeNull();
  });

  // SAFETY: mutation check: dropped the status from listOwnMemberships' filter -> this test failed (her active workspaces were
  // listed as paused)
  it('each person is told the names of the workspaces where they themselves are paused, and of no other', async () => {
    expect(await workspaces.listMyPausedWorkspaces(id.olivia)).toContainEqual({ id: ws, name: 'Meridian Talent' });
    expect((await workspaces.listMyPausedWorkspaces(id.olivia)).map((w) => w.id)).not.toContain(other);
    expect((await workspaces.listMyPausedWorkspaces(id.dana)).map((w) => w.id)).not.toContain(ws);
    await access(id.ayesha, id.olivia, 'resume');
    expect((await workspaces.listMyPausedWorkspaces(id.olivia)).map((w) => w.id)).not.toContain(ws);
  });

  it('the page knows an open request to take the workspace over, which a pause ends', async () => {
    await makeOwner(id.ayesha);
    await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      workspaces.askHandOver(ctx, id.yara),
    );
    expect(await page(id.ayesha, id.yara)).toMatchObject({ askedToOwn: true });
    expect(await page(id.ayesha, id.karim)).toMatchObject({ askedToOwn: false });
    await access(id.ayesha, id.yara, 'pause');
    expect(await page(id.ayesha, id.yara)).toMatchObject({ askedToOwn: false });
  });

  it('gets no notification and no work: every read the worker makes of the team leaves her out', async () => {
    const job = { jobId: qa, clientId: null };
    expect(await system((tx) => activeMemberAsSystem(tx, ws, id.olivia))).toBe(false);
    expect(await system((tx) => canInterviewAsSystem(tx, ws, id.olivia, job))).toBe(false);
    expect(await system((tx) => recruitsAsSystem(tx, ws, id.olivia))).toBe(false);
    expect(await system((tx) => recruitersAsSystem(tx, ws))).not.toContain(id.olivia);
    expect((await system((tx) => membersByRoleAsSystem(tx, ws, ['recruiter']))).map((m) => m.userId)).toEqual([
      id.karim,
    ]);
    const may = await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, async (ctx) => ({
      interview: await workspaces.whoMayInterview(ctx),
      hold: await workspaces.whoMayHold(ctx),
    }));
    expect(may.interview(id.olivia, job)).toBe(false);
    expect(may.hold(id.olivia, 'support_request', null)).toBe(false);
  });

  // SAFETY: mutation check: made seatsUsed count active members only -> this test failed (3 places, not 4)
  it('still uses her place, and an API key’s context, which is the workspace’s, still opens', async () => {
    expect(await system((tx) => workspaces.seatsUsed({ tx, workspaceId: ws }))).toBe(4);
    // The operator console counts her as a member too.
    // SAFETY: mutation check: made readSummary count active members only -> this test failed (6 members, not 7)
    expect(await createWorkspaceDirectory(app).getSummary(ws)).toMatchObject({ activeMembers: 7 });
    expect(await system((tx) => channelContextAsSystem(tx, ws, createAudit(app)))).toMatchObject({ status: 'active' });
  });

  // SAFETY: mutation check: made acceptInvitation refuse an active member only -> this test failed (she was active again)
  it('an invitation does not bring her back', async () => {
    const { token } = await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      workspaces.inviteMember(ctx, {
        email: 'olivia@example.com',
        role: 'admin',
        title: null,
        jobIds: [],
        clientIds: [],
      }),
    );
    await expect(
      workspaces.acceptInvitation({ userId: id.olivia, email: 'olivia@example.com' }, token),
    ).rejects.toThrow(new WorkspaceError('already_member'));
    expect(await memberOf(id.olivia)).toEqual({ role: 'recruiter', status: 'paused' });
  });

  it('a person’s page says so, and once resumed their next request reaches the jobs they had', async () => {
    await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      workspaces.grantJobAccess(ctx, { userId: id.maya, jobId: qa }),
    );
    await access(id.ayesha, id.maya, 'pause');
    expect(await page(id.ayesha, id.maya)).toMatchObject({ status: 'paused', jobIds: [qa] });
    await access(id.ayesha, id.maya, 'resume');
    const reached = await workspaces.withWorkspace({ userId: id.maya }, ws, async (ctx) => {
      await workspaces.authorize(ctx, 'job.view', { jobId: qa });
      return ctx.role;
    });
    expect(reached).toBe('hiring_owner');
  });
});

describe('Scenario: Change a role, and change jobs', () => {
  it('a recruiter becomes an interviewer: her place is free and the change is audited with both roles', async () => {
    expect(await manage(id.ayesha, { intent: 'role', userId: id.olivia, role: 'interviewer' })).toMatchObject({
      error: null,
      done: 1,
    });
    expect(await memberOf(id.olivia)).toEqual({ role: 'interviewer', status: 'active' });
    expect(await system((tx) => workspaces.seatsUsed({ tx, workspaceId: ws }))).toBe(3);
    const [entry] = await rows<{ before: unknown; after: unknown }>(
      sql`select before, after from audit.entry where workspace_id = ${ws} and action = 'member.role_changed'`,
    );
    expect(entry).toEqual({ before: { role: 'recruiter' }, after: { role: 'interviewer' } });
  });

  it('Maya’s job is swapped for another: her next request reaches only that one', async () => {
    await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      workspaces.grantJobAccess(ctx, { userId: id.maya, jobId: qa }),
    );
    await manage(id.ayesha, { intent: 'jobs', userId: id.maya, jobIds: [vp] });
    const open = (jobId: string) =>
      workspaces.withWorkspace({ userId: id.maya }, ws, (ctx) => workspaces.authorize(ctx, 'job.view', { jobId }));
    await expect(open(qa)).rejects.toThrow(ForbiddenError);
    await expect(open(vp)).resolves.toBeUndefined();
  });
});

/** Every change the page offers, sent by `as` about `target`. */
const changes = (target: string): [string, (as: string) => Promise<unknown>][] => [
  ['change the role', (as) => manage(as, { intent: 'role', userId: target, role: 'recruiter' })],
  ['change the jobs', (as) => manage(as, { intent: 'jobs', userId: target, jobIds: [] })],
  ['sign out', (as) => signOut(as, target)],
  ['remove', (as) => remove(as, target)],
  ['pause', (as) => access(as, target, 'pause')],
  ['resume', (as) => access(as, target, 'resume')],
];

describe('Scenario Outline: Refused on the server', () => {
  it.each(['karim', 'maya', 'dana'] as const)('%s may not open or change a person page', async (actor) => {
    const before = await state();
    await expect(page(id[actor], id.olivia)).rejects.toThrow(ForbiddenError);
    for (const [, change] of changes(id.olivia)) await expect(change(id[actor])).rejects.toThrow(NO_ACCESS);
    expect(await state()).toEqual(before);
  });

  // SAFETY: mutation check: removed the owner check from `managed` (workspaces' domain) -> this test failed (the owner was changed)
  it('an admin on the owner', async () => {
    await makeOwner(id.ayesha);
    const before = await state();
    for (const [, change] of changes(id.ayesha)) await expect(change(id.yara)).rejects.toThrow(NO_ACCESS);
    expect(await state()).toEqual(before);
    expect(await identity.sessionsValidAfter(id.ayesha)).toBeNull();
    // The page opens, with no work to hand over.
    expect(await page(id.yara, id.ayesha)).toMatchObject({ work: [] });
  });

  // SAFETY: mutation check: removed the refusal from assertMayManage and the self check from manageMember -> this test failed (Yara changed her own role)
  it('an admin on themselves', async () => {
    const before = await state();
    for (const [, change] of changes(id.yara)) await expect(change(id.yara)).rejects.toThrow(NO_ACCESS);
    // The module refuses it too, whoever calls it.
    await expect(
      workspaces.changeRole({ workspaceId: ws, actorUserId: id.yara, targetUserId: id.yara, role: 'recruiter' }),
    ).rejects.toThrow(new WorkspaceError('forbidden'));
    expect(await state()).toEqual(before);
    expect(await identity.sessionsValidAfter(id.yara)).toBeNull();
  });

  it('an admin of another workspace', async () => {
    const before = await state();
    // Zaid's requests run in his own company: Karim is nobody there.
    for (const [, change] of changes(id.karim)) await expect(change(id.zaid)).rejects.toThrow(NO_ACCESS);
    expect(await page(id.zaid, id.karim, other)).toBeNull();
    expect(await state()).toEqual(before);
    expect(await identity.sessionsValidAfter(id.karim)).toBeNull();
  });
});

describe('Scenario: Sign out everywhere', () => {
  it('her earlier sessions are refused, in every workspace, she stays on the team, and it is audited', async () => {
    const start = Date.now();
    expect(await signOut(id.ayesha, id.olivia)).toEqual({ ok: true });
    // The session check refuses one signed in before this time (identity.test.ts, auth.test.ts); a new sign-in is after it.
    expect((await identity.sessionsValidAfter(id.olivia))?.getTime()).toBeGreaterThanOrEqual(start);
    expect(await memberOf(id.olivia)).toEqual({ role: 'recruiter', status: 'active' });
    expect((await audited()).at(-1)).toMatchObject({
      action: 'member.signed_out',
      actor: id.ayesha,
      subject: id.olivia,
    });
  });
});

describe('Scenario: Lately', () => {
  it('only this workspace’s entries by this person, newest first; none for someone who did nothing', async () => {
    const did = (workspaceId: string, action: 'client.added' | 'job.closed') =>
      system(
        (tx) =>
          createAudit(app).record(
            { tx, workspaceId, actor: { type: 'user', id: id.olivia } },
            { action, subject: { type: 'job', id: qa }, ...(action === 'job.closed' && { note: 'Filled.' }) },
          ),
        workspaceId,
      );
    await did(ws, 'client.added');
    await did(ws, 'job.closed');
    await did(other, 'client.added');
    expect((await page(id.ayesha, id.olivia))?.lately.map((e) => e.action)).toEqual(['job.closed', 'client.added']);
    expect((await page(id.zaid, id.olivia, other))?.lately).toHaveLength(1);
    expect((await page(id.ayesha, id.karim))?.lately).toEqual([]);
    // SAFETY: mutation check: dropped `eq(entry.workspaceId, workspaceId)` from listByActor and disabled row-level
    // security on audit.entry -> the first expectation failed (three entries); with the filter alone dropped,
    // row-level security still held it, which the next lines ask of the database itself (AGENTS.md 3.4).
    const seen = await system((tx) =>
      tx.execute<{ workspace_id: string }>(
        sql`select distinct workspace_id from audit.entry where actor_id = ${id.olivia}`,
      ),
    );
    expect([...seen].map((r) => r.workspace_id)).toEqual([ws]);
  });
});

/** Olivia's open work: two interviews (one with offered times), one asked for evidence, one request for help. */
const olivia = async () => {
  const [sara, omar] = [await person('Sara Al Qahtani'), await person('Omar Haddad')];
  const next = new Date(Date.now() + 7 * 86_400_000);
  const booked = await interview(qa, id.olivia, { candidate: sara, at: next });
  const unbooked = await interview(vp, id.olivia, { candidate: omar });
  await admin.execute(sql`insert into interviews.time_offers (id, interview_id, workspace_id, interviewer_user_id, times,
      token_hash, channel, offered_by, created_at, expires_at)
    values (${uuidv7()}, ${unbooked}, ${ws}, ${id.olivia}, ${sql`array[${next.toISOString()}::timestamptz]`},
      ${randomBytes(32).toString('hex')}, 'link', ${id.olivia}, now(), ${next.toISOString()})`);
  await admin.execute(sql`insert into interviews.scorecard_drafts (interview_id, workspace_id, competencies, updated_by, updated_at)
    values (${booked}, ${ws}, '[]'::jsonb, ${id.olivia}, now())`);
  const asked = await request(qa, id.olivia, sara);
  // Answered, closed, completed and cancelled work is nobody's to hold.
  await request(vp, id.olivia, sara, 'answered');
  await interview(qa, id.olivia, { candidate: omar, at: new Date('2026-12-01T09:00:00Z'), status: 'completed' });
  const help = uuidv7();
  await admin.execute(sql`insert into support.request (id, workspace_id, asker_user_id, request_key, subject, title, body, stuck, context, status, due_at, created_at, updated_at)
    values (${help}, ${ws}, ${id.olivia}, ${uuidv7()}, 'broken', 'Import is slow', 'Synthetic.', 'slow', '{}'::jsonb, 'received', now(), now(), now())`);
  return { sara, omar, booked, unbooked, asked, help };
};
type Work = Awaited<ReturnType<typeof olivia>>;
const giveAll = (work: Work, to: string): Give[] => [
  { kind: 'interview', id: work.booked, to },
  { kind: 'interview', id: work.unbooked, to },
  { kind: 'evidence_request', id: work.asked, to },
  { kind: 'support_request', id: work.help, to },
];

describe('Scenario: See what is open', () => {
  it('each kind with "Give to" choices limited to people who may hold it', async () => {
    const work = await olivia();
    // Karim's group holds only the VP job, so he may not take work on the QA one (ADR-029 point 11).
    await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Product', leaderUserId: id.karim, jobIds: [vp] }),
    );
    // Dana is on Sara's round already.
    const [{ application } = { application: '' }] = await rows<{ application: string }>(
      sql`select application_id as application from interviews.interview where id = ${work.booked}`,
    );
    await interview(qa, id.dana, { candidate: work.sara, application, at: new Date(Date.now() + 86_400_000) });
    await setStatus(id.jonas, 'paused');
    const found = await page(id.ayesha, id.olivia);
    expect(found?.work.map((g) => [g.kind, g.items.map((i) => i.label), g.choices.map((c) => c.label)])).toEqual([
      [
        'interview',
        ['Sara Al Qahtani, QA Automation Engineer', 'Omar Haddad, VP of Product'],
        ['ayesha synthetic', 'yara synthetic', 'maya synthetic'],
      ],
      ['evidence_request', ['Sara Al Qahtani, QA Automation Engineer'], ['ayesha synthetic', 'yara synthetic']],
      [
        'support_request',
        ['Import is slow'],
        ['ayesha synthetic', 'yara synthetic', 'karim synthetic', 'maya synthetic', 'dana synthetic'],
      ],
    ]);
  });
});

describe('Scenario: Hand over and remove', () => {
  it('Yara holds all of it, Olivia’s access ends, each change is audited, and the history keeps her name', async () => {
    const work = await olivia();
    await system((tx) =>
      createAudit(app).record(
        { tx, workspaceId: ws, actor: { type: 'user', id: id.olivia } },
        { action: 'client.added', subject: { type: 'client', id: uuidv7() } },
      ),
    );
    expect(await remove(id.ayesha, id.olivia, giveAll(work, id.yara))).toEqual({ ok: true });
    const now = await state();
    expect(new Set(now.interviews.map((i) => `${i['id'] === work.booked || i['id'] === work.unbooked}`))).toEqual(
      new Set(['true', 'false']),
    );
    for (const held of [work.booked, work.unbooked])
      expect(now.interviews.find((i) => i['id'] === held)).toMatchObject({ interviewer_user_id: id.yara });
    // The offered times go with their interview; the unfinished scorecard is hers alone, so it is gone (AGENTS.md 1.6).
    // SAFETY: mutation check: kept the draft (no deleteDraft in handOverInterview) -> this test failed (Yara could have
    // submitted Olivia's words as her own)
    expect(now.offers.map((o) => o['interviewer_user_id'])).toEqual([id.yara]);
    expect(
      await rows(sql`select 1 as kept from interviews.scorecard_drafts where interview_id = ${work.booked}`),
    ).toEqual([]);
    // The log says one was dropped, never what it held.
    const handed = (await audited()).filter((e) => e.action === 'interview.handed_over');
    expect(handed.map((e) => [e.subject === work.booked, e.after])).toEqual([
      [true, { interviewerUserId: id.yara, jobId: qa, candidateId: work.sara, draftDropped: true }],
      [false, { interviewerUserId: id.yara, jobId: vp, candidateId: work.omar }],
    ]);
    // Answers reach Yara: the "a candidate answered" email and My desk read who asked.
    expect(now.requests.find((r) => r['id'] === work.asked)).toMatchObject({ requested_by: id.yara });
    expect(now.support).toEqual([{ id: work.help, asker_user_id: id.yara }]);
    // What she finished stays hers.
    expect(now.interviews.filter((i) => i['interviewer_user_id'] === id.olivia)).toHaveLength(1);
    expect(await memberOf(id.olivia)).toEqual({ role: 'recruiter', status: 'removed' });
    expect(await memberOf(id.olivia, other)).toEqual({ role: 'recruiter', status: 'active' });
    const log = await audited();
    expect(
      log
        .filter((e) => e.actor === id.ayesha)
        .map((e) => e.action)
        .slice(-5),
    ).toEqual([
      'interview.handed_over',
      'interview.handed_over',
      'evidence_request.handed_over',
      'support.request_handed_over',
      'member.removed',
    ]);
    expect(log.some((e) => e.actor === id.olivia)).toBe(true);
    // The booked interview's email only, to Yara; no address, name or candidate in the row (the subject is sealed, and
    // the template names the job and round only: notifications' own tests).
    const mail = await rows<Record<string, unknown>>(
      sql`select template, member_id, candidate_id, sealed from notifications.message where workspace_id = ${ws}`,
    );
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ template: 'interview-scheduled', member_id: id.yara, candidate_id: null });
    expect(JSON.stringify(mail[0])).not.toMatch(/Sara|yara@/);
  });

  it('a job goes to a hiring owner with its grant; a closed one is left with none; an interviewer gets the job', async () => {
    await admin.execute(sql`update jobs.job set hiring_owner_user_id = ${id.maya} where id = ${qa}`);
    await admin.execute(sql`update jobs.job set hiring_owner_user_id = ${id.maya}, stage = 'closed' where id = ${vp}`);
    const held = await interview(qa, id.maya, { candidate: await person('Sara Al Qahtani') });
    const give = [
      { kind: 'job', id: qa, to: id.jonas },
      { kind: 'interview', id: held, to: id.dana },
    ];
    expect(await remove(id.ayesha, id.maya, give)).toEqual({ ok: true });
    expect((await state()).jobs).toEqual(
      [
        { id: qa, hiring_owner_user_id: id.jonas },
        { id: vp, hiring_owner_user_id: null },
      ].toSorted((a, b) => a.id.localeCompare(b.id)),
    );
    expect(await grantsOf(id.jonas)).toEqual([qa]);
    expect(await grantsOf(id.dana)).toEqual([qa]);
  });

  it('an interview already held says so on the page, and its new interviewer is sent nothing about a past time', async () => {
    const held = await interview(qa, id.olivia, {
      candidate: await person('Sara Al Qahtani'),
      at: new Date(Date.now() - 86_400_000),
    });
    expect((await page(id.ayesha, id.olivia))?.work[0]?.items).toEqual([
      { id: held, label: 'Sara Al Qahtani, QA Automation Engineer', held: true },
    ]);
    expect(await remove(id.ayesha, id.olivia, [{ kind: 'interview', id: held, to: id.yara }])).toEqual({ ok: true });
    // Kept for the overdue-scorecard reminder only, which then goes to Yara; no event sends it.
    expect(await rows(sql`select status, member_id from notifications.message where workspace_id = ${ws}`)).toEqual([
      { status: 'held', member_id: id.yara },
    ]);
    const events = await rows(
      sql`select 1 as n from notifications.outbox where type = 'EmailQueued.v1' and workspace_id = ${ws}`,
    );
    expect(events).toEqual([]);
  });

  // Whose words and address the reminders carry is modules/notifications emails.test.ts; here, that the hand-over
  // rewrites the stored email and that the worker's reminder queue still opens it.
  it('the reminders of a request she sent are sealed again for Yara', async () => {
    const candidate = await person('Sara Al Qahtani');
    const asked = await request(qa, id.olivia, candidate);
    const email = createNotifications({ encryptionKey, origin: 'http://localhost:3000', synthetic: true });
    await system((tx) =>
      email.queueEmail(
        { tx, workspaceId: ws },
        {
          template: 'evidence-request',
          to: 'sara.al.qahtani@example.com',
          causedBy: asked,
          sender: { name: 'Olivia', shortName: 'Olivia', email: 'olivia@example.com', workspace: 'Meridian Talent' },
          data: {
            jobTitle: 'QA Automation Engineer',
            message: 'Could you share the repository?',
            link: 'http://localhost:3000/u/token',
            deleteUrl: email.deleteUrl(ws, candidate),
          },
        },
      ),
    );
    const sealed = async () =>
      (await rows<{ sealed: string }>(sql`select sealed from notifications.message where caused_by = ${asked}`)).map(
        (m) => m.sealed,
      );
    const [before] = await sealed();
    expect(await remove(id.ayesha, id.olivia, [{ kind: 'evidence_request', id: asked, to: id.yara }])).toEqual({
      ok: true,
    });
    const [after] = await sealed();
    expect(after).not.toBe(before);
    const reminder = await system((tx) =>
      createReminderQueue({ encryptionKey }).queueReminder({ tx, workspaceId: ws }, { causedBy: asked, last: false }),
    );
    expect(reminder).not.toBeNull();
  });

  it('Scenario: Nothing open: someone with no open work is removed with nobody named', async () => {
    expect((await page(id.ayesha, id.karim))?.work).toEqual([]);
    expect(await remove(id.ayesha, id.karim)).toEqual({ ok: true });
    expect((await memberOf(id.karim))?.status).toBe('removed');
  });

  it('works for the owner too, in a workspace that has one', async () => {
    await makeOwner(id.ayesha);
    const work = await olivia();
    expect(await remove(id.ayesha, id.olivia, giveAll(work, id.ayesha))).toEqual({ ok: true });
  });
});

describe('Scenario: Open work blocks removal', () => {
  // SAFETY: mutation check: removed the `left.length > 0` refusal from removeMember -> this test failed (it went on)
  it('with any item unassigned it is refused, listing what is left, and nothing changes', async () => {
    const work = await olivia();
    const before = await state();
    expect(await remove(id.ayesha, id.olivia)).toMatchObject({ ok: false, error: 'left' });
    expect(await remove(id.ayesha, id.olivia, giveAll(work, id.yara).slice(1))).toEqual({
      ok: false,
      error: 'left',
      left: [{ kind: 'interview', label: 'Sara Al Qahtani, QA Automation Engineer' }],
    });
    expect(await state()).toEqual(before);
  });
});

describe('Scenario Outline: The whole change fails together', () => {
  let work: Work;
  let before: Awaited<ReturnType<typeof state>>;
  beforeEach(async () => {
    work = await olivia();
  });
  const refused = async (give: Give[], answer: object) => {
    before = await state();
    expect(await remove(id.ayesha, id.olivia, give)).toMatchObject({ ok: false, ...answer });
    expect(await state()).toEqual(before);
  };

  it.each(['removed', 'paused'])('the chosen person was %s meanwhile', async (status) => {
    await setStatus(id.yara, status);
    await refused(giveAll(work, id.yara), { error: 'receiver' });
  });

  it('new work was given to Olivia after the preview', async () => {
    const give = giveAll(work, id.yara);
    await request(vp, id.olivia, work.omar);
    await refused(give, { error: 'left', left: [{ kind: 'evidence_request', label: 'Omar Haddad, VP of Product' }] });
  });

  // A booking that is committing while she is removed: scheduling holds the interviewer (`lockInterviewers`) before it
  // checks them and until it commits, so the removal waits for it and then sees the interview.
  // SAFETY: mutation check: read the open work with no `receivers` (nobody held) -> this test failed (the removal did not
  // wait, and Olivia was gone with an interview in her name)
  it('an interview is being booked for Olivia at that very moment', async () => {
    const give = giveAll(work, id.yara);
    const [holding, commit] = [deferred(), deferred()];
    const booked = uuidv7();
    // As scheduleInterview does, in the same order: the interviewer, then the row.
    const booking = system(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`interviews.interviewer:${ws}:${id.olivia}`}, 0))`,
      );
      await tx.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id, round,
          interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
        values (${booked}, ${ws}, ${uuidv7()}, ${vp}, ${work.sara}, 1, ${id.olivia}, now() + interval '2 days',
          'scheduled', ${uuidv7()}, '{}', ${id.ayesha}, now())`);
      holding.resolve();
      await commit.promise;
    });
    await holding.promise;
    const removal = remove(id.ayesha, id.olivia, give);
    await untilLockWait(admin);
    commit.resolve();
    await booking;
    expect(await removal).toEqual({
      ok: false,
      error: 'left',
      left: [{ kind: 'interview', label: 'Sara Al Qahtani, VP of Product' }],
    });
    expect((await memberOf(id.olivia))?.status).toBe('active');
  });

  // SAFETY: mutation check: removed the `mayHold` refusal from removeMember -> five of these rows failed (Maya held an
  // evidence request, someone removed, paused or of another workspace held the work, Karim work outside his group)
  it.each([
    ['a hiring owner, an evidence request', () => id.maya, 'evidence_request'],
    ['Olivia herself, a support request', () => id.olivia, 'support_request'],
    ['someone of another workspace, a support request', () => id.zaid, 'support_request'],
  ])('the chosen person may not hold that work: %s', async (_name, to, kind) => {
    await refused(
      giveAll(work, id.yara).map((item) => (item.kind === kind ? { ...item, to: to() } : item)),
      { error: 'receiver' },
    );
  });

  it('the chosen recruiter’s group does not hold that job', async () => {
    await workspaces.withWorkspace({ userId: id.ayesha, secondFactor: true }, ws, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Product', leaderUserId: id.karim, jobIds: [vp] }),
    );
    await refused(giveAll(work, id.karim), { error: 'receiver' });
  });

  // SAFETY: mutation check: gave removeMember's `handOver` a withWorkspace of its own for each piece of work -> this
  // test failed (the interviews and the evidence request were already Yara's)
  it('one module’s write fails: the last one, after the others have written', async () => {
    await admin.execute(sql`create function pg_temp_refuse() returns trigger language plpgsql as $$
      begin raise exception 'synthetic failure'; end $$`);
    await admin.execute(sql`create trigger refuse before update on support.request
      for each row execute function pg_temp_refuse()`);
    try {
      await refused(giveAll(work, id.yara), { error: 'failed' });
    } finally {
      await admin.execute(sql`drop trigger refuse on support.request`);
      await admin.execute(sql`drop function pg_temp_refuse()`);
    }
  });

  it('two admins remove each other’s choice at once: one of the two goes through whole, the other changes nothing', async () => {
    const { removeFromTeam } = await load('features/members/services/personActions.ts');
    who.userId = id.ayesha;
    const [handedOver, removed] = (await Promise.all([
      removeFromTeam({ userId: id.olivia, give: giveAll(work, id.karim) }),
      removeFromTeam({ userId: id.karim, give: [] }),
    ])) as Answer[];
    const now = await state();
    // Either Karim went first and could take nothing, or he took it all and his own removal was refused for it.
    if (handedOver?.ok) {
      expect(removed).toMatchObject({ ok: false, error: 'left' });
      expect(now.support).toEqual([{ id: work.help, asker_user_id: id.karim }]);
    } else {
      expect(handedOver).toMatchObject({ error: 'receiver' });
      expect(removed).toEqual({ ok: true });
      expect(now.support).toEqual([{ id: work.help, asker_user_id: id.olivia }]);
    }
  });
});
