import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { claimLimit } from '@credalent/billing/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { createConsumer, MAX_DELIVERIES } from '@credalent/db/consumer';
import { createNotifications, createPreparedQueue } from '@credalent/notifications/composition';
import { log } from '@credalent/observability';
import { createSupport } from '@credalent/support/composition';
import {
  ForbiddenError,
  TeamImportError,
  type AssignableRole,
  type ListedPerson,
  type PreparedEmails,
  type SendPrepared,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import {
  createTeamImport,
  createTeamImportPurge,
  createTeamInvitationHandler,
  createWorkspaces,
  type TeamImportContract,
} from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P2-210, AIV-P2-211 "Add many at once" against real PostgreSQL, connected as the non-owner aivera_app role, with the
// worker's own consumer and handler. Identity is a map from user to email, and the plan's limit a number. Synthetic cast.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [AYESHA, NOOR, RANA, HUDA, LINA] = [user(1), user(2), user(4), user(5), user(6)];
const EMAILS = new Map([
  [AYESHA, 'ayesha@example.com'],
  [NOOR, 'noor@example.com'],
  [RANA, 'rana@example.com'],
  [HUDA, 'huda@example.com'],
  [LINA, 'lina@example.com'],
]);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let teamImport: TeamImportContract;
let now = new Date('2026-12-01T10:00:00Z');
/** The plan's places; null where nothing is limited. */
let limit: number | null = null;
const key = randomBytes(32).toString('base64');
const clock = () => now;
const notifications = createNotifications({
  encryptionKey: key,
  origin: 'https://credalent.example',
  synthetic: true,
  now: clock,
});
const sendPrepared = createPreparedQueue({ encryptionKey: key, now: clock });

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const config = () => ({
  workspaces,
  // As the web app and the worker wire them (identity, and the members limit under billing's lock).
  emailsOf: async (_ctx: WorkspaceContext, userIds: string[]) => userIds.flatMap((id) => EMAILS.get(id) ?? []),
  placesFree: async (ctx: WorkspaceContext) => {
    if (limit === null) return null;
    await claimLimit(ctx.tx, ctx.workspaceId, 'core.members');
    return Math.max(0, limit - (await workspaces.seatsUsed(ctx)));
  },
  now: clock,
});

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  workspaces = createWorkspaces(app, createAudit(app, clock), clock);
  teamImport = createTeamImport(config());
});
afterEach(() => {
  limit = null;
  now = new Date('2026-12-01T10:00:00Z');
  vi.restoreAllMocks();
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
/** Ayesha and Noor its admins, and a recruiter, a hiring owner and an interviewer: 3 of its places are used. */
const company = async (name: string) => {
  const { id } = await workspaces.createWorkspace({
    name,
    company: name,
    hiringFocus: 'several',
    synthetic: true,
    creatorUserId: AYESHA,
  });
  await addMember(id, NOOR, 'admin');
  await addMember(id, RANA, 'recruiter');
  await addMember(id, HUDA, 'hiring_owner');
  await addMember(id, LINA, 'interviewer');
  return id;
};
const person = (n: number, changes: Partial<ListedPerson> = {}): ListedPerson => ({
  name: `Person ${n}`,
  email: `person${n}@example.com`,
  role: 'Recruiter',
  groupName: '',
  ...changes,
});
const people = (count: number) => Array.from({ length: count }, (_, n) => person(n + 1));
const bring = (id: string, listed: ListedPerson[]) =>
  as(AYESHA, id, (ctx) => teamImport.bring(ctx, { fileName: 'New recruiters January.xlsx', people: listed }));
const read = async (id: string) => {
  const list = await as(AYESHA, id, (ctx) => teamImport.read(ctx));
  if (!list) throw new Error('no list');
  return list;
};
const prepare = (ctx: WorkspaceContext) =>
  notifications.prepareEmail(ctx, {
    template: 'member-invitation',
    sender: { name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha@example.com', workspace: 'Gulf' },
    data: (token) => ({
      role: 'recruiter',
      scope: null,
      expiresAt: new Date('2026-12-08T10:00:00Z'),
      link: `https://credalent.example/invite?token=${token}`,
    }),
  });
/** What confirming the preview does: these rows (all the ready ones, or the first `count`), with their email prepared. */
const confirm = async (id: string, count = Number.POSITIVE_INFINITY, by = AYESHA) => {
  const list = await read(id);
  const rowIds = list.rows
    .filter((row) => row.problem === null)
    .slice(0, count)
    .map((row) => row.id);
  await as(by, id, async (ctx) => {
    const sealed = await prepare(ctx);
    const emails: PreparedEmails = { recruiter: sealed, admin: sealed };
    await teamImport.start(ctx, { listId: list.id, rowIds, emails });
  });
  return rowIds;
};

type Event = {
  id: string;
  workspace_id: string;
  type: string;
  payload: { rowId: string };
  correlation_id: string | null;
};
const events = async (id: string) => [
  ...(await admin.execute<Event>(
    sql`select id, workspace_id, type, payload, correlation_id from workspaces.outbox where workspace_id = ${id} order by id`,
  )),
];
/** Delivers one message to the worker's consumer, as Service Bus does; how it was settled. */
async function deliver(event: Event, { count = 1, send = sendPrepared as SendPrepared } = {}) {
  const settled: string[] = [];
  const consumer = createConsumer({
    db: app,
    queue: 'notifications',
    handlers: [createTeamInvitationHandler({ ...config(), audit: createAudit(app, clock), send }) as never],
    now: clock,
    // Aborted: a failed message is abandoned at once, not after its back-off.
    signal: AbortSignal.abort(),
  });
  await consumer.handle({
    body: {
      id: event.id,
      type: event.type,
      workspaceId: event.workspace_id,
      payload: event.payload,
      occurredAt: now.toISOString(),
      correlationId: event.correlation_id,
    },
    deliveryCount: count,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async () => void settled.push('deadLetter'),
  });
  return settled[0];
}
const work = async (id: string) => {
  for (const event of await events(id)) await deliver(event);
};

const one = async (query: SQL) => Number([...(await admin.execute<{ n: string }>(query))][0]?.n);
const invited = async (id: string) =>
  [
    ...(await admin.execute<{ email: string }>(
      sql`select email from workspaces.invitation where workspace_id = ${id} order by id`,
    )),
  ].map((row) => row.email);
const queued = (id: string) => one(sql`select count(*) as n from notifications.message where workspace_id = ${id}`);
const emailsOf = (count: number) => people(count).map((p) => p.email);

describe('Scenario: Read and check', () => {
  it('24 people, 3 of them wrong, are stored with their problems; no email or invitation exists, and no file is kept', async () => {
    const id = await company('Read and check');
    await bring(id, [
      ...people(21),
      person(22, { email: 'noura@example' }),
      person(23, { email: 'Rana@example.com' }),
      person(24, { role: '' }),
    ]);
    const { rows, fileName, sending } = await read(id);
    expect(rows).toHaveLength(24);
    expect({ fileName, sending }).toEqual({ fileName: 'New recruiters January.xlsx', sending: false });
    expect(rows.filter((row) => row.problem === null)).toHaveLength(21);
    expect(rows.slice(21).map((row) => row.problem)).toEqual(['email', 'member', 'no_role']);
    expect([await invited(id), await queued(id), await events(id)]).toEqual([[], 0, []]);
    expect(await one(sql`select count(*) as n from files.file where workspace_id = ${id}`)).toBe(0);
  });

  it('each fix is stored, and another file takes the place of the list', async () => {
    const id = await company('Fixes');
    await bring(id, [
      person(1, { email: 'noura@example' }),
      person(2, { role: 'Owner' }),
      person(3),
      person(4, { groupName: 'Sharjah' }),
    ]);
    const { id: listId, rows } = await read(id);
    const fix = (n: number, change: Parameters<TeamImportContract['fix']>[1]['fix']) =>
      as(NOOR, id, (ctx) => teamImport.fix(ctx, { listId, rowId: rows[n]?.id ?? '', fix: change }));
    await fix(0, { email: 'noura@example.com' });
    await fix(1, { role: 'recruiter' });
    await fix(2, { leaveOut: true });
    await fix(3, { groupName: '' });
    expect((await read(id)).rows.map((row) => [row.email, row.problem])).toEqual([
      ['noura@example.com', null],
      ['person2@example.com', null],
      ['person4@example.com', null],
    ]);
    await bring(id, people(2));
    expect((await read(id)).rows).toHaveLength(2);
    // The page still open on the first list changes nothing in the new one.
    await expect(fix(0, { leaveOut: true })).rejects.toThrow(new TeamImportError('changed'));
  });

  it('no more than 500 people, and never none', async () => {
    const id = await company('Too many');
    for (const count of [0, 501])
      await expect(bring(id, people(count))).rejects.toThrow(new TeamImportError('too_many'));
    expect(await as(AYESHA, id, (ctx) => teamImport.read(ctx))).toBeNull();
    await bring(id, people(500));
    expect((await read(id)).rows).toHaveLength(500);
  });
});

describe('Scenario: Only owner and admins, only this workspace', () => {
  // SAFETY: mutation check: removed the authorize calls from teamImport.ts -> the three rows failed (the recruiter's file
  // replaced the list)
  it.each([
    ['a recruiter', RANA],
    ['a hiring owner', HUDA],
    ['an interviewer', LINA],
  ])('%s reads, changes, sends and asks nothing: 403, and nothing is queued', async (_role, who) => {
    const id = await company(`Refused ${who.slice(-1)}`);
    await bring(id, people(2));
    const { id: listId, rows } = await read(id);
    const rowId = rows[0]?.id ?? '';
    const raise = vi.fn(async () => {});
    const attempts: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
      (ctx) => teamImport.read(ctx),
      (ctx) => teamImport.bring(ctx, { fileName: 'x.csv', people: people(1) }),
      (ctx) => teamImport.fix(ctx, { listId, rowId, fix: { leaveOut: true } }),
      (ctx) => teamImport.start(ctx, { listId, rowIds: [rowId], emails: {} }),
      (ctx) => teamImport.invite(ctx, rowId),
      (ctx) => teamImport.giveUp(ctx, rowId),
      (ctx) => teamImport.askForPlaces(ctx, listId, raise),
    ];
    for (const attempt of attempts) await expect(as(who, id, attempt)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await read(id)).rows).toHaveLength(2);
    expect([await events(id), await invited(id), raise.mock.calls]).toEqual([[], [], []]);
  });

  it("another workspace's admin finds no list, changes none and queues nothing", async () => {
    const [mine, theirs] = [await company('Mine'), await company('Theirs')];
    await bring(theirs, people(2));
    const { id: listId, rows } = await read(theirs);
    const rowId = rows[0]?.id ?? '';
    expect(await as(AYESHA, mine, (ctx) => teamImport.read(ctx))).toBeNull();
    for (const attempt of [
      (ctx: WorkspaceContext) => teamImport.fix(ctx, { listId, rowId, fix: { leaveOut: true } }),
      (ctx: WorkspaceContext) => teamImport.start(ctx, { listId, rowIds: [rowId], emails: {} }),
    ])
      await expect(as(AYESHA, mine, attempt)).rejects.toThrow(new TeamImportError('changed'));
    expect(await as(AYESHA, mine, (ctx) => teamImport.invite(ctx, rowId))).toBeNull();
    expect((await read(theirs)).rows).toHaveLength(2);
    expect([await events(mine), await events(theirs)]).toEqual([[], []]);
  });

  // SAFETY: mutation check: disabled row-level security on workspaces.team_import and .team_import_row -> this test failed
  // (the other workspace saw 8 lists)
  it('row-level security hides the list and its rows with the workspace filter removed, and refuses a foreign row', async () => {
    const [mine, theirs] = [await company('Mine RLS'), await company('Theirs RLS')];
    await bring(theirs, people(2));
    for (const [table, theirCount] of [
      ['team_import', 1],
      ['team_import_row', 2],
    ] as const) {
      const all = sql`select count(*) as n from ${sql.identifier('workspaces')}.${sql.identifier(table)}`;
      const seen = (id: string) =>
        withWorkspace(app, id, async (tx) => Number([...(await tx.execute<{ n: string }>(all))][0]?.n));
      expect([table, await seen(mine), await seen(theirs)]).toEqual([table, 0, theirCount]);
      // No workspace open: nothing at all.
      expect(Number([...(await app.execute<{ n: string }>(all))][0]?.n)).toBe(0);
    }
    await expect(
      withWorkspace(app, mine, (tx) =>
        tx.execute(sql`insert into workspaces.team_import_row (id, workspace_id, position, name, email, role, group_name)
          values (${randomUUID()}, ${theirs}, 9, '', 'x@example.com', '', '')`),
      ),
    ).rejects.toThrow(expect.objectContaining({ code: '42501' }));
  });
});

describe('Scenario: Send all', () => {
  it('9 people get one invitation each, with their name, their own link and one email, and the list is empty', async () => {
    const id = await company('Send all');
    limit = 19;
    await bring(id, people(9));
    const rowIds = await confirm(id);
    expect((await read(id)).sending).toBe(true);
    const tokens = new Map<string, string>();
    const [first, ...rest] = await events(id);
    if (!first) throw new Error('nothing was asked for');
    const send: SendPrepared = async (ctx, email) => {
      tokens.set(email.to, email.token);
      await sendPrepared(ctx, email);
    };
    expect(await deliver(first, { send })).toBe('complete');
    // Visible progress.
    expect(await read(id)).toMatchObject({ sending: true, sentTotal: 9, sentCount: 1 });
    for (const event of rest) expect(await deliver(event, { send })).toBe('complete');

    expect(await invited(id)).toEqual(emailsOf(9));
    expect(await queued(id)).toBe(9);
    expect(await read(id)).toMatchObject({ sending: false, sentTotal: 9, sentCount: 9, rows: [] });
    const stored = await admin.execute<Record<string, string>>(
      sql`select email, name, role, channel, request_key, token_hash, invited_by from workspaces.invitation where workspace_id = ${id} order by id`,
    );
    expect([...stored].map((row) => ({ ...row }))).toEqual(
      people(9).map((p, n) => ({
        email: p.email,
        name: p.name,
        role: 'recruiter',
        channel: 'email',
        request_key: rowIds[n],
        token_hash: createHash('sha256')
          .update(tokens.get(p.email) ?? '')
          .digest('hex'),
        invited_by: AYESHA,
      })),
    );
    // The prepared emails are gone with the last row.
    expect(
      await one(sql`select count(*) as n from workspaces.team_import where workspace_id = ${id} and emails is null`),
    ).toBe(1);
  });

  it('no name or email reaches the outbox, the audit log or a log line, and each entry is written last', async () => {
    const logs = (['info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level));
    const id = await company('Nothing personal');
    await bring(id, people(2));
    await confirm(id);
    await work(id);
    const outbox = await events(id);
    expect(outbox.map((event) => [event.type, Object.keys(event.payload)])).toEqual([
      ['TeamInvitationRequested.v1', ['rowId']],
      ['TeamInvitationRequested.v1', ['rowId']],
    ]);
    const entries = [
      ...(await admin.execute<{ action: string; row: string }>(
        sql`select action, row_to_json(e)::text as row from audit.entry e where workspace_id = ${id} order by seq`,
      )),
    ];
    expect(entries.filter((entry) => entry.action === 'member.invited')).toHaveLength(2);
    const written = JSON.stringify([outbox, entries, logs.map((spy) => spy.mock.calls)]);
    for (const secret of ['person1', 'Person 1', 'person2', 'January']) expect(written).not.toContain(secret);
  });

  it('without email the caller gets each link once, nothing is queued, and the channel is the link', async () => {
    const id = await company('Links');
    await bring(id, people(2));
    const { id: listId, rows } = await read(id);
    const rowIds = rows.map((row) => row.id);
    await as(AYESHA, id, (ctx) => teamImport.start(ctx, { listId, rowIds, emails: null }));
    expect(await events(id)).toEqual([]);
    for (const [n, rowId] of rowIds.entries()) {
      const made = await as(AYESHA, id, (ctx) => teamImport.invite(ctx, rowId));
      expect(made?.invitation).toMatchObject({ email: `person${n + 1}@example.com`, channel: 'link' });
      expect((await workspaces.findInvitation(made?.token ?? ''))?.state).toBe('open');
      expect(await as(AYESHA, id, (ctx) => teamImport.invite(ctx, rowId))).toBeNull();
    }
    expect(await queued(id)).toBe(0);
  });
});

describe('Scenario: Places are short', () => {
  it('4 of 10 used and 9 needed: all 9 are refused, the first 6 go in list order and 3 stay', async () => {
    const id = await company('Short');
    await addMember(id, user(7), 'recruiter');
    limit = 10;
    await bring(id, people(9));
    await expect(confirm(id)).rejects.toThrow(new TeamImportError('places'));
    expect(await events(id)).toEqual([]);
    await confirm(id, 6);
    await work(id);
    expect(await invited(id)).toEqual(emailsOf(6));
    expect((await read(id)).rows.map((row) => row.email)).toEqual(emailsOf(9).slice(6));
  });

  it('the same file again after the first 6 went: they are already invited, and only the other 3 are short', async () => {
    const id = await company('Same file');
    limit = 9;
    await bring(id, people(9));
    await confirm(id, 6);
    await work(id);
    await bring(id, people(9));
    const { id: listId, rows } = await read(id);
    expect(rows.map((row) => row.problem)).toEqual([...Array<string>(6).fill('invited'), null, null, null]);
    const raise = vi.fn(async () => {});
    await as(AYESHA, id, (ctx) => teamImport.askForPlaces(ctx, listId, raise));
    expect(raise).toHaveBeenCalledWith(3, listId);
    // An invitation whose link ended holds no place: that person can be invited again.
    now = new Date(now.getTime() + 8 * 24 * 60 * 60_000);
    expect((await read(id)).rows.every((row) => row.problem === null)).toBe(true);
  });

  it('a row with a problem, a row of another list or nobody at all is never sent', async () => {
    const id = await company('Not ready');
    await bring(id, [person(1), person(2, { role: 'Interviewer' })]);
    const { id: listId, rows } = await read(id);
    for (const rowIds of [rows.map((row) => row.id), [randomUUID()], []])
      await expect(as(AYESHA, id, (ctx) => teamImport.start(ctx, { listId, rowIds, emails: {} }))).rejects.toThrow(
        new TeamImportError('changed'),
      );
    expect(await events(id)).toEqual([]);
  });

  it('while a send runs nothing is changed, replaced or sent again; after half an hour what is left can be', async () => {
    const id = await company('Running');
    await bring(id, people(2));
    await confirm(id);
    const { id: listId, rows } = await read(id);
    const leaveOut = () =>
      as(AYESHA, id, (ctx) => teamImport.fix(ctx, { listId, rowId: rows[0]?.id ?? '', fix: { leaveOut: true } }));
    for (const attempt of [leaveOut, () => bring(id, people(1)), () => confirm(id)])
      await expect(attempt()).rejects.toThrow(new TeamImportError('sending'));
    now = new Date(now.getTime() + 31 * 60_000);
    expect(await read(id)).toMatchObject({ sending: false, rows: [{ notSent: 'failed' }, { notSent: 'failed' }] });
    await leaveOut();
    // The lost message that comes after all finds nobody to invite.
    await work(id);
    expect(await invited(id)).toEqual(['person2@example.com']);
  });
});

/** The worker stops once the email is queued, before its transaction commits. */
const stops: SendPrepared = async (ctx, email) => {
  await sendPrepared(ctx, email);
  throw new Error('the worker stopped');
};
const fails: SendPrepared = () => Promise.reject(new Error('down'));

describe('Scenario: Redelivery sends once', () => {
  // SAFETY: mutation check: left the invited row in the list (no deleteRow) and gave the invitation a new request key -> this
  // test failed (two invitations for one person)
  it('the same message again, and a second message for the same person, invite nobody twice', async () => {
    const id = await company('Redelivered');
    await bring(id, people(2));
    await confirm(id);
    const asked = await events(id);
    await work(id);
    for (const event of asked) {
      expect(await deliver(event, { count: 2 })).toBe('complete');
      // The relay sent it twice under two ids: the inbox does not know the second.
      expect(await deliver({ ...event, id: randomUUID() })).toBe('complete');
    }
    expect(await invited(id)).toEqual(emailsOf(2));
    expect(await queued(id)).toBe(2);
  });

  it('two copies at the same moment invite once', async () => {
    const id = await company('At once');
    await bring(id, people(1));
    await confirm(id);
    const [event] = await events(id);
    if (!event) throw new Error('nothing was asked for');
    await Promise.all([deliver(event), deliver({ ...event, id: randomUUID() })]);
    expect(await invited(id)).toEqual(['person1@example.com']);
  });

  it('a worker that stops half way leaves nothing half done: the next delivery sends the person once', async () => {
    const id = await company('Half way');
    await bring(id, people(1));
    await confirm(id);
    const [event] = await events(id);
    if (!event) throw new Error('nothing was asked for');
    expect(await deliver(event, { send: stops })).toBe('abandon');
    expect([await invited(id), await queued(id), (await read(id)).sending]).toEqual([[], 0, true]);
    expect(await deliver(event, { count: 2 })).toBe('complete');
    expect([await invited(id), await queued(id)]).toEqual([['person1@example.com'], 1]);
  });

  it('one that fails to the last delivery stays in the list, says so, and can be sent again', async () => {
    const id = await company('Failed');
    await bring(id, people(1));
    await confirm(id);
    const [event] = await events(id);
    if (!event) throw new Error('nothing was asked for');
    expect(await deliver(event, { count: MAX_DELIVERIES, send: fails })).toBe('deadLetter');
    expect(await read(id)).toMatchObject({
      sending: false,
      sentCount: 0,
      rows: [{ notSent: 'failed', problem: null }],
    });
    now = new Date(now.getTime() + 1000);
    await confirm(id);
    await work(id);
    expect(await invited(id)).toEqual(['person1@example.com']);
  });
});

describe('Scenario: Checked again at send time', () => {
  // SAFETY: mutation check: counted only active members as the team in teamImport.ts -> this test failed
  it('someone paused is still on the team: flagged in the list, and not sent when paused meanwhile', async () => {
    const id = await company('Paused person');
    const pause = () =>
      admin.execute(
        sql`update workspaces.member set status = 'paused' where workspace_id = ${id} and user_id = ${user(8)}`,
      );
    EMAILS.set(user(8), 'sami@example.com');
    await bring(id, [person(1, { email: 'sami@example.com' }), person(2)]);
    await confirm(id);
    await addMember(id, user(8), 'recruiter');
    await pause();
    await work(id);
    expect(await invited(id)).toEqual(['person2@example.com']);
    expect((await read(id)).rows).toMatchObject([{ email: 'sami@example.com', problem: 'member', notSent: 'check' }]);
  });

  it('a person who became a member meanwhile is not sent', async () => {
    const id = await company('Joined');
    await bring(id, [person(1), person(2, { email: 'sami@example.com' })]);
    await confirm(id);
    EMAILS.set(user(8), 'sami@example.com');
    await addMember(id, user(8), 'recruiter');
    await work(id);
    expect(await invited(id)).toEqual(['person1@example.com']);
    expect((await read(id)).rows).toMatchObject([{ email: 'sami@example.com', problem: 'member', notSent: 'check' }]);
  });

  // SAFETY: mutation check: removed the places check from invite() -> this test failed (3 invited with 2 places); with it
  // counting only the row itself (`1 > free`) -> this test failed (the last in the list was invited before the first)
  it('when places ran out the first in the list go, whatever order the messages come in, and the rest say why', async () => {
    const id = await company('Ran out');
    limit = 6;
    await bring(id, people(3));
    await confirm(id);
    limit = 5;
    for (const event of (await events(id)).toReversed()) await deliver(event);
    // The last person's turn came first, when two before them still waited for the two places left.
    expect((await invited(id)).toSorted()).toEqual(emailsOf(2));
    expect((await read(id)).rows).toMatchObject([{ email: 'person3@example.com', notSent: 'places' }]);
    expect(await as(AYESHA, id, (ctx) => workspaces.seatsUsed(ctx))).toBe(5);
  });

  it('two different people at the same moment, with one place left, get one invitation between them', async () => {
    const id = await company('Last place');
    limit = 5;
    await bring(id, people(2));
    await confirm(id);
    limit = 4;
    await Promise.all((await events(id)).map((event) => deliver(event)));
    expect(await invited(id)).toEqual(['person1@example.com']);
    expect((await read(id)).rows).toMatchObject([{ email: 'person2@example.com', notSent: 'places' }]);
    expect(await as(AYESHA, id, (ctx) => workspaces.seatsUsed(ctx))).toBe(4);
  });

  // SAFETY: mutation check: gave checkRows no open invitations -> this test and "the same file again" failed (3 invitations)
  it('a person invited another way meanwhile gets no second invitation', async () => {
    const id = await company('Invited meanwhile');
    await bring(id, people(2));
    await confirm(id);
    await as(NOOR, id, (ctx) =>
      workspaces.inviteMembers(ctx, {
        emails: ['person1@example.com'],
        role: 'recruiter',
        title: null,
        jobIds: [],
        clientIds: [],
        requestKey: randomUUID(),
      }),
    );
    await work(id);
    expect(await invited(id)).toEqual(emailsOf(2));
    expect((await read(id)).rows).toMatchObject([
      { email: 'person1@example.com', problem: 'invited', notSent: 'check' },
    ]);
  });

  // SAFETY: mutation check: took the sender's stored membership and role as an active admin's in
  // createTeamInvitationHandler -> the first two rows failed (2 invited);
  // let a paused member through there -> the third failed
  it.each([
    ['is no longer an admin', sql`role = 'recruiter'`],
    ['was removed', sql`status = 'removed'`],
    ['was paused', sql`status = 'paused'`],
  ])('when the sender %s nobody is invited and each row says why', async (_case, change) => {
    const id = await company(`Sender ${_case}`);
    await bring(id, people(2));
    await confirm(id, undefined, NOOR);
    await admin.execute(sql`update workspaces.member set ${change} where workspace_id = ${id} and user_id = ${NOOR}`);
    await work(id);
    expect([await invited(id), await queued(id)]).toEqual([[], 0]);
    expect((await read(id)).rows.map((row) => row.notSent)).toEqual(['sender', 'sender']);
  });

  it('a paused workspace invites nobody', async () => {
    const id = await company('Paused');
    await bring(id, people(1));
    await confirm(id);
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${id}`);
    await work(id);
    expect(await invited(id)).toEqual([]);
    await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${id}`);
    expect((await read(id)).rows).toMatchObject([{ notSent: 'paused' }]);
  });
});

describe('Scenario: Ask for more places', () => {
  it('one support request holds the number and no name or email; asking again raises no second, by anyone', async () => {
    const support = createSupport(workspaces, createAudit(app, clock), clock);
    const id = await company('Ask');
    limit = 9;
    await bring(id, people(9));
    const { id: listId } = await read(id);
    const ask = (who: string) =>
      as(who, id, (ctx) =>
        teamImport.askForPlaces(ctx, listId, (places, requestKey) =>
          support.create(ctx, {
            requestKey,
            subject: 'account',
            title: `${places} more places`,
            text: 'More',
            stuck: 'slow',
          }),
        ),
      );
    await ask(AYESHA);
    await ask(AYESHA);
    await ask(NOOR);
    const requests = [
      ...(await admin.execute<{ workspace_id: string; title: string; row: string }>(
        sql`select workspace_id, title, row_to_json(r)::text as row from support.request r where workspace_id = ${id}`,
      )),
    ];
    expect(requests.map((r) => [r.workspace_id, r.title])).toEqual([[id, '3 more places']]);
    expect(requests[0]?.row).not.toMatch(/person|@/i);
    expect((await read(id)).askedPlaces).toBe(3);
  });

  it('a list that is not short asks nothing', async () => {
    const id = await company('Enough');
    limit = 20;
    await bring(id, people(2));
    const { id: listId } = await read(id);
    const raise = vi.fn(async () => {});
    await expect(as(AYESHA, id, (ctx) => teamImport.askForPlaces(ctx, listId, raise))).rejects.toThrow(
      new TeamImportError('changed'),
    );
    expect(raise).not.toHaveBeenCalled();
  });
});

describe('Scenario: Kept for 30 days', () => {
  it('3 people not sent are there on day 29 after the send and deleted after day 30, and no other list is', async () => {
    const [id, other] = [await company('Kept'), await company('Newer')];
    limit = 9;
    await bring(id, people(9));
    now = new Date('2026-12-05T10:00:00Z');
    await confirm(id, 6);
    await work(id);
    const purge = createTeamImportPurge({ db: app, workspaceIds: async () => [id, other], now: clock });
    now = new Date('2027-01-03T10:00:00Z');
    await bring(other, people(1));
    expect(await purge()).toEqual({ deleted: 0, failed: 0 });
    expect((await read(id)).rows).toHaveLength(3);
    now = new Date('2027-01-04T10:00:01Z');
    expect(await purge()).toEqual({ deleted: 1, failed: 0 });
    expect(await as(AYESHA, id, (ctx) => teamImport.read(ctx))).toBeNull();
    expect(await one(sql`select count(*) as n from workspaces.team_import_row where workspace_id = ${id}`)).toBe(0);
    expect((await read(other)).rows).toHaveLength(1);
    // The invitations sent stay.
    expect(await invited(id)).toEqual(emailsOf(6));
  });
});

describe('Feature: A list puts people in their group (AIV-P2-216)', () => {
  it('a row that names a group is invited into it (AIV-P2-216)', async () => {
    const id = await company('Import into a group');
    const made = await as(AYESHA, id, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Dubai technology', leaderUserId: RANA }),
    );
    await bring(id, [person(1, { groupName: ' dubai  Technology ' }), person(2)]);
    await confirm(id);
    await work(id);
    const sent = await as(AYESHA, id, (ctx) => workspaces.listInvitations(ctx));
    expect(Object.fromEntries(sent.map((i) => [i.email, i.groupId]))).toEqual({
      'person1@example.com': made.id,
      'person2@example.com': null,
    });
  });
});
