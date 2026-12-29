import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidateAccounts } from '@credalent/candidate-accounts/composition';
import { PersonErasureRequestedV1 } from '@credalent/candidates';
import { createDeletionQueue, createErasureHandlers, recordDeletionRequest } from '@credalent/candidates/composition';
import { createConsumer, type Delivery, type Handler } from '@credalent/db/consumer';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import type { Envelope } from '@credalent/db/outbox';
import { seedDemo } from '@credalent/seed';
import { createHeldMessages } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { erasureParticipants } from '../../../apps/backend/worker/src/erasure.ts';

// AIV-P3-014 against real PostgreSQL as aivera_app: a candidate withdraws an application and deletes their account,
// through apps/web's own wiring (server/candidateApplications.ts), and the worker's erasure participants run on the
// events it wrote. Over the demo seed's synthetic workspace ("Demo"), plus two more: "Gulf Talent Partners", where Sara
// answered a request, and "Nadia Freelance", which holds a record with Sara's email that she never shared with. Synthetic
// cast only (docs/00-product/personas.md).

const web = vi.hoisted(() => ({ db: (): unknown => null }));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db(), getSideDb: () => web.db() }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({ getIdentity: () => null }));
type Web = {
  deleteMine(userId: string, verifiedEmail: string): Promise<void>;
  withdrawMine(userId: string, applicationId: string): Promise<'withdrawn' | 'already' | 'gone'>;
};
// A variable path: the app's own tsconfig checks the file, not this suite's.
const { deleteMine, withdrawMine } = (await import(
  join(import.meta.dirname, '../../../apps/web/src/server/candidateApplications.ts')
)) as Web;

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const NOW = new Date('2026-12-01T05:00:00.000Z');
const SARA = '0190d4a2-0000-7000-8000-00000000c514'; // Sara's candidate account (identity user id)
const GULF = '0190d4a2-0000-7000-8000-00000000d014'; // "Gulf Talent Partners"
const FREELANCE = '0190d4a2-0000-7000-8000-00000000d015'; // "Nadia Freelance"
const GULF_JOB = '0190d4a2-0000-7000-8000-00000000d016';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let demo: string;
let nadia: string; // a recruiter of Demo (the seeded admin) who also has a candidate account
let sara: { id: string; name: string; email: string; applications: { id: string; jobId: string }[] };
let saraGulf: string;
let saraFreelance: string;
const blobDeletes: string[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

/** A person with the email as an identifier, written as the workspace's own intake would leave it. */
async function personIn(workspaceId: string, name: string, email: string) {
  const id = crypto.randomUUID();
  await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
    created_at) values (${id}, ${workspaceId}, ${name}, array[${email}], array[]::text[], true, ${NOW.toISOString()}::timestamptz)`);
  await admin.execute(sql`insert into candidates.person_identifier (workspace_id, type, value, person_id)
    values (${workspaceId}, 'email', ${email}, ${id})`);
  return id;
}

/** Links the account to a workspace's record as applying (or answering a request) there does. */
async function link(accountId: string, workspaceId: string, candidateId: string, jobId: string, answered = false) {
  const accounts = createCandidateAccounts(app, () => NOW);
  await accounts.withAccount(accountId, async (ctx) => {
    const consent = await accounts.recordConsent(ctx, {
      purpose: answered ? 'answer_evidence_request' : 'apply_to_job',
      workspaceId,
      jobId,
      textVersion: 'v1',
    });
    await accounts.linkToWorkspace(ctx, {
      consentId: consent.id,
      workspaceId,
      workspaceCandidateId: candidateId,
      reason: answered ? 'answered_evidence_request' : 'applied',
    });
  });
}

const accountRows = async (accountId: string) =>
  (
    await admin.execute<{ n: number }>(sql`select
      ((select count(*) from candidate_accounts.account where identity_user_id = ${accountId})
      + (select count(*) from candidate_accounts.consent where account_id = ${accountId})
      + (select count(*) from candidate_accounts.workspace_link where account_id = ${accountId})
      + (select count(*) from candidate_accounts.profile where account_id = ${accountId}))::int as n`)
  )[0]?.n;

const erasureEvents = () =>
  admin.execute<{ id: string; workspace_id: string; payload: Record<string, unknown>; occurred_at: Date }>(
    sql`select id, workspace_id, payload, occurred_at from candidates.outbox where type = ${PersonErasureRequestedV1.type}
      order by occurred_at, id`,
  );

/** Delivers the event once as Service Bus would, to the participants the worker registers; returns how it settled. */
async function deliver(row: Awaited<ReturnType<typeof erasureEvents>>[number]) {
  const settled: string[] = [];
  const delivery: Delivery = {
    body: {
      id: row.id,
      type: PersonErasureRequestedV1.type,
      workspaceId: row.workspace_id,
      payload: row.payload,
      occurredAt: new Date(row.occurred_at).toISOString(),
      correlationId: null,
    } satisfies Envelope,
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  const handlers = createErasureHandlers({
    participants: erasureParticipants({ delete: async (path) => void blobDeletes.push(path) }),
    audit,
    now: () => NOW,
  }) as Handler<unknown>[];
  const pause = createHeldMessages(app, () => NOW);
  await createConsumer({ db: app, queue: 'pack-summary', handlers, now: () => NOW, pause }).handle(delivery);
  return settled;
}

/** Rows of any table in the workspace whose text holds the value (the name or the email), by table. */
async function rowsHolding(workspaceId: string, value: string) {
  const tables = await admin.execute<{ t: string }>(sql`select table_schema || '.' || table_name as t
    from information_schema.columns where column_name = 'workspace_id'
      and table_schema not in ('pg_catalog', 'information_schema') order by 1`);
  const found: string[] = [];
  for (const { t } of tables) {
    const [row] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from ${sql.raw(t)} r where r.workspace_id = ${workspaceId}
        and position(lower(${value}) in lower(r::text)) > 0`,
    );
    if (row?.n) found.push(t);
  }
  return found;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 2 });
  web.db = () => app;
  audit = createAudit(app, () => NOW);
  demo = await seedDemo(app, { appEnv: 'local', now: NOW });
  const [owner] = await admin.execute<{ id: string }>(
    sql`select user_id as id from workspaces.member where workspace_id = ${demo} and role = 'owner' limit 1`,
  );
  if (!owner) throw new Error('the seed made an owner');
  nadia = owner.id;
  // Sara is the seeded person with the most applications; Nadia's own application is another seeded person's.
  const people = await admin.execute<{ id: string; name: string; email: string }>(sql`
    select p.id, p.display_name as name, p.emails[1] as email from candidates.person p
    where p.workspace_id = ${demo} and cardinality(p.emails) > 0
    order by (select count(*) from intake.application a where a.person_id = p.id) desc, p.id limit 2`);
  const [first, second] = people;
  if (!first || !second) throw new Error('the seed made people');
  const applications = await admin.execute<{ id: string; jobId: string }>(
    sql`select id, job_id as "jobId" from intake.application where person_id = ${first.id} order by received_at`,
  );
  sara = { ...first, applications: [...applications] };
  for (const { jobId } of sara.applications) await link(SARA, demo, sara.id, jobId);
  saraGulf = await personIn(GULF, sara.name, sara.email);
  await link(SARA, GULF, saraGulf, GULF_JOB, true);
  saraFreelance = await personIn(FREELANCE, sara.name, sara.email);
  const [nadiaApplication] = await admin.execute<{ jobId: string }>(
    sql`select job_id as "jobId" from intake.application where person_id = ${second.id} limit 1`,
  );
  await link(nadia, demo, second.id, nadiaApplication?.jobId ?? GULF_JOB);
  // Her CV, on her first application, so the Blob deletion below proves something.
  const fileId = crypto.randomUUID();
  await admin.execute(sql`insert into files.file (id, workspace_id, purpose, content_type, size_bytes, status, blob_path,
    uploaded_by, created_at) values (${fileId}, ${demo}, 'cv', 'application/pdf', 10, 'clean', ${`uploads/w/${demo}/${fileId}`},
    ${nadia}, ${NOW.toISOString()}::timestamptz)`);
  await admin.execute(sql`update intake.application_source set file_ids = array[${fileId}::uuid]
    where application_id = ${sara.applications[0]?.id ?? ''}`);
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Withdraw an application (AIV-P3-014)', () => {
  it('Scenario: Withdrawing one application: it reads "withdrawn" on the recruiter side, the others are unchanged', async () => {
    expect(sara.applications.length).toBeGreaterThan(1);
    const [bank, other] = sara.applications as [{ id: string; jobId: string }, { id: string; jobId: string }];
    const before = await admin.execute<{ stage: string }>(
      sql`select stage from intake.application where id = ${other.id}`,
    );
    expect(await withdrawMine(SARA, bank.id)).toBe('withdrawn');
    const stages = await admin.execute<{ id: string; stage: string }>(
      sql`select id, stage from intake.application where id in (${bank.id}, ${other.id})`,
    );
    expect(Object.fromEntries(stages.map((r) => [r.id, r.stage]))).toEqual({
      [bank.id]: 'withdrawn',
      [other.id]: before[0]?.stage,
    });
    const [entry] = await admin.execute<{ actor_type: string; actor_id: string }>(
      sql`select actor_type, actor_id from audit.entry where action = 'application.stage_changed'
        and subject_id = ${bank.id} and after ->> 'stage' = 'withdrawn'`,
    );
    expect(entry).toEqual({ actor_type: 'candidate', actor_id: sara.id });
    // The consent stays open, so My applications still lists it.
    expect(
      (
        await admin.execute(
          sql`select 1 from candidate_accounts.consent where account_id = ${SARA} and withdrawn_at is not null`,
        )
      ).length,
    ).toBe(0);
  });

  // SAFETY: mutation check: withdrawMyApplication withdrew the first application it found, not the one asked for -> this test failed
  it('cannot be withdrawn twice, and another candidate cannot withdraw it', async () => {
    const [bank] = sara.applications as [{ id: string; jobId: string }];
    expect(await withdrawMine(SARA, bank.id)).toBe('already');
    expect(await withdrawMine(nadia, bank.id)).toBe('gone');
  });
});

describe('Feature: Delete my account and data (AIV-P3-014)', () => {
  beforeAll(async () => {
    await deleteMine(SARA, sara.email);
  });

  // SAFETY: mutation check: deleteMine also started an erasure in a workspace holding her email ("Nadia Freelance") -> this test failed (3 events)
  it('Scenario: Deletion reaches every linked workspace: one event each (two links to Demo), opaque ids only', async () => {
    const events = await erasureEvents();
    expect(events.map((e) => e.workspace_id).toSorted()).toEqual([demo, GULF].toSorted());
    for (const { payload } of events) {
      expect(Object.keys(payload).toSorted()).toEqual(['personId', 'requestId', 'workspaceId']);
      expect(JSON.stringify(payload)).not.toContain('@');
    }
    expect(events.find((e) => e.workspace_id === demo)?.payload.personId).toBe(sara.id);
    expect(events.find((e) => e.workspace_id === GULF)?.payload.personId).toBe(saraGulf);
  });

  // SAFETY: mutation check: deleteMine also started an erasure in a workspace holding her email ("Nadia Freelance") -> this test failed
  it('Scenario: A workspace she never shared with is not told', async () => {
    expect((await erasureEvents()).filter((e) => e.workspace_id === FREELANCE)).toEqual([]);
    expect(
      await admin.execute(sql`select 1 from candidates.deletion_request where workspace_id = ${FREELANCE}`),
    ).toHaveLength(0);
  });

  it('her candidate account, consents and links are erased', async () => {
    expect(await accountRows(SARA)).toBe(0);
  });

  // SAFETY: mutation check: left the candidates participant out of the worker's erasureParticipants -> this test failed (her name and email still in Demo)
  it('Scenario: Erasure is complete across modules: no linked workspace holds her name or email, nor her files', async () => {
    for (const event of await erasureEvents()) expect(await deliver(event)).toEqual(['complete']);
    for (const workspaceId of [demo, GULF]) {
      expect(await rowsHolding(workspaceId, sara.email), workspaceId).toEqual([]);
      expect(await rowsHolding(workspaceId, sara.name), workspaceId).toEqual([]);
    }
    expect(blobDeletes).toEqual([expect.stringContaining(`uploads/w/${demo}/`)]);
    // The workspace she never shared with keeps its own record.
    expect(await rowsHolding(FREELANCE, sara.email)).toContain('candidates.person');
    expect(saraFreelance).toBeTruthy();
  });

  it('the audit log records "candidate erasure completed" with the time and no personal data', async () => {
    const entries = await admin.execute<{ workspace_id: string; actor_type: string; at: Date; after: unknown }>(
      sql`select workspace_id, actor_type, occurred_at as at, after from audit.entry
        where action = 'candidate.erasure_completed' order by workspace_id`,
    );
    expect(entries.map((e) => e.workspace_id).toSorted()).toEqual([demo, GULF].toSorted());
    for (const entry of entries) {
      expect(entry.actor_type).toBe('system');
      expect(new Date(entry.at).toISOString()).toBe(NOW.toISOString());
      expect(Object.keys(entry.after as object)).toEqual(['requestId']);
    }
  });

  it('Scenario: Erasure is idempotent: a second delivery and a second deletion change nothing and report success', async () => {
    const before = await admin.execute(sql`select count(*)::int as n from audit.entry`);
    for (const event of await erasureEvents()) expect(await deliver(event)).toEqual(['complete']);
    await deleteMine(SARA, sara.email);
    expect(await erasureEvents()).toHaveLength(2);
    expect(await admin.execute(sql`select count(*)::int as n from audit.entry`)).toEqual(before);
  });

  // SAFETY: mutation check: candidateApplications.ts did not call groupDeletionRequest -> this test failed
  it('AIV-P5-018: the operator queue reads both workspaces’ requests as one, with each one’s progress', async () => {
    const queue = createDeletionQueue(app, audit);
    const rows = (await Promise.all([demo, GULF].map((id) => queue.listDeletionRequests(id)))).flat();
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.accountRequestId)).size).toBe(1);
    expect(rows[0]?.accountRequestId).toEqual(expect.any(String));
    // Both erasures were delivered by the tests above.
    expect(rows.map((r) => [r.status, r.completedAt?.toISOString(), r.approved])).toEqual([
      ['done', NOW.toISOString(), true],
      ['done', NOW.toISOString(), true],
    ]);
    expect(JSON.stringify(rows)).not.toContain(sara.id);
    expect(JSON.stringify(rows)).not.toContain(saraGulf);
    expect(JSON.stringify(rows)).not.toContain('@');
  });

  it('Scenario: A person who is also a recruiter keeps their recruiter side', async () => {
    const memberships = () =>
      admin.execute(sql`select workspace_id, role from workspaces.member where user_id = ${nadia} order by 1`);
    const kept = await memberships();
    expect(kept.length).toBeGreaterThan(0);
    await deleteMine(nadia, 'nadia@example.com');
    expect(await accountRows(nadia)).toBe(0);
    expect(await memberships()).toEqual(kept);
  });
});

describe('Delete my account and data: the hard cases (AIV-P3-014)', () => {
  // Layla's record Y was wrongly merged into Huda's X in Gulf Talent Partners; Layla's answer linked her account to X;
  // the merge has since been undone. X is Huda's again.
  // SAFETY: mutation check: deleteMyAccount fell back to the linked record without the email check -> this test failed (a deletion request for Huda)
  it('a link whose merge was undone never erases the other person: it is skipped', async () => {
    const LAYLA = '0190d4a2-0000-7000-8000-00000000c515';
    const huda = await personIn(GULF, 'Huda Al Mansoori', 'huda.almansoori@example.com');
    const layla = await personIn(GULF, 'Layla Haddad', 'layla.haddad@example.com');
    const hour = new Date(NOW.getTime() - 3_600_000).toISOString();
    await admin.execute(sql`insert into candidates.merge (id, workspace_id, survivor_id, merged_id, reason, automatic,
      merged_at, undo_until, moved, undone_at, undone_by, undo_reason) values (gen_random_uuid(), ${GULF}, ${huda},
      ${layla}, 'same email', false, ${hour}::timestamptz, ${NOW.toISOString()}::timestamptz, '{}'::jsonb,
      ${NOW.toISOString()}::timestamptz, ${nadia}, 'two people')`);
    await link(LAYLA, GULF, huda, GULF_JOB, true);
    await deleteMine(LAYLA, 'layla.haddad@example.com');
    expect(
      await admin.execute(sql`select 1 from candidates.deletion_request where candidate_id in (${huda}, ${layla})`),
    ).toHaveLength(0);
    expect(await rowsHolding(GULF, 'huda.almansoori@example.com')).toContain('candidates.person_identifier');
    expect(await accountRows(LAYLA)).toBe(0);
  });

  // SAFETY: mutation check: erased the account before starting the workspaces' erasures -> this test failed (no account left to retry)
  it('a failure part-way keeps the account and its links; trying again finishes, without starting anything twice', async () => {
    const DANIEL = '0190d4a2-0000-7000-8000-00000000c516';
    const email = 'daniel.reyes@example.com';
    const inDemo = await personIn(demo, 'Daniel Reyes', email);
    const inGulf = await personIn(GULF, 'Daniel Reyes', email);
    await link(DANIEL, demo, inDemo, sara.applications[0]?.jobId ?? GULF_JOB);
    await link(DANIEL, GULF, inGulf, GULF_JOB, true);
    await admin.execute(sql`create function candidates.refuse_request() returns trigger language plpgsql as $$
      begin if new.workspace_id = ${sql.raw(`'${GULF}'`)} then raise exception 'database unavailable'; end if; return new;
      end $$`);
    await admin.execute(sql`create trigger refuse_request before insert on candidates.deletion_request
      for each row execute function candidates.refuse_request()`);
    try {
      await expect(deleteMine(DANIEL, email)).rejects.toThrow();
    } finally {
      await admin.execute(sql`drop trigger refuse_request on candidates.deletion_request`);
      await admin.execute(sql`drop function candidates.refuse_request()`);
    }
    expect(await accountRows(DANIEL)).toBeGreaterThan(0);
    await deleteMine(DANIEL, email);
    expect(await accountRows(DANIEL)).toBe(0);
    const started = await admin.execute<{ workspace_id: string }>(
      sql`select workspace_id from candidates.outbox where type = ${PersonErasureRequestedV1.type}
        and payload ->> 'personId' in (${inDemo}, ${inGulf})`,
    );
    expect(started.map((r) => r.workspace_id).toSorted()).toEqual([demo, GULF].toSorted());
    // AIV-P5-018: the retry joins the group the first try began, so the operator queue shows one request.
    const groupsOf = (a: string, b: string) =>
      admin.execute<{ id: string }>(sql`select distinct account_request_id as id from candidates.deletion_request
        where candidate_id in (${a}, ${b})`);
    const daniels = await groupsOf(inDemo, inGulf);
    const saras = await groupsOf(sara.id, saraGulf);
    expect([daniels.length, saras.length]).toEqual([1, 1]);
    // The stored id is nobody's account (an account's id is its identity user id), and each deletion gets its own.
    // SAFETY: mutation check: deleteMyAccount began the group with the account id -> this test failed
    expect([SARA, DANIEL]).not.toContain(daniels[0]?.id);
    expect([SARA, DANIEL]).not.toContain(saras[0]?.id);
    expect(daniels[0]?.id).not.toBe(saras[0]?.id);
  });
});

describe('An operator approves a request asked by signed link (AIV-P5-086)', () => {
  it('Scenario: A suspended workspace: the real erasure runs to Done, and another person is unchanged', async () => {
    const PIA = '0190d4a2-0000-7000-8000-00000000a001';
    const omar = await personIn(demo, 'Omar Al Suwaidi', 'omar.deletion@example.com');
    const maria = await personIn(demo, 'Maria Santos', 'maria.kept@example.com');
    const holding = () => rowsHolding(demo, 'maria.kept@example.com');
    const before = await holding();
    await withWorkspace(app, demo, (tx) => recordDeletionRequest(tx, demo, omar, audit, NOW));
    const [{ id: requestId } = { id: '' }] = await admin.execute<{ id: string }>(
      sql`select id from candidates.deletion_request where candidate_id = ${omar}`,
    );
    const queue = createDeletionQueue(app, audit, () => NOW);
    const status = async () => (await queue.listDeletionRequests(demo)).find((r) => r.requestId === requestId)?.status;
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${demo}`);
    try {
      expect(await queue.approveDeletionRequest({ operatorId: PIA, workspaceId: demo, requestId })).toBe('approved');
      expect(await status()).toBe('in_progress');
      const event = (await erasureEvents()).find((e) => e.payload.requestId === requestId);
      if (!event) throw new Error('no event');
      expect(await deliver(event)).toEqual(['complete']);
      expect(await admin.execute(sql`select 1 from workspaces.held_message`)).toHaveLength(0);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${demo}`);
    }
    expect(await status()).toBe('done');
    expect(await rowsHolding(demo, 'omar.deletion@example.com')).toEqual([]);
    expect(await holding()).toEqual(before);
    expect(before).toContain('candidates.person');
    expect(maria).toBeTruthy();
  });
});
