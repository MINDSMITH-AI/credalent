import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { storeNotification } from '@credalent/notifications/composition';
import { createDb, withCandidateAccount, withWorkspace, type Db, type Tx } from '@credalent/db';
import { log } from '@credalent/observability';
import { SupportError, type SupportConsole, type SupportContract, type TeamReply } from '@credalent/support';
import {
  createSupport,
  createSupportConsole,
  createSupportPurge,
  createCandidateQuestions,
} from '@credalent/support/composition';
import { WorkspacePausedError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { activeMemberAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-184: support requests and their conversation, against real PostgreSQL as the non-owner aivera_app role under
// the tenant policies (ADR-028). Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const OMAR = '0190d4a2-0000-7000-8000-00000000b0a1'; // Omar Agency, admin of Gulf Talent Partners
const LAYLA = '0190d4a2-0000-7000-8000-00000000b0a2'; // Layla Haddad, recruiter
const FAROUK = '0190d4a2-0000-7000-8000-00000000b0a3'; // Omar Farouk, another recruiter
const HUDA = '0190d4a2-0000-7000-8000-00000000b0a4'; // Huda Client, hiring owner
const TARIQ = '0190d4a2-0000-7000-8000-00000000b0b1'; // Tariq Agency, admin of Harbour Talent
const PIA = '0190d4a2-0000-7000-8000-00000000b0f1'; // operator
const THEO = '0190d4a2-0000-7000-8000-00000000b0f2'; // operator

/** A Gulf time in November 2026; the 24th is a Tuesday. */
const gulfTime = (day: number, time: string) => new Date(`2026-11-${day}T${time}:00+04:00`);
let now = gulfTime(24, '10:00');
const clock = () => now;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let support: SupportContract;
let team: SupportConsole;
let gulf: string;
let harbour: string;
/** What the notification hook was told, and whether it saw the reply in its own transaction. */
let replies: (TeamReply & { stored: number })[] = [];
let hookFails = false;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = gulf) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const input = (over: Record<string, unknown> = {}) => ({
  requestKey: crypto.randomUUID(),
  subject: 'broken',
  title: 'Cannot open any job',
  text: 'Synthetic: the jobs page stays empty.',
  stuck: 'stuck',
  ...over,
});
const ask = (userId = LAYLA, over: Record<string, unknown> = {}, workspaceId = gulf) =>
  as(userId, (ctx) => support.create(ctx, input(over)), workspaceId);
const read = (userId: string, requestId: string, workspaceId = gulf) =>
  as(userId, (ctx) => support.get(ctx, requestId), workspaceId);
const reply = (userId: string, requestId: string, text = 'Synthetic reply.', key: string = crypto.randomUUID()) =>
  as(userId, (ctx) => support.reply(ctx, requestId, { key, text }));
const teamReply = (requestId: string, solve = false, operator = PIA) =>
  team.replyAsTeam(operator, requestId, { key: crypto.randomUUID(), text: 'Synthetic answer.', solve });

const notFound = new SupportError('not_found');
const rows = async (query: ReturnType<typeof sql>) => [...(await admin.execute<Record<string, unknown>>(query))];
const entries = (requestId: string) =>
  rows(sql`select action, actor_type, actor_id, note, before, after from audit.entry
    where subject_type = 'support_request' and subject_id = ${requestId} order by seq`);
const platformEntries = (requestId: string) =>
  rows(sql`select action, actor_id, note, after from audit.platform_entry where subject_id = ${requestId}
    order by occurred_at, id`);
const indexRow = async (requestId: string) =>
  (await rows(sql`select * from support.request_index where request_id = ${requestId}`))[0];
const count = async (table: 'request' | 'message' | 'request_index') =>
  (await rows(sql`select count(*)::int as n from ${sql.identifier('support')}.${sql.identifier(table)}`))[0]?.['n'];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 5 });
  audit = createAudit(app, clock);
  workspaces = createWorkspaces(app, audit);
  support = createSupport(workspaces, audit, clock);
  team = createSupportConsole(app, audit, {
    isActiveMember: activeMemberAsSystem,
    onCandidateReply: async () => undefined,
    onTeamReply: async (tx: Tx, told) => {
      const [found] = await tx.execute<{ n: number }>(
        sql`select count(*)::int as n from support.message where id = ${told.messageId}`,
      );
      replies.push({ ...told, stored: found?.n ?? 0 });
      if (hookFails) throw new Error('notification not stored');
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
    [FAROUK, 'recruiter'],
    [HUDA, 'hiring_owner'],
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
  now = gulfTime(24, '10:00');
  replies = [];
  hookFails = false;
  await admin.execute(sql`truncate support.request, support.message, support.request_index, support.problem,
    support.candidate_request, support.candidate_message,
    support.problem_follower, support.problem_follower_index, notifications.notification`);
});

describe('Scenario: A request is created once', () => {
  it('two sends with one request key make one "received" request, audited with ids only', async () => {
    const values = input();
    const [first, second] = await Promise.all([values, values].map((v) => as(LAYLA, (ctx) => support.create(ctx, v))));
    expect(second).toEqual(first);
    expect(first).toMatchObject({ status: 'received', assigneeUserId: null, dueAt: gulfTime(24, '11:00') });
    expect(first?.number).toMatch(/^CR-\d{4,}$/);
    expect(await count('request')).toBe(1);
    expect(await count('request_index')).toBe(1);
    expect(await entries(first?.id ?? '')).toEqual([
      {
        action: 'support.request_created',
        actor_type: 'user',
        actor_id: LAYLA,
        note: null,
        before: null,
        after: { status: 'received' },
      },
    ]);
  });

  it('requests made at once get different numbers', async () => {
    const made = await Promise.all(Array.from({ length: 12 }, () => ask()));
    expect(new Set(made.map((r) => r.number)).size).toBe(12);
  });

  it('a workspace member of any role may ask, but nobody from a suspended workspace (AIV-P2-037)', async () => {
    await expect(ask(HUDA)).resolves.toMatchObject({ askerUserId: HUDA });
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${gulf}`);
    try {
      await expect(ask(HUDA)).rejects.toBeInstanceOf(WorkspacePausedError);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
    }
  });

  it('the audit entry is last: when it fails, nothing is stored', async () => {
    const broken = createSupport(workspaces, { record: () => Promise.reject(new Error('audit down')) }, clock);
    await expect(as(LAYLA, (ctx) => broken.create(ctx, input()))).rejects.toThrow('audit down');
    expect(await count('request')).toBe(0);
    expect(await count('request_index')).toBe(0);
  });
});

const list = (userId: string, scope: 'mine' | 'workspace', page?: number) =>
  as(userId, (ctx) => support.list(ctx, { scope, ...(page && { page }) }));

describe('Scenario: Only the asker and admins read it', () => {
  // SAFETY: mutation check: dropped the asker-or-admin check in member.ts `mine` -> this test failed
  it('Layla and Omar Agency read it; another recruiter, a hiring owner and another workspace get not found', async () => {
    const { id } = await ask();
    await expect(read(LAYLA, id)).resolves.toMatchObject({ request: { id } });
    await expect(read(OMAR, id)).resolves.toMatchObject({ request: { id } });
    for (const userId of [FAROUK, HUDA]) await expect(read(userId, id)).rejects.toThrow(notFound);
    await expect(read(TARIQ, id, harbour)).rejects.toThrow(notFound);
    await expect(reply(FAROUK, id)).rejects.toThrow(notFound);
    await expect(as(FAROUK, (ctx) => support.close(ctx, id))).rejects.toThrow(notFound);
    await expect(as(FAROUK, (ctx) => support.removeText(ctx, id, null))).rejects.toThrow(notFound);
  });

  it('an admin lists the workspace’s requests, everyone else their own, 10 a page', async () => {
    for (let i = 0; i < 11; i++) await ask();
    await ask(FAROUK);
    await ask(TARIQ, {}, harbour);
    await expect(list(LAYLA, 'mine')).resolves.toMatchObject({ total: 11, page: 1 });
    expect((await list(LAYLA, 'mine')).requests).toHaveLength(10);
    expect((await list(LAYLA, 'mine', 2)).requests).toHaveLength(1);
    await expect(list(OMAR, 'workspace')).resolves.toMatchObject({ total: 12 });
    await expect(list(OMAR, 'mine')).resolves.toMatchObject({ total: 0 });
    await expect(list(LAYLA, 'workspace')).rejects.toThrow('Forbidden');
  });

  // SAFETY: mutation check: DISABLE ROW LEVEL SECURITY on support.request added to 0001_force_rls -> this test failed
  it('a read with the repository filter removed returns no row', async () => {
    const { id } = await ask();
    await reply(LAYLA, id);
    for (const table of ['request', 'message'] as const) {
      const all = sql`select id from ${sql.identifier('support')}.${sql.identifier(table)}`;
      expect([...(await withWorkspace(app, harbour, (tx) => tx.execute(all)))]).toEqual([]);
      expect([...(await app.execute(all))]).toEqual([]);
      expect([...(await withWorkspace(app, gulf, (tx) => tx.execute(all)))]).toHaveLength(1);
    }
  });
});

describe('a workspace admin acts on a colleague’s request', () => {
  it('replies, answers "Is it solved?", rates and closes', async () => {
    const { id } = await ask();
    await reply(OMAR, id);
    await team.solveAsTeam(PIA, id);
    await as(OMAR, (ctx) => support.answerSolved(ctx, id, false));
    await team.solveAsTeam(PIA, id);
    await as(OMAR, (ctx) => support.answerSolved(ctx, id, true));
    await expect(as(OMAR, (ctx) => support.rate(ctx, id, 'poor'))).resolves.toMatchObject({ rating: 'poor' });
    const other = await ask();
    await expect(as(OMAR, (ctx) => support.close(ctx, other.id))).resolves.toMatchObject({ status: 'closed' });
  });
});

describe('Scenario: Team notes stay with the team', () => {
  // SAFETY: mutation check: removed the `ne(message.kind, 'note')` filter from the member's messages -> this test failed
  it('no read for a workspace member returns a note', async () => {
    const asked = await ask();
    await team.noteAsTeam(PIA, asked.id, { key: crypto.randomUUID(), text: 'Synthetic note: check the logs.' });
    for (const userId of [LAYLA, OMAR]) {
      const seen = await read(userId, asked.id);
      expect(seen.messages).toEqual([]);
      expect(JSON.stringify(seen)).not.toContain('check the logs');
    }
    expect(JSON.stringify(await as(LAYLA, (ctx) => support.list(ctx, { scope: 'mine' })))).not.toContain('check the');
    // A note changes nothing the asker sees, and tells nobody.
    expect((await read(LAYLA, asked.id)).request).toEqual(asked);
    expect(replies).toEqual([]);
    expect((await team.getRequestAsTeam(PIA, asked.id)).messages).toMatchObject([
      { kind: 'note', authorUserId: PIA, text: 'Synthetic note: check the logs.' },
    ]);
  });
});

describe('Scenario: Text can be removed', () => {
  it('a removed message has no text, and the removal is audited', async () => {
    const { id } = await ask();
    const { messageId } = await reply(LAYLA, id, 'Synthetic: a name typed by mistake.');
    await as(OMAR, (ctx) => support.removeText(ctx, id, messageId));
    await as(OMAR, (ctx) => support.removeText(ctx, id, messageId));
    expect((await read(LAYLA, id)).messages).toMatchObject([{ id: messageId, text: null }]);
    expect(await rows(sql`select body from support.message where id = ${messageId}`)).toEqual([{ body: null }]);
    expect((await entries(id)).filter((e) => e['action'] === 'support.message_removed')).toMatchObject([
      { actor_id: OMAR, after: { messageId }, note: null },
    ]);
  });

  it("the request's own title and text go too; a team note is not the member's to remove", async () => {
    const { id } = await ask();
    const note = await team.noteAsTeam(PIA, id, { key: crypto.randomUUID(), text: 'Synthetic note.' });
    await expect(as(LAYLA, (ctx) => support.removeText(ctx, id, note.messageId))).rejects.toThrow(notFound);
    await as(LAYLA, (ctx) => support.removeText(ctx, id, null));
    expect((await read(OMAR, id)).request).toMatchObject({ title: null, text: null });
  });
});

describe('Scenario: Only allowed context', () => {
  it.each([
    ['a field outside the allow-list', { context: { email: 'sara@example.com' } }],
    ['a page with a query string', { context: { page: '/app/candidates?q=sara' } }],
    ['a field outside the request', { candidateName: 'Sara Al Qahtani' }],
  ])('%s is refused and nothing is stored', async (_name, over) => {
    const refusal = await ask(LAYLA, over).catch((error: unknown) => error);
    expect(refusal).toEqual(new SupportError('invalid_input'));
    expect(String(refusal)).not.toMatch(/sara/i);
    expect(await count('request')).toBe(0);
  });

  it('keeps the allowed context', async () => {
    const context = { page: '/app/jobs', browser: 'Firefox 133', jobId: crypto.randomUUID() };
    const { id } = await ask(LAYLA, { context });
    expect((await read(LAYLA, id)).request.context).toEqual(context);
  });
});

describe('Scenario: Status moves in order', () => {
  it('a fixed request reopens to "working"; yes closes it, it is rated, and "closed" takes no new message', async () => {
    const { id } = await ask();
    const solved = (answer: boolean) => as(LAYLA, (ctx) => support.answerSolved(ctx, id, answer));
    await expect(solved(true)).rejects.toThrow(new SupportError('not_fixed'));
    await expect(as(LAYLA, (ctx) => support.rate(ctx, id, 'great'))).rejects.toThrow(new SupportError('not_closed'));
    await team.solveAsTeam(PIA, id);
    await expect(solved(false)).resolves.toMatchObject({ status: 'working' });
    await teamReply(id, true);
    await expect(solved(true)).resolves.toMatchObject({ status: 'closed', closedAt: now });
    await solved(true);
    await expect(as(LAYLA, (ctx) => support.rate(ctx, id, 'great'))).resolves.toMatchObject({ rating: 'great' });
    const closed = new SupportError('closed');
    await expect(reply(LAYLA, id)).rejects.toThrow(closed);
    await expect(teamReply(id)).rejects.toThrow(closed);
    await expect(team.noteAsTeam(PIA, id, { key: crypto.randomUUID(), text: 'Late.' })).rejects.toThrow(closed);
    await expect(team.solveAsTeam(PIA, id)).rejects.toThrow(closed);
    expect((await entries(id)).map((e) => e['action'])).toEqual([
      'support.request_created',
      'support.request_solved',
      'support.request_reopened',
      'support.request_solved',
      'support.request_closed',
      'support.request_rated',
    ]);
    expect(await indexRow(id)).toMatchObject({ status: 'closed', team_replies: 1, rating: 'great' });
  });

  it('the asker closes their own request', async () => {
    const { id } = await ask();
    await expect(as(LAYLA, (ctx) => support.close(ctx, id))).resolves.toMatchObject({ status: 'closed' });
  });
});

describe('the team answers', () => {
  it('"Send, wait for them" stores one message twice pressed, the first answer time and one hook call', async () => {
    const { id } = await ask();
    now = gulfTime(24, '10:20');
    const send = { key: crypto.randomUUID(), text: 'Synthetic answer.', solve: false };
    const [a, b] = await Promise.all([team.replyAsTeam(PIA, id, send), team.replyAsTeam(PIA, id, send)]);
    expect(b).toEqual(a);
    expect((await read(LAYLA, id)).messages).toMatchObject([{ kind: 'team', authorUserId: PIA }]);
    expect((await read(LAYLA, id)).request).toMatchObject({ status: 'working', waiting: true, firstAnsweredAt: now });
    expect(replies).toEqual([
      { workspaceId: gulf, requestId: id, askerUserId: LAYLA, messageId: a.messageId, stored: 1 },
    ]);
    expect((await platformEntries(id)).map((e) => e['action'])).toEqual(['support.team_replied']);
    expect((await entries(id)).at(-1)).toMatchObject({
      action: 'support.team_replied',
      actor_type: 'operator',
      actor_id: PIA,
      after: { messageId: a.messageId, status: 'working' },
    });
    await reply(LAYLA, id);
    expect((await read(LAYLA, id)).request).toMatchObject({ status: 'working', waiting: false });
  });

  it('"Mark as solved" tells the asker once, as a reply does', async () => {
    const { id } = await ask();
    await team.solveAsTeam(PIA, id);
    await team.solveAsTeam(PIA, id);
    expect(replies).toEqual([{ workspaceId: gulf, requestId: id, askerUserId: LAYLA, messageId: null, stored: 0 }]);
  });

  it('a notification that cannot be stored keeps the reply from being sent', async () => {
    const { id } = await ask();
    hookFails = true;
    await expect(teamReply(id)).rejects.toThrow('notification not stored');
    expect(await count('message')).toBe(0);
    expect((await indexRow(id))?.['status']).toBe('received');
  });

  // SAFETY: mutation check: removed recordPlatform from console.ts `record` -> this test and the reply test failed
  it('an operator’s action is in both logs, ids only, or nothing happens', async () => {
    const { id } = await ask();
    await team.takeRequest(PIA, id);
    expect(await platformEntries(id)).toEqual([
      {
        action: 'support.request_assigned',
        actor_id: PIA,
        note: null,
        after: { assigneeUserId: PIA, workspaceId: gulf },
      },
    ]);
    const broken = createSupportConsole(
      app,
      { record: () => Promise.reject(new Error('audit down')), recordPlatform: audit.recordPlatform },
      { isActiveMember: activeMemberAsSystem, onCandidateReply: async () => undefined, now: clock },
    );
    await expect(broken.assignRequest(PIA, id, THEO)).rejects.toThrow('audit down');
    expect((await indexRow(id))?.['assignee_user_id']).toBe(PIA);
    expect(await platformEntries(id)).toHaveLength(1);
  });
});

/** Three open requests with 12, 38 and 150 support minutes left at Tuesday 14:00, from two workspaces. */
async function three() {
  now = gulfTime(24, '13:12');
  const twelve = await ask(LAYLA);
  now = gulfTime(24, '12:30');
  const hundredFifty = await ask(FAROUK, { stuck: 'slow' });
  now = gulfTime(24, '13:38');
  const thirtyEight = await ask(TARIQ, {}, harbour);
  now = gulfTime(24, '14:00');
  return [twelve, thirtyEight, hundredFifty] as const;
}

describe('the one list', () => {
  // SAFETY: mutation check: read each listed row with db.transaction, outside its workspace scope -> this test failed
  it('orders every workspace’s requests by the least support time left, with filters and counts', async () => {
    const [a, b, c] = await three();
    const all = await team.listRequests(PIA);
    expect(all.requests.map((r) => [r.id, r.minutesLeft])).toEqual([
      [a.id, 12],
      [b.id, 38],
      [c.id, 150],
    ]);
    expect(all.requests.map((r) => r.workspaceId)).toEqual([gulf, harbour, gulf]);
    expect(all.counts).toEqual({ all: 3, new: 3, mine: 0, waiting: 0, solved: 0 });
    await team.takeRequest(PIA, c.id);
    await teamReply(b.id);
    const ids = async (filter: string) => (await team.listRequests(PIA, { filter })).requests.map((r) => r.id);
    expect(await ids('new')).toEqual([a.id, c.id]);
    expect(await ids('mine')).toEqual([c.id]);
    expect(await ids('waiting')).toEqual([b.id]);
    // Waiting for the asker goes to the bottom; fixed and closed leave the list.
    expect(await ids('all')).toEqual([a.id, c.id, b.id]);
    await team.solveAsTeam(PIA, a.id);
    await as(FAROUK, (ctx) => support.close(ctx, c.id));
    expect((await team.listRequests(PIA)).counts).toEqual({ all: 1, new: 0, mine: 0, waiting: 1, solved: 2 });
    expect((await ids('solved')).toSorted()).toEqual([a.id, c.id].toSorted());
  });

  // AIV-P2-245. SAFETY: mutation check: made the queue's `company` filter undefined -> this test failed
  it('a company’s requests are its own only, open and solved, and never a candidate’s question', async () => {
    const [a, b, c] = await three();
    await withCandidateAccount(app, '0190d4a2-0000-7000-8000-00000000b552', (tx) =>
      createCandidateQuestions(tx, '0190d4a2-0000-7000-8000-00000000b552', clock).ask({
        requestKey: crypto.randomUUID(),
        text: 'Synthetic upload stops',
      }),
    );
    const of = (workspaceId: string, filter = 'all') => team.listRequests(PIA, { workspaceId, filter });
    expect((await of(harbour)).requests.map((r) => r.id)).toEqual([b.id]);
    expect((await of(harbour)).counts).toEqual({ all: 1, new: 1, mine: 0, waiting: 0, solved: 0 });
    await team.solveAsTeam(PIA, a.id);
    expect((await of(gulf)).requests.map((r) => r.id)).toEqual([c.id]);
    expect((await of(gulf, 'solved')).requests.map((r) => r.id)).toEqual([a.id]);
    expect((await of(gulf)).total).toBe(1);
    await expect(of('gulf')).rejects.toThrow(SupportError);
  });

  it('search finds requests of every workspace by number or title words, open ones first, with no text', async () => {
    const [a, b, c] = await three();
    const ids = async (term: string) => (await team.search(term, 6)).map((r) => r.id);
    expect(await ids(a.number)).toEqual([a.id]);
    expect(await ids(b.number.replace('CR-', 'cr '))).toEqual([b.id]);
    now = gulfTime(24, '11:00');
    await team.solveAsTeam(PIA, a.id);
    const found = await team.search('OPEN ANY', 6);
    expect(found.map((r) => r.id).toSorted()).toEqual([a.id, b.id, c.id].toSorted());
    expect(found.at(-1)).toMatchObject({ id: a.id, status: 'fixed' });
    expect(found[0]).not.toHaveProperty('text');
    expect(await ids('stays empty')).toEqual([]);
    expect(await ids('100%')).toEqual([]);

    // A candidate's question is found in the account's own scope, by how the account id ends and never who asked.
    const SARA = '0190d4a2-0000-7000-8000-00000000b551';
    await withCandidateAccount(app, SARA, (tx) =>
      createCandidateQuestions(tx, SARA, clock).ask({
        requestKey: crypto.randomUUID(),
        text: 'Synthetic upload stops',
      }),
    );
    expect(await team.search('upload stops', 6)).toMatchObject([
      { askerUserId: null, workspaceId: null, candidate: { ending: '551' } },
    ]);

    // The solved one with that number stays first, however many open titles hold the same digits.
    const digits = a.number.slice(3);
    for (let i = 0; i < 6; i++) await ask(LAYLA, { title: `See ${digits}` });
    expect((await ids(digits))[0]).toBe(a.id);
  });

  it('shows 10 a page', async () => {
    for (let i = 0; i < 11; i++) await ask();
    expect((await team.listRequests(PIA)).requests).toHaveLength(10);
    await expect(team.listRequests(PIA, { page: 2 })).resolves.toMatchObject({ total: 11, page: 2 });
    expect((await team.listRequests(PIA, { page: 2 })).requests).toHaveLength(1);
  });

  // SAFETY: mutation check: removed the record() call from getRequestAsTeam -> this test failed
  it('lists titles only, and reading a request’s text is audited in both logs or not done', async () => {
    const { id } = await ask();
    const [listed] = (await team.listRequests(PIA)).requests;
    expect(listed).toMatchObject({ id, title: 'Cannot open any job' });
    expect(listed).not.toHaveProperty('text');
    expect(await platformEntries(id)).toEqual([]);
    await expect(team.getRequestAsTeam(PIA, id)).resolves.toMatchObject({
      request: { text: 'Synthetic: the jobs page stays empty.' },
    });
    expect(await platformEntries(id)).toEqual([
      { action: 'support.request_viewed', actor_id: PIA, note: null, after: { workspaceId: gulf } },
    ]);
    expect((await entries(id)).at(-1)).toMatchObject({
      action: 'support.request_viewed',
      actor_type: 'operator',
      actor_id: PIA,
      note: null,
      after: null,
    });
    const broken = createSupportConsole(
      app,
      { record: () => Promise.reject(new Error('audit down')), recordPlatform: audit.recordPlatform },
      { isActiveMember: activeMemberAsSystem, onCandidateReply: async () => undefined, now: clock },
    );
    await expect(broken.getRequestAsTeam(PIA, id)).rejects.toThrow('audit down');
    expect(await platformEntries(id)).toHaveLength(1);
  });

  // SAFETY: mutation check: moved the closed check in assignRequest after the same-assignee return -> this test failed
  it('a closed request cannot be passed on, not even to who holds it', async () => {
    const { id } = await ask();
    await team.assignRequest(PIA, id, THEO);
    await as(LAYLA, (ctx) => support.close(ctx, id));
    for (const to of [THEO, PIA])
      await expect(team.assignRequest(PIA, id, to)).rejects.toThrow(new SupportError('closed'));
    expect((await indexRow(id))?.['assignee_user_id']).toBe(THEO);
  });

  // SAFETY: mutation check: set updatedAt again in assignRequest, then in take -> this test failed each time
  it('taking and passing on leave the asker’s "latest change" alone', async () => {
    const asked = await ask();
    now = gulfTime(24, '10:30');
    await team.takeRequest(PIA, asked.id);
    await team.assignRequest(PIA, asked.id, THEO);
    expect((await read(LAYLA, asked.id)).request.updatedAt).toEqual(asked.updatedAt);
  });

  it('an unknown request is not found', async () => {
    await expect(team.getRequestAsTeam(PIA, crypto.randomUUID())).rejects.toThrow(notFound);
    await expect(team.takeRequest(PIA, crypto.randomUUID())).rejects.toThrow(notFound);
  });

  // SAFETY: mutation check: removed `isNull(request.assigneeUserId)` from take -> this test failed
  it('two operators taking at once: one has it and the other reads who', async () => {
    for (let i = 0; i < 5; i++) {
      const { id } = await ask();
      const taken = await Promise.all([team.takeRequest(PIA, id), team.takeRequest(THEO, id)]);
      expect(taken.filter((t) => t.taken)).toHaveLength(1);
      expect(taken[0]?.assigneeUserId).toBe(taken[1]?.assigneeUserId);
      expect(await entries(id)).toHaveLength(2); // created, assigned once
      expect(await platformEntries(id)).toHaveLength(1);
    }
  });

  it('a request is passed to any operator, unassigned or not, and the open counts follow', async () => {
    const first = await ask();
    const second = await ask();
    await team.assignRequest(PIA, first.id, THEO);
    await team.assignRequest(PIA, second.id, PIA);
    await expect(team.openCounts()).resolves.toEqual({ [THEO]: 1, [PIA]: 1 });
    await team.assignRequest(PIA, second.id, THEO);
    await expect(team.openCounts()).resolves.toEqual({ [THEO]: 2 });
    expect((await read(LAYLA, second.id)).request.assigneeUserId).toBe(THEO);
    expect((await platformEntries(second.id)).map((e) => e['after'])).toMatchObject([
      { assigneeUserId: PIA },
      { assigneeUserId: THEO },
    ]);
  });

  // SAFETY: mutation check: skipped the isActiveMember check in createForCustomer -> this test failed
  it('a request written for a customer is theirs, once, and only for an active member', async () => {
    const values = { ...input(), workspaceId: gulf, memberUserId: LAYLA };
    const made = await team.createForCustomer(PIA, values);
    expect(await team.createForCustomer(PIA, values)).toEqual(made);
    const mine = await as(LAYLA, (ctx) => support.list(ctx, { scope: 'mine' }));
    expect(mine.requests).toEqual([made]);
    expect(await entries(made.id)).toMatchObject([{ action: 'support.request_created', actor_type: 'operator' }]);
    expect(await platformEntries(made.id)).toMatchObject([{ action: 'support.request_created', actor_id: PIA }]);
    for (const memberUserId of [TARIQ, crypto.randomUUID()])
      await expect(team.createForCustomer(PIA, { ...input(), workspaceId: gulf, memberUserId })).rejects.toThrow(
        new SupportError('not_a_member'),
      );
    expect(await count('request')).toBe(1);
  });

  it('figures are null with no data; then they and a workspace’s facts count what happened', async () => {
    const none = { answeredOnTime: null, firstAnswerMinutes: null, solvedInOneReply: null, ratings: null };
    await expect(team.todayFigures()).resolves.toEqual(none);
    await expect(team.workspaceFacts(gulf)).resolves.toEqual({ requestsThisMonth: 0, lastRating: null });
    const { id } = await ask();
    await expect(team.todayFigures()).resolves.toEqual(none);
    now = gulfTime(24, '10:18');
    await teamReply(id, true);
    await as(LAYLA, (ctx) => support.answerSolved(ctx, id, true));
    await as(LAYLA, (ctx) => support.rate(ctx, id, 'fine'));
    await expect(team.todayFigures()).resolves.toEqual({
      answeredOnTime: { met: 1, of: 1 },
      firstAnswerMinutes: 18,
      solvedInOneReply: { count: 1, of: 1 },
      ratings: { poor: 0, fine: 1, great: 0 },
    });
    await expect(team.workspaceFacts(gulf)).resolves.toEqual({ requestsThisMonth: 1, lastRating: 'fine' });
    await expect(team.workspaceFacts(harbour)).resolves.toEqual({ requestsThisMonth: 0, lastRating: null });
  });

  it('the menu counts the open requests only', async () => {
    const { id } = await ask();
    await expect(team.counts(PIA)).resolves.toMatchObject({ all: 1 });
    await as(LAYLA, (ctx) => support.close(ctx, id));
    await expect(team.counts(PIA)).resolves.toMatchObject({ all: 0 });
  });

  // AIV-P2-188: the team's saved answers, a platform table; saving and removing are in the platform log, by id only.
  it('a saved answer is added once, edited, removed, and audited without its words', async () => {
    const answer = { id: crypto.randomUUID(), title: 'Emails are late', text: 'Synthetic: they are on their way.' };
    await team.saveAnswer(PIA, answer);
    await team.saveAnswer(PIA, answer);
    await expect(team.listSavedAnswers()).resolves.toEqual([answer]);
    await team.saveAnswer(THEO, { ...answer, text: 'Synthetic: they left at 9.' });
    await expect(team.listSavedAnswers()).resolves.toEqual([{ ...answer, text: 'Synthetic: they left at 9.' }]);
    await expect(team.saveAnswer(PIA, { ...answer, title: ' ' })).rejects.toThrow(new SupportError('invalid_input'));
    await team.removeAnswer(PIA, answer.id);
    await team.removeAnswer(PIA, answer.id);
    await expect(team.listSavedAnswers()).resolves.toEqual([]);
    const logged = await platformEntries(answer.id);
    expect(logged.map((e) => e['action'])).toEqual([
      'support.answer_saved',
      'support.answer_saved',
      'support.answer_saved',
      'support.answer_removed',
    ]);
    expect(JSON.stringify(logged)).not.toMatch(/Synthetic|Emails are late/);
  });

  it('the index holds nothing anybody typed', async () => {
    const { id } = await ask();
    await reply(LAYLA, id, 'Synthetic typed words.');
    expect(JSON.stringify(await indexRow(id))).not.toMatch(/Synthetic|Cannot open/);
  });
});

/** Fourteen days, and a minute, after Tuesday 10:00 on the 24th. */
const AFTER_14_DAYS = new Date('2026-12-08T10:01:00+04:00');
const statusOf = async (id: string) => (await indexRow(id))?.['status'];

describe('a request left "fixed" is closed after 14 days', () => {
  // SAFETY: mutation check: removed the fixed pass from purge.ts -> these tests failed
  // SAFETY: mutation check: dropped `lt(request.fixedAt, fixedBefore)` and the index's own cutoff -> "14 days" failed
  it('by the system, audited; a note or an assignment does not restart the 14 days', async () => {
    const { id } = await ask();
    await teamReply(id, true);
    const purge = createSupportPurge(app, audit, clock);
    now = gulfTime(30, '10:00');
    await team.noteAsTeam(PIA, id, { key: crypto.randomUUID(), text: 'Synthetic note.' });
    await team.assignRequest(PIA, id, THEO);
    await as(LAYLA, (ctx) => support.removeText(ctx, id, null));
    now = new Date('2026-12-08T09:59:00+04:00');
    await expect(purge()).resolves.toEqual({ closed: 0, requests: 0, failed: 0 });
    now = AFTER_14_DAYS;
    await expect(purge()).resolves.toEqual({ closed: 1, requests: 0, failed: 0 });
    expect(now).toEqual(AFTER_14_DAYS);
    expect((await read(LAYLA, id)).request).toMatchObject({ status: 'closed', closedAt: AFTER_14_DAYS });
    expect((await entries(id)).at(-1)).toMatchObject({
      action: 'support.request_closed',
      actor_type: 'system',
      after: { status: 'closed' },
    });
    await expect(purge()).resolves.toEqual({ closed: 0, requests: 0, failed: 0 });
  });

  it('a reopened request is not closed, and one fixed again starts again', async () => {
    const { id } = await ask();
    await team.solveAsTeam(PIA, id);
    await reply(LAYLA, id);
    const purge = createSupportPurge(app, audit, clock);
    now = AFTER_14_DAYS;
    await expect(purge()).resolves.toMatchObject({ closed: 0 });
    await team.solveAsTeam(PIA, id);
    await expect(purge()).resolves.toMatchObject({ closed: 0 });
    expect(await statusOf(id)).toBe('fixed');
  });
});

const closedRequest = async () => {
  const { id } = await ask();
  await reply(LAYLA, id);
  await as(LAYLA, (ctx) => support.close(ctx, id));
  return id;
};
const purged = (id: string) =>
  entries(id).then((found) => found.filter((e) => e['action'] === 'support.request_purged'));

describe('closed requests are kept 24 months', () => {
  it('the sweep deletes an older one with its messages and index row, and records it', async () => {
    const old = await closedRequest();
    const openOne = await ask(TARIQ, {}, harbour);
    const purge = createSupportPurge(app, audit, clock);
    now = new Date('2028-11-23T00:00:00Z');
    await expect(purge()).resolves.toMatchObject({ requests: 0 });
    now = new Date('2028-11-25T00:00:00Z');
    await expect(purge()).resolves.toEqual({ closed: 0, requests: 1, failed: 0 });
    // The clock's own Date is not moved back 24 months.
    expect(now).toEqual(new Date('2028-11-25T00:00:00Z'));
    expect(await count('request')).toBe(1);
    expect(await count('message')).toBe(0);
    expect(await indexRow(old)).toBeUndefined();
    expect(await indexRow(openOne.id)).toBeDefined();
    expect(await purged(old)).toMatchObject([{ actor_type: 'system' }]);
  });

  // SAFETY: mutation check: removed the try around each row in purge.ts -> this test failed
  it('one row that fails is counted and left, and the rest still go', async () => {
    const bad = await closedRequest();
    const good = await closedRequest();
    const purge = createSupportPurge(
      app,
      {
        record: (context, entry) =>
          entry.subject.id === bad ? Promise.reject(new Error('audit down')) : audit.record(context, entry),
      },
      clock,
    );
    now = new Date('2028-11-25T00:00:00Z');
    const logged = vi.spyOn(log, 'error').mockImplementation(() => {});
    await expect(purge()).resolves.toEqual({ closed: 0, requests: 1, failed: 1 });
    // The error's name, never its text.
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ area: 'support', requestId: bad, 'error.type': 'Error' }),
      expect.any(String),
    );
    logged.mockRestore();
    expect(await indexRow(bad)).toBeDefined();
    expect(await indexRow(good)).toBeUndefined();
  });

  // SAFETY: mutation check: `delete` returning true whatever it deleted -> this test failed
  it('records nothing for a row this run did not delete', async () => {
    const id = await closedRequest();
    await admin.execute(sql`delete from support.request where id = ${id}`);
    now = new Date('2028-11-25T00:00:00Z');
    await expect(createSupportPurge(app, audit, clock)()).resolves.toEqual({ closed: 0, requests: 0, failed: 0 });
    expect(await indexRow(id)).toBeUndefined();
    expect(await purged(id)).toEqual([]);
  });
});

const told = (subject: string) =>
  rows(sql`select workspace_id, user_id, kind, count from notifications.notification
    where subject = ${subject} order by user_id`);
const answers = () => rows(sql`select request_id from support.message where kind = 'team' order by request_id`);

// AIV-P2-189: one problem, one answer. The console is wired as server/operator.ts wires it, with the real bell.
describe('Feature: One problem, one answer', () => {
  let problems: SupportConsole;
  let tellFails: string | null = null;
  beforeAll(() => {
    problems = createSupportConsole(app, audit, {
      isActiveMember: activeMemberAsSystem,
      onCandidateReply: async () => {},
      onTeamReply: (tx, { workspaceId, requestId, askerUserId }) =>
        storeNotification(
          { tx, workspaceId },
          {
            userIds: [askerUserId],
            subject: 'support_reply',
            groupKey: `support_reply:${requestId}`,
            refId: requestId,
            at: now,
          },
        ),
      onProblemFixed: async (tx, { workspaceId, problemId, userIds }) => {
        await storeNotification(
          { tx, workspaceId },
          { userIds, subject: 'problem_fixed', groupKey: `problem_fixed:${problemId}`, refId: problemId, at: now },
        );
        if (workspaceId === tellFails) throw new Error('notification not stored');
      },
      now: clock,
    });
  });
  beforeEach(() => {
    tellFails = null;
  });

  const open = async () => {
    const id = crypto.randomUUID();
    const values = { id, title: 'Emails are slow', text: 'Emails are slow this morning.', subject: 'broken' };
    await problems.openProblem(PIA, values);
    await problems.openProblem(PIA, values);
    return id;
  };
  /** Layla's request in Gulf and Tariq's in Harbour, both in the problem. */
  const grouped = async () => {
    const problemId = await open();
    const first = await ask();
    const second = await ask(TARIQ, {}, harbour);
    for (const { id } of [first, second]) await problems.groupRequest(PIA, id, problemId);
    return { problemId, requestIds: [first.id, second.id] };
  };

  it('groups requests of two workspaces, in step with the index, and audits ids only', async () => {
    const { problemId, requestIds } = await grouped();
    expect(await problems.listProblems()).toMatchObject([{ id: problemId, openRequests: 2 }]);
    const found = await problems.getProblem(problemId);
    expect(found.requests.map((r) => r.id)).toEqual(requestIds);
    expect(found.requests[0]).not.toHaveProperty('text');
    const [first] = requestIds as [string];
    expect(await indexRow(first)).toMatchObject({ problem_id: problemId });
    expect((await platformEntries(first)).at(-1)).toMatchObject({
      action: 'support.request_grouped',
      after: { problemId, workspaceId: gulf },
    });
    expect((await platformEntries(problemId)).map((e) => e['action'])).toEqual(['support.problem_opened']);
    await problems.groupRequest(PIA, first, null);
    expect(await indexRow(first)).toMatchObject({ problem_id: null });
    expect((await read(LAYLA, first)).request.problemId).toBeNull();
    await expect(problems.groupRequest(PIA, first, crypto.randomUUID())).rejects.toThrow('not_found');
  });

  it('each request gets the answer once and its asker one "Needs you" notification', async () => {
    const { problemId, requestIds } = await grouped();
    const answer = { text: 'Synthetic: they are on their way.', requestIds };
    await expect(problems.answerProblem(PIA, problemId, answer)).resolves.toEqual({ answered: 2, refused: [] });
    expect(await answers()).toHaveLength(2);
    expect(await told('support_reply')).toEqual([
      { workspace_id: gulf, user_id: LAYLA, kind: 'needs_you', count: 1 },
      { workspace_id: harbour, user_id: TARIQ, kind: 'needs_you', count: 1 },
    ]);
  });

  // SAFETY: mutation check: passed `operatorId` to findMessage for a problem answer -> this test failed
  // SAFETY: mutation check: gave each call of answerProblem a random key -> this test and the failed-midway one failed
  it('a repeat and a second run answer nobody twice, also by another operator', async () => {
    const { problemId, requestIds } = await grouped();
    const answer = { text: 'Synthetic: they are on their way.', requestIds };
    await Promise.all([problems.answerProblem(PIA, problemId, answer), problems.answerProblem(PIA, problemId, answer)]);
    await expect(problems.answerProblem(THEO, problemId, answer)).resolves.toEqual({ answered: 2, refused: [] });
    expect(await answers()).toHaveLength(2);
    expect((await told('support_reply')).map((n) => n['count'])).toEqual([1, 1]);
  });

  it('a run that failed midway says which failed and, run again, answers only those', async () => {
    const { problemId, requestIds } = await grouped();
    const [first, second] = requestIds as [string, string];
    const failing = createSupportConsole(app, audit, {
      isActiveMember: activeMemberAsSystem,
      onCandidateReply: async () => {},
      onTeamReply: async (_tx, sent) => {
        if (sent.requestId === second) throw new Error('connection lost');
      },
      now: clock,
    });
    const answer = { text: 'Synthetic.', requestIds };
    const logged = vi.spyOn(log, 'error').mockImplementation(() => {});
    await expect(failing.answerProblem(PIA, problemId, answer)).resolves.toEqual({
      answered: 1,
      refused: [{ requestId: second, reason: 'failed' }],
    });
    logged.mockRestore();
    expect(await answers()).toEqual([{ request_id: first }]);
    await expect(problems.answerProblem(PIA, problemId, answer)).resolves.toEqual({ answered: 2, refused: [] });
    expect(await answers()).toHaveLength(2);
  });

  it('refuses a request closed meanwhile or no longer in the problem, and sends it nothing', async () => {
    const { problemId, requestIds } = await grouped();
    const [first, second] = requestIds as [string, string];
    await as(LAYLA, (ctx) => support.close(ctx, first));
    await problems.groupRequest(PIA, second, null);
    await expect(problems.answerProblem(PIA, problemId, { text: 'Synthetic.', requestIds })).resolves.toEqual({
      answered: 0,
      refused: [
        { requestId: first, reason: 'closed' },
        { requestId: second, reason: 'not_in_problem' },
      ],
    });
    expect(await answers()).toEqual([]);
  });

  it('following makes no request and lists a member once, in their own workspace only', async () => {
    const problemId = await open();
    await Promise.all([1, 2].map(() => as(LAYLA, (ctx) => support.follow(ctx, problemId))));
    await as(TARIQ, (ctx) => support.follow(ctx, problemId), harbour);
    expect(await count('request')).toBe(0);
    const followers = await rows(sql`select user_id from support.problem_follower order by user_id`);
    expect(followers).toEqual([{ user_id: LAYLA }, { user_id: TARIQ }]);
    expect(await as(LAYLA, (ctx) => support.openProblems(ctx))).toMatchObject([{ id: problemId, following: true }]);
    expect(await as(FAROUK, (ctx) => support.openProblems(ctx))).toMatchObject([{ following: false }]);
    // Row-level security alone, with no workspace filter in the query.
    const seen = await withWorkspace(app, harbour, (tx) =>
      tx.execute<{ user_id: string }>(sql`select user_id from support.problem_follower`),
    );
    expect([...seen]).toEqual([{ user_id: TARIQ }]);
    await expect(as(LAYLA, (ctx) => support.follow(ctx, crypto.randomUUID()))).rejects.toThrow('not_found');
  });

  // SAFETY: mutation check: takeFollowers selected the followers instead of deleting them -> this test failed
  it('marking it fixed tells each follower once through the bell, also when a workspace failed', async () => {
    const problemId = await open();
    await as(LAYLA, (ctx) => support.follow(ctx, problemId));
    await as(TARIQ, (ctx) => support.follow(ctx, problemId), harbour);
    tellFails = harbour;
    const logged = vi.spyOn(log, 'error').mockImplementation(() => {});
    await expect(problems.fixProblem(PIA, problemId)).resolves.toEqual({ failed: 1 });
    logged.mockRestore();
    expect((await told('problem_fixed')).map((n) => n['user_id'])).toEqual([LAYLA]);
    expect(await problems.listProblems()).toMatchObject([{ status: 'fixed', pendingWorkspaces: 1 }]);
    expect(await as(LAYLA, (ctx) => support.openProblems(ctx))).toEqual([]);
    await expect(as(FAROUK, (ctx) => support.follow(ctx, problemId))).rejects.toThrow('problem_fixed');
    tellFails = null;
    // Two presses at once, then one more: still one each.
    await expect(
      Promise.all([problems.fixProblem(PIA, problemId), problems.fixProblem(THEO, problemId)]),
    ).resolves.toEqual([{ failed: 0 }, { failed: 0 }]);
    await expect(problems.fixProblem(PIA, problemId)).resolves.toEqual({ failed: 0 });
    expect(await told('problem_fixed')).toEqual([
      { workspace_id: gulf, user_id: LAYLA, kind: 'good_to_know', count: 1 },
      { workspace_id: harbour, user_id: TARIQ, kind: 'good_to_know', count: 1 },
    ]);
    expect(await problems.listProblems()).toEqual([]);
    expect((await platformEntries(problemId)).map((e) => e['action'])).toEqual([
      'support.problem_opened',
      'support.problem_fixed',
    ]);
  });
});
