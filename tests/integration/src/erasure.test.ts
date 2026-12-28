import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { personErasure as assessment } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit, personErasure as auditNotes } from '@credalent/audit/composition';
import { PersonErasureRequestedV1 } from '@credalent/candidates';
import {
  createCandidates,
  createErasureHandlers,
  personErasure as candidates,
  recordDeletionRequest,
} from '@credalent/candidates/composition';
import { createConsumer, type Delivery, type Handler } from '@credalent/db/consumer';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import type { Envelope } from '@credalent/db/outbox';
import { personErasure as decisions } from '@credalent/decisions/composition';
import {
  createEvidenceRecords,
  personErasure as evidence,
  personFileIds as evidenceFiles,
} from '@credalent/evidence/composition';
import { createFilesErasure } from '@credalent/files/composition';
import {
  applicationRecords,
  personErasure as intake,
  personFileIds as intakeFiles,
} from '@credalent/intake/composition';
import { personErasure as interviews } from '@credalent/interviews/composition';
import { personErasure as notifications } from '@credalent/notifications/composition';
import { personErasure as support } from '@credalent/support/composition';
import { seedDemo } from '@credalent/seed';
import { ForbiddenError } from '@credalent/workspaces';
import {
  createHeldMessages,
  createWorkspaces,
  personErasure as workspaceConfirmations,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-406 against real PostgreSQL as aivera_app, over the demo seed's synthetic workspace (tools/seed). "Cara" is the
// seeded candidate with the most records (an application, evidence, a score, an interview and a pack place), "Hana"
// another candidate of the same workspace; both are synthetic cast members (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const NOW = new Date('2026-11-18T05:00:00.000Z');
const OTHER_WS = '0190d4a2-0000-7000-8000-0000000e0001';
const SHARE = '0190d4a2-0000-7000-8000-0000000e0002';
const MERGED = '0190d4a2-0000-7000-8000-0000000e0002';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let ws: string;
let adminUser: string;
let cara: string;
let hana: string;
const blobDeletes: string[] = [];
let failBlobOnce = true;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

/** As apps/backend/worker/src/erasure.ts registers them: files first, as intake and evidence run after it. */
const handlers = () =>
  createErasureHandlers({
    participants: [
      createFilesErasure({
        blobs: {
          delete: async (path) => {
            if (failBlobOnce) {
              failBlobOnce = false;
              throw new Error('blob storage unavailable');
            }
            blobDeletes.push(path);
          },
        },
        fileIdsOf: async (tx, w, p) => [...(await intakeFiles(tx, w, p)), ...(await evidenceFiles(tx, w, p))],
      }),
      intake,
      evidence,
      assessment,
      interviews,
      decisions,
      notifications,
      support,
      workspaceConfirmations,
      auditNotes,
      candidates,
    ],
    audit,
    now: () => NOW,
  }) as Handler<unknown>[];

/** Delivers the envelope once as Service Bus would; returns how it was settled. */
async function deliver(body: Envelope, deliveryCount = 1) {
  const settled: string[] = [];
  const delivery: Delivery = {
    body,
    deliveryCount,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  const pause = createHeldMessages(app, () => NOW);
  await createConsumer({ db: app, queue: 'assessment', handlers: handlers(), now: () => NOW, pause }).handle(delivery);
  return settled;
}

/** Every table (catalogue query) with a person or candidate column, outside the exempt modules, and that column. */
const personColumns = async () =>
  admin.execute<{ t: string; c: string; array: boolean }>(sql`
    select table_schema || '.' || table_name as t, column_name as c, data_type = 'ARRAY' as array
    from information_schema.columns
    where column_name ~ '^(\w+_)?(person|candidate)_ids?$'
      and table_schema not in ('insights', 'candidate_accounts', 'pg_catalog', 'information_schema')
      -- The request records what was asked and when it was done: it stays (opaque id only).
      and table_name <> 'deletion_request'
    order by 1, 2`);

/** How many rows of each person table name `person` (by id for candidates.person), plus their vectors and files. */
async function rowsOf(person: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const { t, c, array } of await personColumns()) {
    const where = array ? sql.raw(`'${person}' = any(${c})`) : sql.raw(`${c} = '${person}'`);
    const [row] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from ${sql.raw(t)} where ${where} and workspace_id = ${ws}`,
    );
    counts[`${t}.${c}`] = row?.n ?? 0;
  }
  const extra = await admin.execute<{ k: string; n: number }>(sql`
    select 'candidates.person' as k, count(*)::int as n from candidates.person where id = ${person}
    union all select 'search.chunk', count(*)::int from search.chunk c join evidence.item i on i.id = c.owner_id
      where i.candidate_id = ${person}
    union all select 'files.file', count(*)::int from files.file f where f.id = any(
      select unnest(s.file_ids) from intake.application_source s join intake.application a on a.id = s.application_id
      where a.person_id = ${person})`);
  for (const { k, n } of extra) counts[k] = n;
  return counts;
}

const outboxOf = (type: string) =>
  admin.execute<{ id: string; workspace_id: string; payload: Record<string, unknown>; occurred_at: Date }>(
    sql`select id, workspace_id, payload, occurred_at from candidates.outbox where type = ${type} order by occurred_at`,
  );
/** Cara's unless asked for another: a later test approves another person's request. */
const envelopeOf = async (personId = cara): Promise<Envelope> => {
  const row = (await outboxOf(PersonErasureRequestedV1.type)).find((r) => r.payload['personId'] === personId);
  if (!row) throw new Error('no PersonErasureRequested.v1 written');
  return {
    id: row.id,
    type: PersonErasureRequestedV1.type,
    workspaceId: row.workspace_id,
    payload: row.payload,
    occurredAt: new Date(row.occurred_at).toISOString(),
    correlationId: null,
  };
};
const erasedEntries = () =>
  admin.execute<{ participant: string }>(
    sql`select after ->> 'participant' as participant from audit.entry where action = 'candidate.erased' order by seq`,
  );
/** The candidates module as apps/web wires it. */
const wired = () =>
  createCandidates(createWorkspaces(app, audit), () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(),
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, () => NOW);
  ws = await seedDemo(app, { appEnv: 'local', now: NOW });
  const [owner] = await admin.execute<{ id: string }>(
    sql`select user_id as id from workspaces.member where workspace_id = ${ws} and role = 'owner' limit 1`,
  );
  if (!owner) throw new Error('the seed made an owner');
  adminUser = owner.id;
  // The two people with the most records, by application, interview, score, pack place and evidence item.
  const people = await admin.execute<{ id: string }>(sql`
    select p.id from candidates.person p where p.workspace_id = ${ws}
    order by (select count(*) from decisions.pack_member m where m.candidate_id = p.id) desc,
      (select count(*) from interviews.interview i where i.candidate_id = p.id) desc,
      (select count(*) from evidence.item i where i.candidate_id = p.id) desc, p.id
    limit 2`);
  [cara, hana] = people.map((p) => p.id) as [string, string];
  // No seeded person has both a pack place and an interview: Cara gets a copy of a seeded interview, on her application.
  await admin.execute(sql`insert into interviews.interview
    select (jsonb_populate_record(null::interviews.interview, to_jsonb(i) || jsonb_build_object('id', gen_random_uuid(),
      'candidate_id', ${cara}::uuid, 'application_id',
      (select a.id from intake.application a where a.person_id = ${cara} limit 1)))).*
    from interviews.interview i where i.workspace_id = ${ws} limit 1`);
  // What the seed has no cause to write: a CV file on an application, an item's search vector, a sealed email, and a
  // decision reason (an audit note), for each of them.
  for (const person of [cara, hana]) {
    const fileId = crypto.randomUUID();
    await admin.execute(sql`insert into files.file (id, workspace_id, purpose, content_type, size_bytes, status, blob_path,
      uploaded_by, created_at) values (${fileId}, ${ws}, 'cv', 'application/pdf', 10, 'clean', ${`uploads/w/${ws}/${fileId}`},
      ${adminUser}, ${NOW.toISOString()}::timestamptz)`);
    await admin.execute(sql`update intake.application_source set file_ids = array[${fileId}::uuid]
      where id = (select s.id from intake.application_source s join intake.application a on a.id = s.application_id
        where a.person_id = ${person} limit 1)`);
    await admin.execute(sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset,
      end_offset, text_hash, embedding, created_at)
      select gen_random_uuid(), ${ws}, 'evidence', i.id, 0, 0, 10, 'h', array_fill(0.1::real, array[3072])::halfvec(3072), ${NOW.toISOString()}::timestamptz
      from evidence.item i where i.candidate_id = ${person} limit 1`);
    await admin.execute(sql`insert into notifications.message (id, workspace_id, template, recipient_hash, sealed, status,
      caused_by, created_at, candidate_id) values (gen_random_uuid(), ${ws}, 'recruiter-message', 'h', 'sealed', 'sent',
      gen_random_uuid(), ${NOW.toISOString()}::timestamptz, ${person})`);
    await admin.execute(sql`insert into notifications.notification (id, workspace_id, user_id, kind, subject, group_key,
      count, candidate_id, created_at, updated_at) values (gen_random_uuid(), ${ws}, ${adminUser}, 'good_to_know',
      'cv_received', ${`cv:${person}`}, 1, ${person}, ${NOW.toISOString()}::timestamptz,
      ${NOW.toISOString()}::timestamptz)`);
    await withWorkspace(app, ws, (tx) =>
      audit.record(
        { tx, workspaceId: ws, actor: { type: 'user', id: adminUser } },
        { action: 'decision.recorded', subject: { type: 'candidate', id: person }, note: 'Strong on evaluation' },
      ),
    );
    // A typed removal reason, in the shape intake's `application.stage_changed` writer records it (its application as
    // subject, the person in `after.candidateId`; checked in choose-for-interview.test.ts).
    const [application] = await admin.execute<{ id: string }>(
      sql`select id from intake.application where person_id = ${person} limit 1`,
    );
    await withWorkspace(app, ws, (tx) =>
      audit.record(
        { tx, workspaceId: ws, actor: { type: 'user', id: adminUser } },
        {
          action: 'application.stage_changed',
          subject: { type: 'application', id: application?.id ?? '' },
          note: 'Other: asked us to hold until March',
          before: { stage: 'new' },
          after: { stage: 'removed', candidateId: person, removalReason: 'other' },
        },
      ),
    );
  }
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Erasure across modules (AIV-P1-406)', () => {
  let caraBefore: Record<string, number>;
  let hanaBefore: Record<string, number>;

  beforeAll(async () => {
    // A record of Cara's that a merge folded into her (AIV-P1-018): her erasure reaches it too.
    await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
      merged_into_id, created_at) values (${MERGED}, ${ws}, 'Cara Candidate', array['cara.candidate@example.com'],
      array[]::text[], true, ${cara}, ${NOW.toISOString()}::timestamptz)`);
    await withWorkspace(app, ws, (tx) => recordDeletionRequest(tx, ws, cara, audit, NOW));
    // A client link's stored view with Cara, a member with no candidate id and a null recommendation beside hers.
    await admin.execute(sql`insert into decisions.pack_share (id, workspace_id, pack_id, token_hash, client_name,
      client_email, view, shared_by, shared_at, expires_at) select ${SHARE}, ${ws}, m.pack_id, repeat('e', 64),
      'Gulf Bank', 'hiring@example.com', jsonb_build_object('members', jsonb_build_array(
        jsonb_build_object('candidateId', ${cara}::text, 'name', 'Cara'), jsonb_build_object('name', 'Unnamed')),
        'recommended', jsonb_build_array(${cara}::text, null)), ${adminUser}, ${NOW.toISOString()}::timestamptz,
      ${NOW.toISOString()}::timestamptz + interval '14 days'
      from decisions.pack_member m where m.candidate_id = ${cara} limit 1`);
    caraBefore = await rowsOf(cara);
    hanaBefore = await rowsOf(hana);
  });

  it('the seed gives Cara rows in every participant module, so the erasure below proves something', () => {
    for (const table of [
      'intake.application.person_id',
      'evidence.item.candidate_id',
      'evidence.source.candidate_id',
      'assessment.result.candidate_id',
      'interviews.interview.candidate_id',
      'decisions.pack_member.candidate_id',
      'notifications.message.candidate_id',
      'notifications.notification.candidate_id',
      'audit.note.person_id',
      'candidates.person_identifier.person_id',
      'candidates.person',
      'search.chunk',
      'files.file',
    ])
      expect(caraBefore[table], table).toBeGreaterThan(0);
  });

  // SAFETY: mutation check: approval check removed from the erasure starter (the handler's `approvedAt` test) -> no-erasure-without-approval test failed
  it('Scenario: Nothing is erased before a person approves (no-erasure-without-approval)', async () => {
    expect([...(await outboxOf(PersonErasureRequestedV1.type))]).toEqual([]);
    const [request] = await admin.execute<{ id: string }>(
      sql`select id from candidates.deletion_request where candidate_id = ${cara}`,
    );
    // A forged event for the open request: the worker refuses it and no module changes.
    const forged: Envelope = {
      id: crypto.randomUUID(),
      type: PersonErasureRequestedV1.type,
      workspaceId: ws,
      payload: { requestId: request?.id, personId: cara, workspaceId: ws },
      occurredAt: NOW.toISOString(),
      correlationId: null,
    };
    expect(await deliver(forged)).toEqual(['deadLetter: not_approved']);
    expect(await rowsOf(cara)).toEqual(caraBefore);
    expect([...(await outboxOf('PersonErased.v1'))]).toEqual([]);
  });

  it('only an admin approves: any other member gets ForbiddenError', async () => {
    const [member] = await admin.execute<{ id: string }>(
      sql`select user_id as id from workspaces.member where workspace_id = ${ws} and role not in ('owner', 'admin') limit 1`,
    );
    expect(member, 'the seed has a member who is not an admin').toBeDefined();
    await expect(
      createWorkspaces(app, audit).withWorkspace({ userId: member?.id ?? '' }, ws, (ctx) =>
        wired().approveErasure(ctx, cara),
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('Scenario: Events carry opaque ids only', async () => {
    const result = await createWorkspaces(app, audit).withWorkspace({ userId: adminUser }, ws, (ctx) =>
      wired().approveErasure(ctx, cara),
    );
    expect(result).toBe('approved');
    const rows = await outboxOf(PersonErasureRequestedV1.type);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]?.payload ?? {}).toSorted()).toEqual(['personId', 'requestId', 'workspaceId']);
    expect(rows[0]?.payload).toMatchObject({ personId: cara, workspaceId: ws });
    const text = JSON.stringify(rows[0]?.payload);
    expect(text).not.toMatch(/@|example\.com/);
    expect(PersonErasureRequestedV1.payload.safeParse({ ...rows[0]?.payload, name: 'Cara Candidate' }).success).toBe(
      false,
    );
    // Approving again writes nothing more.
    expect(
      await createWorkspaces(app, audit).withWorkspace({ userId: adminUser }, ws, (ctx) =>
        wired().approveErasure(ctx, cara),
      ),
    ).toBe('already');
    expect(await outboxOf(PersonErasureRequestedV1.type)).toHaveLength(1);
  });

  it('RLS: a participant run in another workspace scope deletes nothing, even with the right workspace id', async () => {
    const counts = await withWorkspace(app, OTHER_WS, (tx) => intake.erase(tx, ws, cara));
    expect(counts).toEqual({ application: 0, application_source: 0, job_invitations: 0, channel_arrivals: 0 });
    expect(await withWorkspace(app, OTHER_WS, (tx) => evidence.erase(tx, ws, cara))).toMatchObject({
      item: 0,
      source: 0,
    });
    expect(await rowsOf(cara)).toEqual(caraBefore);
  });

  // SAFETY: mutation check: dropped the files participant's `after` from intake and evidence -> this test failed (intake and evidence erased in the first round)
  it('Scenario: A participant failure is retried and does not lose progress', async () => {
    const envelope = await envelopeOf();
    // The files participant fails once (blob storage down); intake and evidence wait for it; the rest erase.
    expect(await deliver(envelope)).toEqual(['abandon']);
    const firstRound = (await erasedEntries()).map((e) => e.participant);
    expect(firstRound.toSorted()).toEqual(
      [
        'assessment',
        'audit',
        'candidates',
        'decisions',
        'interviews',
        'notifications',
        'support',
        'workspaces',
      ].toSorted(),
    );
    const progress = await createWorkspaces(app, audit).withWorkspace({ userId: adminUser }, ws, (ctx) =>
      wired().erasureProgress(ctx, cara),
    );
    expect(progress?.status).toBe('erasing');
    // Redelivered: only files, then intake and evidence, run; nobody is repeated.
    expect(await deliver(envelope, 2)).toEqual(['complete']);
    const all = (await erasedEntries()).map((e) => e.participant);
    expect(all.slice(firstRound.length)).toEqual(['files', 'intake', 'evidence']);
    expect(new Set(all).size).toBe(all.length);
    expect(blobDeletes).toEqual([expect.stringContaining('uploads/w/')]);
  });

  it('Scenario: Every participant erases and reports, and the request is Done', async () => {
    const progress = await createWorkspaces(app, audit).withWorkspace({ userId: adminUser }, ws, (ctx) =>
      wired().erasureProgress(ctx, cara),
    );
    expect(progress?.status).toBe('done');
    expect(progress?.participants.map((p) => p.participant).toSorted()).toEqual(
      [
        'assessment',
        'audit',
        'candidates',
        'decisions',
        'evidence',
        'files',
        'interviews',
        'intake',
        'notifications',
        'support',
        'workspaces',
      ].toSorted(),
    );
    expect(progress?.participants.find((p) => p.participant === 'intake')?.counts.application).toBeGreaterThan(0);
    const after = await rowsOf(cara);
    expect(Object.entries(after).filter(([, n]) => n > 0)).toEqual([]);
    // The decision entry stays, its reason gone (ADR-025); one PersonErased.v1 per participant, ids only.
    const [entry] = (await audit.listFor(ws, { type: 'candidate', id: cara })).filter(
      (e) => e.action === 'decision.recorded',
    );
    expect(entry).toMatchObject({ note: null, noteRemoved: true });
    const stageReasons = await admin.execute<{ note: string | null; text: string | null }>(sql`
      select e.note, n.text from audit.entry e left join audit.note n on n.id = e.note_id
      where e.action = 'application.stage_changed' and e.after ->> 'candidateId' = ${cara}`);
    expect([...stageReasons]).toEqual([{ note: null, text: null }]);
    const erased = await outboxOf('PersonErased.v1');
    expect(erased).toHaveLength(11);
    for (const { payload } of erased)
      expect(Object.keys(payload).toSorted()).toEqual(['participant', 'personId', 'requestId']);
  });

  // SAFETY: mutation check: erase_candidate's IS DISTINCT FROM back to `<>` (migration 0020) -> this test failed (the member without an id and the null recommendation dropped too)
  it("a client link's view drops only Cara: a member without a candidate id and a null recommendation stay", async () => {
    const [share] = await admin.execute<{ view: unknown }>(
      sql`select view from decisions.pack_share where id = ${SHARE}`,
    );
    expect(share?.view).toEqual({ members: [{ name: 'Unnamed' }], recommended: [null] });
  });

  it("Scenario: Another person's data is untouched", async () => {
    expect(await rowsOf(hana)).toEqual(hanaBefore);
    const [entry] = (await audit.listFor(ws, { type: 'candidate', id: hana })).filter(
      (e) => e.action === 'decision.recorded',
    );
    expect(entry?.note).toBe('Strong on evaluation');
    const [stage] = await admin.execute<{ text: string }>(sql`
      select n.text from audit.entry e join audit.note n on n.id = e.note_id
      where e.action = 'application.stage_changed' and e.after ->> 'candidateId' = ${hana}`);
    expect(stage?.text).toBe('Other: asked us to hold until March');
  });

  it('the record merged into Cara went with her', async () => {
    expect([...(await admin.execute(sql`select id from candidates.person where id = ${MERGED}`))]).toEqual([]);
  });

  // SAFETY: mutation check: recordsOf returned the asked id only -> this test failed (person_ids held the merged-away id alone)
  it('a request asked through a merged-away record covers the record it was merged into and every record merged there', async () => {
    const [third] = await admin.execute<{ id: string }>(sql`select id from candidates.person
      where workspace_id = ${ws} and merged_into_id is null and id not in (${cara}, ${hana}) limit 1`);
    const survivor = third?.id ?? '';
    const away = crypto.randomUUID();
    const sibling = crypto.randomUUID();
    for (const [id, into] of [
      [away, survivor],
      [sibling, away],
    ])
      await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
        merged_into_id, created_at) values (${id}, ${ws}, 'Merged record', array[]::text[], array[]::text[], true, ${into},
        ${NOW.toISOString()}::timestamptz)`);
    await withWorkspace(app, ws, (tx) => recordDeletionRequest(tx, ws, away, audit, NOW));
    await createWorkspaces(app, audit).withWorkspace({ userId: adminUser }, ws, (ctx) =>
      wired().approveErasure(ctx, away),
    );
    const [request] = await admin.execute<{ person_ids: string[] }>(
      sql`select person_ids from candidates.deletion_request where candidate_id = ${away}`,
    );
    expect(request?.person_ids.toSorted()).toEqual([away, sibling, survivor].toSorted());
  });

  // SAFETY: mutation check: `whilePaused` removed from the erasure handler -> this test failed
  it('AIV-P2-037: an approved erasure runs while the workspace is suspended: nothing of it is held', async () => {
    const [{ id: away }] = (await admin.execute<{ id: string }>(sql`select candidate_id::text as id
      from candidates.deletion_request where erased_at is null and approved_at is not null and candidate_id <> ${cara}
      limit 1`)) as unknown as [{ id: string }];
    const left = () => admin.execute(sql`select id from candidates.person where id = ${away}`);
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${ws}`);
    try {
      expect(await deliver(await envelopeOf(away))).toEqual(['complete']);
      expect([...(await admin.execute(sql`select 1 from workspaces.held_message`))]).toEqual([]);
      expect([...(await left())]).toEqual([]);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${ws}`);
    }
  });

  it('a later copy of the event (another message id) is idempotent on the request: nothing runs again', async () => {
    const before = (await erasedEntries()).length;
    expect(await deliver({ ...(await envelopeOf()), id: crypto.randomUUID() })).toEqual(['complete']);
    expect((await erasedEntries()).length).toBe(before);
  });
});
