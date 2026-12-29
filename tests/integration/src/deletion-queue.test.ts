import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit, personErasure as auditErasure } from '@credalent/audit/composition';
import { PersonErasureRequestedV1 } from '@credalent/candidates';
import {
  contactableAsSystem,
  createDeletionQueue,
  createErasureHandlers,
  openDeletionConfirmation,
  personErasure as candidatesErasure,
  recordDeletionRequest,
  type DeletionQueue,
} from '@credalent/candidates/composition';
import { createConsumer, type ErasureParticipant, type Handler } from '@credalent/db/consumer';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-404 (#1219) against real PostgreSQL: the operator's deletion request queue, read per workspace as the app role,
// and a status change with both audit entries in the same transaction. Synthetic: Northwind Talent, Pia Platform.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const SAM = '0190d4a2-0000-7000-8000-0000000005c1';
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const CARA = '0190d4a2-0000-7000-8000-0000000000c1';
const OMAR = '0190d4a2-0000-7000-8000-0000000000c2';
const NOW = new Date('2027-01-02T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let queue: DeletionQueue;
let northwind: string;
let other: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const entries = async (requestId: string) => ({
  platform: [
    ...(await admin.execute<{ actor_id: string; note: string }>(
      sql`select actor_id, note from audit.platform_entry where subject_id = ${requestId}`,
    )),
  ],
  workspace: [
    ...(await admin.execute<{ actor_type: string; actor_id: string }>(
      sql`select actor_type, actor_id from audit.entry where action = 'candidate.deletion_request_marked'`,
    )),
  ],
});

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const audit = createAudit(app, () => NOW);
  const workspaces = createWorkspaces(app, audit);
  queue = createDeletionQueue(app, audit, () => NOW);
  const make = async (name: string, candidate: string) => {
    const { id } = await workspaces.createWorkspace({
      name,
      company: name,
      hiringFocus: 'Logistics',
      synthetic: true,
      creatorUserId: SAM,
    });
    await withWorkspace(app, id, (tx) => recordDeletionRequest(tx, id, candidate, audit, NOW));
    return id;
  };
  northwind = await make('Northwind Talent', CARA);
  other = await make('Sample Logistics LLC', OMAR);
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const only = async () => {
  const [request] = await queue.listDeletionRequests(northwind);
  if (!request) throw new Error('no request');
  return request;
};

/** The reason on the person's request and how many notes name them. */
const storedWords = async () => [
  ...(await admin.execute(sql`select r.reason, (select count(*)::int from audit.note where person_id = ${CARA}) notes
      from candidates.deletion_request r where r.candidate_id = ${CARA}`)),
];

describe('Feature: Deletion request queue', () => {
  // SAFETY: mutation check: added displayName to the listDeletionRequests result -> this test failed
  // SAFETY: mutation check: selected the candidate's person id in listDeletionRequests -> this test failed (AIV-P5-018)
  it('Scenario: A request appears with opaque ids and times only (queue has no personal data)', async () => {
    expect(await only()).toEqual({
      requestId: expect.any(String),
      accountRequestId: null,
      requestedAt: NOW,
      status: 'open',
      closedAs: null,
      handledBy: null,
      completedAt: null,
      approved: false,
      stuck: false,
    });
  });

  it('Scenario: Requests from one workspace are not read through another, even with no repository filter', async () => {
    const seen = await withWorkspace(app, northwind, (tx) =>
      tx.execute<{ candidate_id: string }>(sql`select candidate_id from candidates.deletion_request`),
    );
    expect([...seen]).toEqual([{ candidate_id: CARA }]);
    const { requestId } = await only();
    await expect(
      queue.markDeletionRequest({ operatorId: PIA, workspaceId: other, requestId, status: 'done', reason: 'x' }),
    ).rejects.toThrow('deletion request not open to change');
  });

  it('a failed audit write leaves the request as it was', async () => {
    const { requestId } = await only();
    const audit = createAudit(app, () => NOW);
    const failing = createDeletionQueue(app, {
      recordPlatform: audit.recordPlatform,
      record: async () => Promise.reject(new Error('audit down')),
    });
    await expect(
      failing.markDeletionRequest({
        operatorId: PIA,
        workspaceId: northwind,
        requestId,
        status: 'in_progress',
        reason: 'x',
      }),
    ).rejects.toThrow('audit down');
    expect((await only()).status).toBe('open');
    expect((await entries(requestId)).platform).toEqual([]);
  });

  // SAFETY: mutation check: removed the `not_erased` refusal in markDeletionRequest -> this test failed
  it('Scenario: "Done" is refused when nothing was erased (AIV-P5-086)', async () => {
    const { requestId } = await only();
    const before = await only();
    expect(
      await queue.markDeletionRequest({
        operatorId: PIA,
        workspaceId: northwind,
        requestId,
        status: 'done',
        reason: 'x',
      }),
    ).toBe('not_erased');
    expect(await only()).toEqual(before);
    expect(await entries(requestId)).toEqual({ platform: [], workspace: [] });
    // A request marked done before this change, with nothing erased, is still open.
    await admin.execute(sql`update candidates.deletion_request set status = 'done', handled_by = ${PIA},
      handled_at = now(), reason = 'x' where id = ${requestId}`);
    expect(await only()).toMatchObject({ status: 'open', completedAt: null, approved: false });
    await admin.execute(sql`update candidates.deletion_request set status = 'open', handled_by = null,
      handled_at = null, reason = null where id = ${requestId}`);
  });

  it('Scenario: Marking a request in progress records who and why, in both logs', async () => {
    const { requestId } = await only();
    const reason = 'Workspace admin deleted the person';
    await queue.markDeletionRequest({
      operatorId: PIA,
      workspaceId: northwind,
      requestId,
      status: 'in_progress',
      reason,
    });
    expect(await only()).toMatchObject({ status: 'in_progress', handledBy: PIA, completedAt: null, approved: false });
    expect(await entries(requestId)).toEqual({
      // The operator's words stay out of the append-only platform log (ADR-025).
      // SAFETY: mutation check: gave the platform entry the reason as note -> this test failed
      platform: [{ actor_id: PIA, note: null }],
      workspace: [{ actor_type: 'operator', actor_id: PIA }],
    });
  });

  // SAFETY: mutation check: kept the request's reason in candidatesErasure -> this test failed
  it('erasing the person removes the operator’s words from the request and the workspace’s log', async () => {
    expect(await storedWords()).toEqual([{ reason: 'Workspace admin deleted the person', notes: 2 }]);
    await withWorkspace(app, northwind, async (tx) => {
      await candidatesErasure.erase(tx, northwind, CARA);
      await auditErasure.erase(tx, northwind, CARA);
    });
    expect(await storedWords()).toEqual([{ reason: 'Removed on request', notes: 0 }]);
  });

  // SAFETY: mutation check: removed the approvedAt refusal in markDeletionRequest -> this test failed
  it('an approved request is not marked done while its erasure runs', async () => {
    const candidate = '0190d4a2-0000-7000-8000-0000000000c3';
    const audit = createAudit(app, () => NOW);
    await withWorkspace(app, northwind, (tx) => recordDeletionRequest(tx, northwind, candidate, audit, NOW));
    await admin.execute(
      sql`update candidates.deletion_request set approved_at = now() where candidate_id = ${candidate}`,
    );
    // Approved is being erased: it reads In progress (AIV-P5-018). Found by its row id: the queue names no person.
    const [{ id } = { id: '' }] = await admin.execute<{ id: string }>(
      sql`select id from candidates.deletion_request where candidate_id = ${candidate}`,
    );
    const find = async () => (await queue.listDeletionRequests(northwind)).find((r) => r.requestId === id);
    const request = await find();
    expect(request?.status).toBe('in_progress');
    const mark = (status: 'done' | 'in_progress') =>
      queue.markDeletionRequest({
        operatorId: PIA,
        workspaceId: northwind,
        requestId: request?.requestId ?? '',
        status,
        reason: 'Checked',
      });
    expect(await mark('done')).toBe('erasing');
    expect(await find()).toEqual(request);
    expect((await entries(request?.requestId ?? '')).platform).toEqual([]);
    // Nor in progress: a reason written now would outlive the erasure that already ran.
    expect(await mark('in_progress')).toBe('erasing');
    expect((await entries(request?.requestId ?? '')).platform).toEqual([]);
  });

  it('a request the erasure finished reads as done and can no longer be changed', async () => {
    await admin.execute(
      sql`update candidates.deletion_request set approved_at = now(), erased_at = now() where workspace_id = ${other}`,
    );
    const [request] = await queue.listDeletionRequests(other);
    expect(request?.status).toBe('done');
    await expect(
      queue.markDeletionRequest({
        operatorId: PIA,
        workspaceId: other,
        requestId: request?.requestId ?? '',
        status: 'open',
        reason: 'x',
      }),
    ).rejects.toThrow('deletion request not open to change');
  });
});

const OPAL = '0190d4a2-0000-7000-8000-00000000a002';
const audit = () => createAudit(app, () => NOW);
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const at = (now: Date) =>
  createDeletionQueue(
    app,
    createAudit(app, () => now),
    () => now,
  );

/** A synthetic person of Northwind with an open request; the queue's own row for it by request id. */
async function asked(name: string) {
  const id = crypto.randomUUID();
  await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
    created_at) values (${id}, ${northwind}, ${name}, array['sara.alqahtani@example.com'], array[]::text[], true, now())`);
  await withWorkspace(app, northwind, (tx) => recordDeletionRequest(tx, northwind, id, audit(), NOW));
  return { person: id, ...(await requestOf(id)) };
}
const requestOf = async (person: string) => {
  const [row] = await admin.execute<{ id: string; requested_at: string; reason: string | null }>(
    sql`select id, requested_at, reason from candidates.deletion_request where candidate_id = ${person}`,
  );
  if (!row) throw new Error('no request');
  return { requestId: row.id, requestedAt: new Date(row.requested_at), reason: row.reason };
};
const listed = async (requestId: string, by = queue) =>
  (await by.listDeletionRequests(northwind)).find((r) => r.requestId === requestId);
const op = (requestId: string, operatorId = PIA) => ({ operatorId, workspaceId: northwind, requestId });
const actions = async (table: 'entry' | 'platform_entry', requestId: string) =>
  (
    await admin.execute<{ action: string; actor_id: string; before: unknown; after: unknown; note: string | null }>(
      sql`select action, actor_id, before, after, note from ${sql.raw(`audit.${table}`)}
        where (subject_id = ${requestId} or after ->> 'requestId' = ${requestId}) order by occurred_at, id`,
    )
  ).map((r) => ({ ...r }));
const events = async (requestId: string) => [
  ...(await admin.execute<{ id: string; payload: Record<string, string> }>(
    sql`select id, payload from candidates.outbox where type = ${PersonErasureRequestedV1.type}
      and payload ->> 'requestId' = ${requestId} order by occurred_at`,
  )),
];
/** Delivers one event to the participants, as the worker would. */
async function deliver(event: { id: string; payload: unknown } | undefined, participants: ErasureParticipant[]) {
  if (!event) throw new Error('no event');
  let settled = '';
  await createConsumer({
    db: app,
    queue: 'assessment',
    handlers: createErasureHandlers({ participants, audit: audit(), now: () => NOW }) as Handler<unknown>[],
    now: () => NOW,
  }).handle({
    body: {
      id: event.id,
      type: PersonErasureRequestedV1.type,
      workspaceId: northwind,
      payload: event.payload,
      occurredAt: NOW.toISOString(),
      correlationId: null,
    },
    deliveryCount: 10,
    complete: async () => void (settled = 'complete'),
    abandon: async () => void (settled = 'abandon'),
    deadLetter: async () => void (settled = 'deadLetter'),
  });
  return settled;
}

describe('Feature: Approve, close and run again (AIV-P5-086, AIV-P5-085)', () => {
  // SAFETY: mutation check: removed the `already` answer in approveDeletionRequest -> this test failed (two platform entries)
  it('Scenario: Pressed twice, or by two operators: one erasure, one approval in each log, ids only', async () => {
    const { person, requestId } = await asked('Sara Al Qahtani');
    const results = await Promise.all([
      queue.approveDeletionRequest(op(requestId)),
      queue.approveDeletionRequest(op(requestId, OPAL)),
    ]);
    expect(results.toSorted()).toEqual(['already', 'approved']);
    expect(await events(requestId)).toHaveLength(1);
    const approver = results[0] === 'approved' ? PIA : OPAL;
    expect(await actions('platform_entry', requestId)).toEqual([
      {
        action: 'candidate.erasure_approved',
        actor_id: approver,
        before: null,
        after: { workspaceId: northwind },
        note: null,
      },
    ]);
    const workspace = await actions('entry', requestId);
    expect(workspace).toEqual([
      { action: 'candidate.erasure_approved', actor_id: approver, before: null, after: { requestId }, note: null },
    ]);
    // The workspace's entry is the transaction's last.
    const [last] = await admin.execute<{ action: string }>(
      sql`select action from audit.entry where workspace_id = ${northwind} order by seq desc limit 1`,
    );
    expect(last?.action).toBe('candidate.erasure_approved');
    expect(await listed(requestId)).toMatchObject({ status: 'in_progress', approved: true, completedAt: null });
    expect(await admin.execute(sql`select 1 from candidates.person where id = ${person}`)).toHaveLength(1);
  });

  it('a request of another workspace is not approved, run again or closed through this one', async () => {
    const { requestId } = await asked('Sara Al Qahtani');
    const wrong = { ...op(requestId), workspaceId: other };
    expect(await queue.approveDeletionRequest(wrong)).toBe('closed');
    expect(await queue.rerunErasure(wrong)).toBe('running');
    await expect(queue.closeDeletionRequest({ ...wrong, as: 'withdrawn', reason: 'x' })).rejects.toThrow('not open');
    expect(await listed(requestId)).toMatchObject({ status: 'open', approved: false });
  });

  it('an approval whose audit fails starts nothing', async () => {
    const { requestId } = await asked('Sara Al Qahtani');
    const failing = createDeletionQueue(app, {
      recordPlatform: audit().recordPlatform,
      record: async () => Promise.reject(new Error('audit down')),
    });
    await expect(failing.approveDeletionRequest(op(requestId))).rejects.toThrow('audit down');
    expect(await listed(requestId)).toMatchObject({ status: 'open', approved: false });
    expect(await events(requestId)).toEqual([]);
    expect(await actions('platform_entry', requestId)).toEqual([]);
  });

  it('Scenario: Partly failed: one of two workspaces fails, and approving again adds only that one', async () => {
    const { requestId } = await asked('Sara Al Qahtani');
    const there = crypto.randomUUID();
    await withWorkspace(app, other, (tx) => recordDeletionRequest(tx, other, there, audit(), NOW));
    const second = { ...op((await requestOf(there)).requestId), workspaceId: other };
    const failing = createDeletionQueue(app, {
      recordPlatform: audit().recordPlatform,
      record: async () => Promise.reject(new Error('audit down')),
    });
    expect(await queue.approveDeletionRequest(op(requestId))).toBe('approved');
    await expect(failing.approveDeletionRequest(second)).rejects.toThrow('audit down');
    const statuses = async () => [
      (await listed(requestId))?.status,
      (await queue.listDeletionRequests(other)).find((r) => r.requestId === second.requestId)?.status,
    ];
    expect(await statuses()).toEqual(['in_progress', 'open']);
    expect(await queue.approveDeletionRequest(op(requestId))).toBe('already');
    expect(await queue.approveDeletionRequest(second)).toBe('approved');
    expect(await statuses()).toEqual(['in_progress', 'in_progress']);
    for (const id of [requestId, second.requestId]) {
      expect(await events(id)).toHaveLength(1);
      expect(await actions('platform_entry', id)).toHaveLength(1);
      expect(await actions('entry', id)).toHaveLength(1);
    }
  });

  // SAFETY: mutation check: gave auditMark's platform entry the reason as note -> this test failed
  // SAFETY: mutation check: removed the closed answer in approveDeletionRequest -> this test failed (a second platform entry)
  it.each([
    ['deleted_by_hand', false],
    ['withdrawn', true],
  ] as const)('Scenario: Close a request without erasing: %s', async (as, contactable) => {
    const { person, requestId } = await asked('Sara Al Qahtani');
    const may = () => withWorkspace(app, northwind, (tx) => contactableAsSystem(tx, northwind, person));
    expect(await may()).toBe(false);
    const reason = 'Sara told us by phone';
    await queue.closeDeletionRequest({ ...op(requestId), as, reason });
    expect(await listed(requestId)).toMatchObject({
      status: 'closed',
      closedAs: as,
      handledBy: PIA,
      completedAt: NOW,
      approved: false,
    });
    // The reason is the workspace's deletable note and nowhere else.
    expect((await requestOf(person)).reason).toBeNull();
    const change = { status: 'closed', closedAs: as };
    expect(await actions('platform_entry', requestId)).toEqual([
      {
        action: 'candidate.deletion_request_marked',
        actor_id: PIA,
        before: { status: 'open' },
        after: { ...change, workspaceId: northwind },
        note: null,
      },
    ]);
    expect(await actions('entry', requestId)).toMatchObject([{ after: { ...change, requestId }, note: null }]);
    expect([
      ...(await admin.execute(sql`select text from audit.note where person_id = ${person} and text = ${reason}`)),
    ]).toHaveLength(1);
    // It can no longer be approved, marked or closed again.
    expect(await queue.approveDeletionRequest(op(requestId))).toBe('closed');
    await expect(queue.markDeletionRequest({ ...op(requestId), status: 'open', reason: 'x' })).rejects.toThrow(
      'not open',
    );
    await expect(queue.closeDeletionRequest({ ...op(requestId), as, reason: 'x' })).rejects.toThrow('not open');
    expect(await events(requestId)).toEqual([]);
    expect(await actions('platform_entry', requestId)).toHaveLength(1);
    // Only a request the candidate took back lets them be emailed again.
    expect(await may()).toBe(contactable);
  });

  // SAFETY: mutation check: `setWhere` in recordDeletionRequest matched no closed row -> this test failed ('already')
  it('Scenario: a withdrawn request is asked again: a new request with a new due date', async () => {
    const { person, requestId } = await asked('Sara Al Qahtani');
    await queue.closeDeletionRequest({ ...op(requestId), as: 'withdrawn', reason: 'Asked by phone' });
    const again = minutes(60 * 24 * 40);
    const opened = await withWorkspace(app, northwind, (tx) => openDeletionConfirmation(tx, northwind, person, again));
    expect(opened.status).toBe('issued');
    const record = () =>
      withWorkspace(app, northwind, (tx) => recordDeletionRequest(tx, northwind, person, audit(), again));
    expect(await record()).toBe('recorded');
    const next = await requestOf(person);
    expect(next.requestId).not.toBe(requestId);
    expect(next.requestedAt).toEqual(again);
    expect(await listed(next.requestId)).toMatchObject({ status: 'open', closedAs: null, handledBy: null });
    expect(await record()).toBe('already');
    expect(await queue.approveDeletionRequest(op(next.requestId))).toBe('approved');
  });

  // SAFETY: mutation check: removed `if (state.reported.has(participant.name)) return` from the erasure handler -> this test failed
  it('Scenario: A stuck erasure is run again: only the participant that had not reported runs', async () => {
    const { requestId } = await asked('Sara Al Qahtani');
    await queue.approveDeletionRequest(op(requestId));
    let broken = true;
    const runs = { fine: 0, broken: 0 };
    const participants: ErasureParticipant[] = [
      { name: 'fine', erase: async () => ({ rows: ++runs.fine }) },
      {
        name: 'broken',
        erase: async () => {
          if (broken) throw new Error('storage down');
          return { rows: ++runs.broken };
        },
      },
    ];
    const [first] = await events(requestId);
    expect(await deliver(first, participants)).toBe('deadLetter');
    // Not offered while the message may still be on its way.
    expect((await listed(requestId, at(minutes(59))))?.stuck).toBe(false);
    expect(await at(minutes(59)).rerunErasure(op(requestId))).toBe('running');
    expect((await listed(requestId, at(minutes(60))))?.stuck).toBe(true);

    broken = false;
    const both = await Promise.all([
      at(minutes(60)).rerunErasure(op(requestId)),
      at(minutes(60)).rerunErasure(op(requestId, OPAL)),
    ]);
    expect(both.toSorted()).toEqual(['running', 'started']);
    expect((await listed(requestId, at(minutes(61))))?.stuck).toBe(false);
    const sent = await events(requestId);
    expect(sent).toHaveLength(2);
    expect(await deliver(sent[1], participants)).toBe('complete');
    expect(runs).toEqual({ fine: 1, broken: 1 });
    expect(await listed(requestId)).toMatchObject({ status: 'done', stuck: false });

    const rerun = { action: 'candidate.erasure_rerun', before: null, note: null };
    expect((await actions('platform_entry', requestId)).filter((e) => e.action === rerun.action)).toMatchObject([
      { ...rerun, after: { workspaceId: northwind } },
    ]);
    const workspace = await actions('entry', requestId);
    expect(workspace.filter((e) => e.action === rerun.action)).toMatchObject([{ ...rerun, after: { requestId } }]);
    expect(workspace.filter((e) => e.action === 'candidate.erased')).toHaveLength(2);
    // Finished: nothing to run again.
    expect(await at(minutes(600)).rerunErasure(op(requestId))).toBe('running');
    expect(await events(requestId)).toHaveLength(2);
  });
});
