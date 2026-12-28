import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit, personErasure as auditErasure } from '@credalent/audit/composition';
import {
  createDeletionQueue,
  personErasure as candidatesErasure,
  recordDeletionRequest,
  type DeletionQueue,
} from '@credalent/candidates/composition';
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
      handledBy: null,
      completedAt: null,
      approved: false,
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
      failing.markDeletionRequest({ operatorId: PIA, workspaceId: northwind, requestId, status: 'done', reason: 'x' }),
    ).rejects.toThrow('audit down');
    expect((await only()).status).toBe('open');
    expect((await entries(requestId)).platform).toEqual([]);
  });

  it('Scenario: Marking a request done records who and why, in both logs', async () => {
    const { requestId } = await only();
    const reason = 'Workspace admin deleted the person';
    await queue.markDeletionRequest({ operatorId: PIA, workspaceId: northwind, requestId, status: 'done', reason });
    expect(await only()).toMatchObject({ status: 'done', handledBy: PIA, completedAt: NOW, approved: false });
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
