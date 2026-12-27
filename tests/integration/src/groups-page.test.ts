import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, type Db } from '@credalent/db';
import type { IdentityContract } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type Role, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P2-216 on PostgreSQL, as the non-owner aivera_app role: the groups page, "Add people" by a group's leader and the
// per-job choice, through the web app's own actions and loaders over the real modules. Only the session and Next's
// request are stood in for. The rules themselves are groups.test.ts. Synthetic cast only (personas.md).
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
const NO_ACCESS = /NEXT_REDIRECT \/no-access/;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let identity: IdentityContract;
let workspaces: WorkspacesContract;
/** Omar runs the agency; Yara and Karim are recruiters; Huda a hiring owner; Lina an interviewer; Hana is new. */
const PEOPLE = ['omar', 'yara', 'karim', 'huda', 'lina', 'hana'] as const;
type Who = (typeof PEOPLE)[number];
const id = {} as Record<Who, string>;
let ws = '';
let falcon = '';
let dune = '';
let bankJob = '';
let siteJob = '';

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
// This package does not typecheck apps/web: its files are loaded by path once the environment is set.
const load = (path: string) => import(/* @vite-ignore */ join(web, path));
type Answer = { ok: boolean; error?: string };
const act = async (file: string, name: string, as: Who, input: object): Promise<Answer> => {
  who.userId = id[as];
  return (await load(`features/members/services/${file}.ts`))[name](input);
};
const group = (name: string, as: Who, input: object) => act('groupActions', name, as, input);
const add = (as: Who, email: string, input: object = {}) =>
  act('memberActions', 'addPeople', as, {
    emails: [email],
    role: 'recruiter',
    jobIds: [],
    clientIds: [],
    groupId: null,
    words: '',
    requestKey: crypto.randomUUID(),
    ...input,
  });
const as = <T>(userId: string, fn: Parameters<typeof workspaces.withWorkspace<T>>[2]) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, ws, fn);
type Page = {
  manages: boolean;
  groups: { id: string; name: string; people: { label: string }[]; targets: { value: string }[]; jobs: string[] }[];
  people: { value: string; label: string; groups: number }[];
  free: { value: string }[];
};
const page = async (user: Who): Promise<Page> => {
  const { loadGroups } = await load('features/members/services/loadGroups.ts');
  return as(id[user], (ctx) => loadGroups(ctx));
};
const seen = async (user: Who) => {
  const jobs = createJobs(workspaces, createAudit(app));
  return as(id[user], async (ctx) => (await jobs.listJobs(ctx)).map((job) => job.title).toSorted());
};
const rows = async <T extends Record<string, unknown>>(query: SQL) =>
  [...(await admin.execute<T>(query))].map((row) => ({ ...row }));
const invitations = () =>
  rows<{ email: string; group_id: string | null }>(
    sql`select email, group_id from workspaces.invitation where workspace_id = ${ws} order by created_at, email`,
  );
const addMember = (userId: string, role: Role) =>
  admin.execute(
    sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${ws}, ${userId}, ${role}, 'active')`,
  );
const banking = async () => {
  const found = (await page('omar')).groups.find((g) => g.name.startsWith('Banking'));
  if (!found) throw new Error('no Banking group');
  return found;
};

const make = (name: string, targets: string[]) => group('makeGroup', 'omar', { name, leaderId: id.karim, targets });
const choose = (jobId: string, choice: string) =>
  act('personActions', 'setJobChoices', 'omar', { userId: id.karim, choices: [{ jobId, choice }] });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('DATABASE_URL', urlFor('aivera_app'));
  // Email leaves here, so each invitation's is queued; nothing sends it.
  vi.stubEnv('AUTH_URL', 'http://localhost:3000');
  vi.stubEnv('NOTIFICATIONS_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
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
  ws = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: id.omar,
    })
  ).id;
  await addMember(id.yara, 'recruiter');
  await addMember(id.karim, 'recruiter');
  await addMember(id.huda, 'hiring_owner');
  await addMember(id.lina, 'interviewer');
  await admin.execute(sql`insert into workspaces.active_workspace (user_id, workspace_id)
    select user_id, workspace_id from workspaces.member where workspace_id = ${ws}
    on conflict (user_id) do update set workspace_id = excluded.workspace_id`);
  const jobs = createJobs(workspaces, createAudit(app));
  await as(id.omar, async (ctx) => {
    await workspaces.setWorkspaceType(ctx, 'agency');
    falcon = (await workspaces.addClient(ctx, 'Falcon Pay')).id;
    dune = (await workspaces.addClient(ctx, 'Dune Logistics')).id;
  });
  const job = (title: string, clientId: string) =>
    as(id.omar, (ctx) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'software_engineering',
        description: 'Synthetic.',
        synthetic: true,
        clientId,
      }),
    );
  bankJob = (await job('Bank engineer', falcon)).id;
  siteJob = (await job('Site lead', dune)).id;
}, 240_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Make groups and let a leader add people (AIV-P2-216)', () => {
  it('Scenario: An admin makes a group. The card shows its leader, people, client and open jobs', async () => {
    expect(await group('makeGroup', 'omar', { name: 'Banking', leaderId: id.yara, targets: [falcon] })).toEqual({
      ok: true,
    });
    const { groups, people, free, manages } = await page('omar');
    expect(manages).toBe(true);
    expect(groups).toEqual([
      {
        id: expect.any(String),
        name: 'Banking',
        leader: { value: id.yara, label: 'yara synthetic' },
        people: [{ value: id.yara, label: 'yara synthetic' }],
        targets: [{ value: falcon, label: 'Falcon Pay' }],
        jobs: ['Bank engineer'],
      },
    ]);
    // Falcon Pay is held now; Yara is in one group, Karim in none.
    expect(free.map((f) => f.value)).toEqual([dune]);
    expect(Object.fromEntries(people.map((p) => [p.value, p.groups]))).toMatchObject({ [id.yara]: 1, [id.karim]: 0 });
    expect(await seen('yara')).toEqual(['Bank engineer']);
  });

  it('a name or a client already used is answered, and stores nothing', async () => {
    expect(await make('banking', [])).toEqual({ ok: false, error: 'nameTaken' });
    expect(await make('Second', [falcon])).toEqual({ ok: false, error: 'taken' });
    expect((await page('omar')).groups).toHaveLength(1);
  });

  it('Scenario: The leader adds to their group. Hana joins it and sees its work only', async () => {
    const own = await page('yara');
    expect(own).toMatchObject({ manages: false, free: [], groups: [{ name: 'Banking', jobs: ['Bank engineer'] }] });
    // Recruiters and interviewers only, and nobody's address.
    expect(own.people.map((p) => p.label).toSorted()).toEqual(['karim synthetic', 'lina synthetic', 'yara synthetic']);
    expect(JSON.stringify(own)).not.toContain('@example.com');
    const { id: groupId } = await banking();
    expect(await add('yara', 'hana@example.com', { groupId })).toMatchObject({ ok: true });
    expect(await invitations()).toEqual([{ email: 'hana@example.com', group_id: groupId }]);

    // Her link leaves only in the email: a new one is made here, as "Make a new link" does.
    const [open] = await as(id.omar, (ctx) => workspaces.listInvitations(ctx));
    const { token } = await as(id.omar, (ctx) => workspaces.reissueInvitationLink(ctx, open?.id ?? ''));
    await workspaces.acceptInvitation({ userId: id.hana, email: 'hana@example.com' }, token);
    expect(await seen('hana')).toEqual(['Bank engineer']);
    expect((await banking()).people.map((p) => p.label)).toContain('hana synthetic');
  });

  // SAFETY: mutation check: replaced assertMayInvite in addPeople and in inviteMembers with `authorize(ctx, 'group.lead')`
  // -> the first four failed (invited)
  describe('Scenario Outline: The leader is refused on the server', () => {
    it.each<[string, (groupId: string) => Promise<unknown>]>([
      ['invite an admin', (groupId) => add('yara', 'x@example.com', { role: 'admin', groupId })],
      [
        'invite a hiring owner',
        (groupId) => add('yara', 'x@example.com', { role: 'hiring_owner', jobIds: [bankJob], groupId }),
      ],
      ['invite someone who sees every job', () => add('yara', 'x@example.com')],
      [
        'give an interviewer a job outside the group',
        (groupId) => add('yara', 'x@example.com', { role: 'interviewer', jobIds: [siteJob], groupId }),
      ],
      ['add a hiring owner', (groupId) => group('addToGroup', 'yara', { groupId, userId: id.huda })],
      [
        'change the group',
        (groupId) =>
          group('changeGroup', 'yara', { groupId, name: 'Mine', removePeople: [], addTargets: [], removeTargets: [] }),
      ],
      ['delete the group', (groupId) => group('deleteGroup', 'yara', { groupId })],
      ['make another group', () => group('makeGroup', 'yara', { name: 'Mine', leaderId: id.yara, targets: [] })],
      [
        'choose what a colleague does on a job',
        () =>
          act('personActions', 'setJobChoices', 'yara', {
            userId: id.karim,
            choices: [{ jobId: bankJob, choice: 'work' }],
          }),
      ],
    ])('%s', async (_what, attempt) => {
      const { id: groupId } = await banking();
      const before = [await banking(), await invitations()];
      await expect(attempt(groupId)).rejects.toThrow(NO_ACCESS);
      expect([await banking(), await invitations()]).toEqual(before);
    });
  });

  // SAFETY: mutation check: listGroups without its refusal for one who leads none -> this test failed (a page was read)
  it('Scenario: Others get 403: a recruiter who leads nothing, a hiring owner and an interviewer', async () => {
    const { loadAddPeople } = await load('features/members/services/loadAddPeople.ts');
    for (const user of ['karim', 'hana', 'huda', 'lina'] as const) {
      await expect(page(user)).rejects.toThrow(ForbiddenError);
      await expect(as(id[user], (ctx) => loadAddPeople(ctx))).rejects.toThrow(ForbiddenError);
      await expect(group('addToGroup', user, { groupId: (await banking()).id, userId: id.karim })).rejects.toThrow(
        NO_ACCESS,
      );
    }
  });

  it('the leader adds a colleague, who then sees only the group; an admin edits it all in one save', async () => {
    const { id: groupId } = await banking();
    expect(await seen('karim')).toHaveLength(2);
    expect(await group('addToGroup', 'yara', { groupId, userId: id.karim })).toEqual({ ok: true });
    expect(await seen('karim')).toEqual(['Bank engineer']);
    // Karim leads now, Yara leaves, and Dune Logistics' work comes in.
    const changes = { groupId, name: 'Banking and sites', leaderId: id.karim, removePeople: [id.yara] };
    // One refusal undoes the whole save.
    expect(
      await group('changeGroup', 'omar', { ...changes, addTargets: [crypto.randomUUID()], removeTargets: [] }),
    ).toEqual({ ok: false, error: 'changed' });
    expect(await banking()).toMatchObject({ name: 'Banking', leader: { value: id.yara } });
    expect(await group('changeGroup', 'omar', { ...changes, addTargets: [dune], removeTargets: [] })).toEqual({
      ok: true,
    });
    expect(await banking()).toMatchObject({ name: 'Banking and sites', leader: { value: id.karim } });
    expect(await seen('karim')).toEqual(['Bank engineer', 'Site lead']);
    // Stale leader: she leads nothing now, in no group sees every job again, and adds nobody.
    await expect(add('yara', 'late@example.com', { groupId })).rejects.toThrow(NO_ACCESS);
    await expect(page('yara')).rejects.toThrow(ForbiddenError);
    expect(await seen('yara')).toHaveLength(2);
  });

  it('Scenario: Choose what a recruiter in a group does on one job, from their page', async () => {
    const { loadPerson } = await load('features/members/services/loadPerson.ts');
    const choices = async () =>
      (
        (await as(id.omar, (ctx) => loadPerson(ctx, id.karim))) as {
          inGroups: { names: string[]; rows: { title: string; client: string; choice: string }[] };
        }
      ).inGroups;
    expect((await choices()).names).toEqual(['Banking and sites']);
    expect(await choose(siteJob, 'hidden')).toEqual({ ok: true });
    expect((await choices()).rows.map((r) => [r.title, r.client, r.choice]).toSorted()).toEqual([
      ['Bank engineer', 'Falcon Pay', 'work'],
      ['Site lead', 'Dune Logistics', 'hidden'],
    ]);
    expect(await seen('karim')).toEqual(['Bank engineer']);
    // What the group gives anyway is no choice of its own: the group decides again.
    expect(await choose(siteJob, 'work')).toEqual({ ok: true });
    expect(await rows(sql`select 1 from workspaces.recruiter_job where workspace_id = ${ws}`)).toEqual([]);
    expect(await seen('karim')).toHaveLength(2);
    // Yara is in no group and sees every job: a choice would do nothing, so none is stored and the page says so.
    expect(
      await act('personActions', 'setJobChoices', 'omar', {
        userId: id.yara,
        choices: [{ jobId: siteJob, choice: 'look' }],
      }),
    ).toEqual({ ok: false });
    // SAFETY: mutation check: removed the `!job` check from setJobChoices -> this expectation failed (stored)
    expect(await choose(crypto.randomUUID(), 'look')).toEqual({ ok: false });
    expect(await rows(sql`select 1 from workspaces.recruiter_job where workspace_id = ${ws}`)).toEqual([]);
  });

  it("deleting the group gives everyone back every job; the company's people and clients stay", async () => {
    const { id: groupId } = await banking();
    expect(await group('deleteGroup', 'omar', { groupId })).toEqual({ ok: true });
    expect((await page('omar')).groups).toEqual([]);
    expect(await seen('hana')).toHaveLength(2);
    expect(await group('deleteGroup', 'omar', { groupId })).toEqual({ ok: false, error: 'changed' });
  });
});
