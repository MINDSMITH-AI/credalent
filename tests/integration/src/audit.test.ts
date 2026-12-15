import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { AuditError, type AuditContext, type AuditContract, type NewEntry } from '@credalent/audit';
import { createAudit, personErasure } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P0-013 acceptance scenarios against real PostgreSQL, connected as the non-owner aivera_app role (ADR-004, ADR-005).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');

// Synthetic opaque ids. Daniel Novak is a persona from docs/00-product/personas.md; only his id is stored.
const id = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const W1 = id(1);
const W2 = id(2);
const INTERVIEWER = id(101);
const DANIEL = { type: 'candidate', id: id(201) };
const NOW = new Date('2026-11-12T09:30:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let migrator: Db;
let app: Db;
let audit: AuditContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  migrator = createDb(urlFor('aivera_migrator'), { max: 1 });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  audit = createAudit(app, () => NOW);
});

afterAll(async () => {
  await app?.$client.end();
  await migrator?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});
const notes = async () =>
  withWorkspace(app, W1, (tx) => tx.execute<{ note: string }>(sql`select note from audit.entry order by id`));

const as = (tx: AuditContext['tx'], workspaceId: string): AuditContext => ({
  tx,
  workspaceId,
  actor: { type: 'user', id: INTERVIEWER },
});

// Query errors drop the server's message (AIV-P0-902); PostgreSQL's routine tells a privilege refusal from the
// refuse_change trigger's RAISE, the only RAISE on audit.entry.
const PERMISSION_DENIED = expect.objectContaining({ code: '42501', routine: 'aclcheck_error' });
const APPEND_ONLY = expect.objectContaining({ code: '42501', routine: 'exec_stmt_raise' });

describe('the audit schema', () => {
  // audit.platform_entry belongs to no workspace (ADR-012): no tenant policy; aivera_app may only insert into it.
  it('audit.entry has row-level security enabled and forced; both tables are owned by aivera_migrator', async () => {
    const rows = await admin.execute(sql`
      select t.tablename as name, tableowner as owner, c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_tables t join pg_class c on c.oid = format('%I.%I', t.schemaname, t.tablename)::regclass
      where t.schemaname = 'audit' order by t.tablename`);
    expect([...rows]).toEqual([
      { name: 'entry', owner: 'aivera_migrator', rls: true, forced: true },
      { name: 'note', owner: 'aivera_migrator', rls: true, forced: true },
      { name: 'platform_entry', owner: 'aivera_migrator', rls: false, forced: false },
    ]);
  });

  // Holds for audit tables added later: each needs the REVOKE and both triggers, or this test fails.
  // SAFETY: mutation check: dropped trigger entry_no_truncate -> this test failed (events 24, not 56)
  // SAFETY: mutation check: GRANT UPDATE ON audit.entry TO aivera_app -> this test failed (update true)
  // SAFETY: mutation check: DISABLE TRIGGER entry_append_only -> this test failed (events 32, not 56)
  it('every table in "audit" refuses UPDATE, DELETE and TRUNCATE to aivera_app and runs refuse_change on all three', async () => {
    const rows = await admin.execute<{
      name: string;
      events: number;
      update: boolean;
      del: boolean;
      trunc: boolean;
    }>(sql`
      select c.relname as name,
        coalesce(bit_or(t.tgtype::int) & (8 | 16 | 32), 0) as events, -- TRIGGER_TYPE_DELETE | UPDATE | TRUNCATE
        has_table_privilege('aivera_app', c.oid, 'UPDATE') as update,
        has_table_privilege('aivera_app', c.oid, 'DELETE') as del,
        has_table_privilege('aivera_app', c.oid, 'TRUNCATE') as trunc
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      left join pg_trigger t
        on t.tgrelid = c.oid and t.tgfoid = 'audit.refuse_change'::regproc and t.tgenabled = 'A' -- ENABLE ALWAYS
      where n.nspname = 'audit' and c.relkind in ('r', 'p')
        -- ADR-025: a note's text is deletable on erasure by design; its own test is below.
        and c.relname <> 'note'
      group by c.oid, c.relname`);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows)
      expect(row).toEqual({ name: row.name, events: 56, update: false, del: false, trunc: false });
  });
});

describe('Scenario: A score change is recorded with the change', () => {
  it('"score.changed" exists with the interviewer, the time, the note, before 55 and after 61', async () => {
    await withWorkspace(app, W1, (tx) =>
      // The scorecard write would come first in this transaction; the audit write is the last statement.
      audit.record(as(tx, W1), {
        action: 'score.changed',
        subject: DANIEL,
        note: 'Round 1 scorecard: system design backed by the review',
        before: { backedScore: 55 },
        after: { backedScore: 61 },
      }),
    );
    expect(await audit.listFor(W1, DANIEL)).toEqual([
      expect.objectContaining({
        workspaceId: W1,
        action: 'score.changed',
        actor: { type: 'user', id: INTERVIEWER },
        occurredAt: NOW,
        note: 'Round 1 scorecard: system design backed by the review',
        before: { backedScore: 55 },
        after: { backedScore: 61 },
      }),
    ]);
  });
});

// AIV-P0-925: synthetic opaque ids for the actor and the member.
describe('Scenario: Entries written at the same instant come back in insertion order', () => {
  const ALEX = id(102);

  // SAFETY: mutation check: ordered listFor by occurred_at, id -> this test failed (role_changed, revoked, granted)
  it('three entries from one clock reading list as granted, revoked, role_changed', async () => {
    const huda = { type: 'member', id: id(401) };
    const actions = ['job_access.granted', 'job_access.revoked', 'member.role_changed'];
    // Raw inserts with descending ids, so ordering by id instead of insertion order reverses them deterministically.
    await withWorkspace(app, W1, async (tx) => {
      for (const [i, action] of actions.entries())
        await tx.execute(sql`insert into audit.entry (id, workspace_id, occurred_at, actor_type, actor_id, action, subject_type, subject_id)
          values (${id(509 - i)}, ${W1}, '2026-11-18T09:00:00Z', 'user', ${ALEX}, ${action}, ${huda.type}, ${huda.id})`);
    });
    const entries = await audit.listFor(W1, huda);
    expect(entries.map((e) => e.action)).toEqual(actions);
    expect(new Set(entries.map((e) => e.occurredAt.toISOString()))).toEqual(new Set(['2026-11-18T09:00:00.000Z']));
  });

  it('an entry at 09:00:00Z inserted after one at 09:00:05Z still comes first', async () => {
    const huda = { type: 'member', id: id(402) };
    for (const iso of ['2026-11-18T09:00:05Z', '2026-11-18T09:00:00Z'])
      await withWorkspace(app, W1, (tx) =>
        createAudit(app, () => new Date(iso)).record(
          { tx, workspaceId: W1, actor: { type: 'user', id: ALEX } },
          { action: 'job_access.granted', subject: huda },
        ),
      );
    expect((await audit.listFor(W1, huda)).map((e) => e.occurredAt.toISOString())).toEqual([
      '2026-11-18T09:00:00.000Z',
      '2026-11-18T09:00:05.000Z',
    ]);
  });
});

describe('Scenario: The audit entry rolls back with a failed change', () => {
  // SAFETY: mutation check: record() wrote through its own withWorkspace transaction (on a second pooled connection) instead of ctx.tx -> this test failed (the entry survived)
  it('a decision write that fails after the audit insert leaves no entry for that decision', async () => {
    const decision = { type: 'decision', id: id(301) };
    await expect(
      withWorkspace(app, W1, async (tx) => {
        await audit.record(as(tx, W1), { action: 'decision.recorded', subject: decision, note: 'Advance to Round 2' });
        throw new Error('decision write failed');
      }),
    ).rejects.toThrow('decision write failed');
    expect(await audit.listFor(W1, decision)).toEqual([]);
  });
});

describe('Scenario Outline: Entries cannot be changed', () => {
  const statements = {
    UPDATE: sql`update audit.entry set note = 'rewritten'`,
    DELETE: sql`delete from audit.entry`,
    TRUNCATE: sql`truncate audit.entry`,
  };
  // First layer: aivera_app has INSERT and SELECT only.
  // SAFETY: mutation check: GRANT UPDATE, DELETE, TRUNCATE ON audit.entry TO aivera_app -> these failed (the trigger's RAISE, not permission denied)
  it.each(Object.keys(statements) as (keyof typeof statements)[])(
    'the application role running %s on audit.entry is refused (42501) and nothing changes',
    async (statement) => {
      const before = await notes();
      expect(before.length).toBeGreaterThan(0);
      await expect(withWorkspace(app, W1, (tx) => tx.execute(statements[statement]))).rejects.toThrow(
        PERMISSION_DENIED,
      );
      expect(await notes()).toEqual(before);
    },
  );

  // Second layer, which holds even for the table owner: the append-only trigger.
  // SAFETY: mutation check: dropped triggers entry_append_only and entry_no_truncate -> these failed (the owner's statements succeeded)
  it.each(Object.keys(statements) as (keyof typeof statements)[])(
    "even the owner running %s on audit.entry is refused by the append-only trigger's RAISE (42501, exec_stmt_raise)",
    async (statement) => {
      const before = await notes();
      await expect(withWorkspace(migrator, W1, (tx) => tx.execute(statements[statement]))).rejects.toThrow(APPEND_ONLY);
      expect(await notes()).toEqual(before);
    },
  );

  // The triggers are ENABLE ALWAYS, so replica mode (which skips ordinary triggers) does not get round them.
  // SAFETY: mutation check: ALTER TABLE audit.entry ENABLE TRIGGER (not ALWAYS) on both triggers -> these failed (the superuser's statements succeeded)
  it.each(Object.keys(statements) as (keyof typeof statements)[])(
    'a superuser in session_replication_role = replica running %s is still refused',
    async (statement) => {
      const before = await notes();
      await expect(
        admin.transaction(async (tx) => {
          await tx.execute(sql`set local session_replication_role = replica`);
          await tx.execute(statements[statement]);
        }),
      ).rejects.toThrow(APPEND_ONLY);
      expect(await notes()).toEqual(before);
    },
  );
});

describe('Scenario: A note is required where a person changes an outcome', () => {
  it('"decision.recorded" without a note is refused by record() and by the database', async () => {
    const decision = { type: 'decision', id: id(302) };
    await expect(
      withWorkspace(app, W1, (tx) => audit.record(as(tx, W1), { action: 'decision.recorded', subject: decision })),
    ).rejects.toThrow('A note is required for this action');
    // SAFETY: mutation check: dropped constraint entry_note_check -> this assertion failed (the insert succeeded)
    await expect(
      withWorkspace(app, W1, (tx) =>
        tx.execute(sql`insert into audit.entry (id, workspace_id, occurred_at, actor_type, action, subject_type, subject_id)
          values (${id(901)}, ${W1}, now(), 'system', 'decision.recorded', 'decision', ${decision.id})`),
      ),
    ).rejects.toThrow(expect.objectContaining({ code: '23514' }));
    expect(await audit.listFor(W1, decision)).toEqual([]);
  });
});

describe('Scenario: Audit entries are workspace-isolated', () => {
  beforeAll(async () => {
    await withWorkspace(app, W2, async (tx) => {
      for (let i = 0; i < 10; i++)
        await audit.record(as(tx, W2), {
          action: 'rubric.approved',
          subject: DANIEL,
          note: 'Synthetic.',
          after: { version: i },
        });
    });
  });

  it("W1 listing its entries for a subject gets none of W2's", async () => {
    const entries = await audit.listFor(W1, DANIEL);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.workspaceId === W1)).toBe(true);
    expect(await audit.listFor(W2, DANIEL)).toHaveLength(10);
  });

  // SAFETY: mutation check: replaced policy entry_tenant_isolation with USING (true) -> this test failed (saw W2's 10 entries)
  // SAFETY: mutation check: NO FORCE + DISABLE ROW LEVEL SECURITY on audit.entry -> this test failed (saw W2's 10 entries)
  it('with no repository filter, a W1 transaction sees no W2 entry, and none with no workspace set', async () => {
    const rows = await withWorkspace(app, W1, (tx) =>
      tx.execute<{ workspace_id: string }>(sql`select workspace_id from audit.entry`),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.workspace_id))).toEqual(new Set([W1]));
    expect([...(await app.execute(sql`select * from audit.entry`))]).toEqual([]);
  });

  it("a W1 transaction cannot write an entry into W2 (the policy's WITH CHECK)", async () => {
    await expect(
      withWorkspace(app, W1, (tx) =>
        audit.record(as(tx, W2), { action: 'rubric.approved', subject: DANIEL, note: 'Synthetic.' }),
      ),
    ).rejects.toThrow(expect.objectContaining({ code: '42501' }));
  });
});

describe('Scenario: No raw personal data in before and after', () => {
  const merged = { type: 'candidate', id: id(202) };

  it('"candidate.merged" holds ids and field names', async () => {
    await withWorkspace(app, W1, (tx) =>
      audit.record(as(tx, W1), {
        action: 'candidate.merged',
        subject: merged,
        before: { candidateId: DANIEL.id, duplicateId: merged.id },
        after: { candidateId: DANIEL.id, mergedFields: 'email,phone' },
      }),
    );
    expect(await audit.listFor(W1, merged)).toEqual([
      expect.objectContaining({ after: { candidateId: DANIEL.id, mergedFields: 'email,phone' } }),
    ]);
  });

  it('an email address or phone number in after is refused and nothing is written', async () => {
    const other = { type: 'candidate', id: id(203) };
    for (const after of [{ email: 'daniel.novak@example.com' }, { phone: '+971 50 000 0000' }])
      await expect(
        withWorkspace(app, W1, (tx) => audit.record(as(tx, W1), { action: 'candidate.merged', subject: other, after })),
      ).rejects.toThrow(new AuditError('personal_data'));
    expect(await audit.listFor(W1, other)).toEqual([]);
  });
});

// AIV-P2-035 (ADR-012): the platform audit log of operator actions. Pia Platform is a synthetic operator; only her
// opaque id is stored.
describe('Scenario: An operator opens the console (the platform audit log)', () => {
  const PIA = id(601);
  const platformRows = () =>
    admin.execute<{ actor_id: string; action: string; occurred_at: string; subject_id: string | null }>(
      sql`select actor_id, action, to_json(occurred_at) #>> '{}' as occurred_at, subject_id
        from audit.platform_entry where actor_id = ${PIA}`,
    );
  // One entry for every case below, so none depends on another's order.
  beforeAll(() => audit.recordPlatform({ actorId: PIA, action: 'ops.console_opened' }));

  it('recordPlatform writes one "ops.console_opened" entry with her user id and the time, and no workspace', async () => {
    expect([...(await platformRows())]).toEqual([
      { actor_id: PIA, action: 'ops.console_opened', occurred_at: '2026-11-12T09:30:00+00:00', subject_id: null },
    ]);
  });

  it('an action that is not on the list is refused by recordPlatform and by the database', async () => {
    await expect(
      audit.recordPlatform({ actorId: PIA, action: 'workspace.created' as 'ops.console_opened' }),
    ).rejects.toThrow(new AuditError('unknown_action'));
    await expect(
      app.execute(sql`insert into audit.platform_entry (id, occurred_at, actor_id, action)
        values (${id(602)}, now(), ${PIA}, 'workspace.created')`),
    ).rejects.toThrow(expect.objectContaining({ code: '23514' }));
  });

  // SAFETY: mutation check: removed the REVOKE in 0010_platform_entry_append_only -> the SELECT, UPDATE and DELETE cases
  // failed (select returned rows; update and delete hit the trigger, not permission denied)
  it.each([
    ['SELECT', sql`select * from audit.platform_entry`],
    ['UPDATE', sql`update audit.platform_entry set note = 'rewritten'`],
    ['DELETE', sql`delete from audit.platform_entry`],
    ['TRUNCATE', sql`truncate audit.platform_entry`],
  ])(
    'the application role running %s on audit.platform_entry is refused (42501): insert-only',
    async (_s, statement) => {
      await expect(app.execute(statement)).rejects.toThrow(PERMISSION_DENIED);
      expect(await platformRows()).toHaveLength(1);
    },
  );

  it('even the owner cannot change an entry: the append-only trigger raises', async () => {
    await expect(migrator.execute(sql`delete from audit.platform_entry`)).rejects.toThrow(APPEND_ONLY);
    expect(await platformRows()).toHaveLength(1);
  });
});

// AIV-P2-133: one job's trail for its CSV export. Synthetic opaque ids.
describe("Scenario: Only this job's entries, oldest first", () => {
  const JOB = id(501);
  const OTHER_JOB = id(502);
  const RESULT = id(511);
  const OTHER_RESULT = id(512);
  const job = { jobId: JOB, resultIds: [RESULT] };
  const reason = 'Synthetic reason';

  /** Every action the trail holds, written the way each module writes it: about the job, its id, or its result. */
  const writeTrail = (workspaceId: string, jobId: string, resultId: string, first: Date) =>
    withWorkspace(app, workspaceId, async (tx) => {
      const entries: NewEntry[] = [
        { action: 'rubric.approved', subject: { type: 'rubric_version', id: id(521) }, after: { jobId, version: 2 } },
        { action: 'score.changed', subject: DANIEL, after: { resultId, backedScore: 55 } },
        { action: 'application.stage_changed', subject: { type: 'application', id: id(522) }, after: { jobId } },
        { action: 'decision.recorded', subject: DANIEL, after: { jobId, decision: 'advance' } },
        { action: 'hire.recorded', subject: DANIEL, after: { jobId } },
        { action: 'job.stage_changed', subject: { type: 'job', id: jobId }, after: { stage: 'decision' } },
        { action: 'job.closed', subject: { type: 'job', id: jobId }, after: { stage: 'closed' } },
        { action: 'job.reopened', subject: { type: 'job', id: jobId }, after: { stage: 'decision' } },
        // AIV-P1-476: the job's requests, packs, shares, invitations and bookings, by `after.jobId`.
        { action: 'evidence_request.sent', subject: { type: 'evidence_request', id: id(523) }, after: { jobId } },
        { action: 'pack.member_added', subject: DANIEL, after: { packId: id(524), jobId } },
        { action: 'pack.shared', subject: { type: 'pack', id: id(524) }, after: { jobId, shareId: id(525) } },
        {
          action: 'member.invited',
          subject: { type: 'invitation', id: id(526) },
          after: { role: 'interviewer', jobId },
        },
        { action: 'interview.scheduled', subject: { type: 'interview', id: id(527) }, after: { jobId } },
        // On the job, but not in its trail.
        { action: 'rubric.saved', subject: { type: 'rubric_version', id: id(521) }, after: { jobId, version: 3 } },
        { action: 'job.details_updated', subject: { type: 'job', id: jobId } },
      ];
      // Written newest first, a minute apart, so insertion order is not time order.
      for (const [i, entry] of [...entries.entries()].toReversed())
        await createAudit(app, () => new Date(first.getTime() + i * 60_000)).record(as(tx, workspaceId), {
          note: reason,
          ...entry,
        });
    });

  beforeAll(async () => {
    await writeTrail(W1, JOB, RESULT, NOW);
    await writeTrail(W1, OTHER_JOB, OTHER_RESULT, NOW);
  });

  // SAFETY: mutation check: dropped the job filter (the `or`) from listForJob -> this test failed (the other job's entries too)
  // SAFETY: mutation check: dropped 'evidence_request.sent' from JOB_TRAIL_ACTIONS -> this test failed (no request row)
  it("lists the job's approval, score change, stage changes, decision and hire in time order, and no other job's", async () => {
    const entries = await withWorkspace(app, W1, (tx) => audit.listForJob(W1, job, { tx }));
    expect(entries.map((e) => e.action)).toEqual([
      'rubric.approved',
      'score.changed',
      'application.stage_changed',
      'decision.recorded',
      'hire.recorded',
      'job.stage_changed',
      'job.closed',
      'job.reopened',
      'evidence_request.sent',
      'pack.member_added',
      'pack.shared',
      'member.invited',
      'interview.scheduled',
    ]);
    expect(
      entries.every((e) =>
        [e.after?.['jobId'], e.after?.['resultId'], e.subject.id].some((v) => v === JOB || v === RESULT),
      ),
    ).toBe(true);
    expect(entries.map((e) => e.occurredAt.getTime())).toEqual(entries.map((_, i) => NOW.getTime() + i * 60_000));
  });

  it('a job with nothing audited has no entries', async () => {
    const none = await withWorkspace(app, W1, (tx) => audit.listForJob(W1, { jobId: id(503), resultIds: [] }, { tx }));
    expect(none).toEqual([]);
  });

  // SAFETY: mutation check: removed listForJob's workspace filter -> still blocked by row-level security; disabled row-level security on audit.entry as well -> this test failed (W1's 13 entries)
  it("another workspace asking for the job's trail by its id gets nothing", async () => {
    expect(await withWorkspace(app, W2, (tx) => audit.listForJob(W2, job, { tx }))).toEqual([]);
  });

  // The repository filter names W1 here, so row-level security on the W2 transaction is the only layer left.
  // SAFETY: mutation check: disabled row-level security on audit.entry -> this test failed (W1's 13 entries)
  it('row-level security alone blocks the read when the workspace filter does not', async () => {
    expect(await withWorkspace(app, W2, (tx) => audit.listForJob(W1, job, { tx }))).toEqual([]);
  });
});

const noteRows = (person: string) =>
  admin.execute<{ text: string }>(sql`select text from audit.note where person_id = ${person}`);

// AIV-P1-407 (ADR-025): a note about a person lives in audit.note, so erasing them removes its text and nothing else.
// Cara Candidate and Hana Candidate are synthetic; only their opaque ids are stored.
describe('Feature: Audit notes can be erased', () => {
  const CARA = id(301);
  const HANA = id(302);
  const PACK = id(303);
  const decide = (candidate: string, note: string) =>
    withWorkspace(app, W2, (tx) =>
      audit.record(as(tx, W2), {
        action: 'decision.recorded',
        subject: { type: 'candidate', id: candidate },
        note,
        after: { packId: PACK, decision: 'advance' },
      }),
    );

  beforeAll(async () => {
    await decide(CARA, 'Cara Candidate: strongest evidence on evaluation');
    await decide(HANA, 'Hana Candidate: strong system design');
  });

  it('the note is stored apart from the entry, which references it by id', async () => {
    const [row] = await admin.execute<{ note: string | null; note_id: string | null }>(
      sql`select note, note_id from audit.entry where subject_id = ${CARA}`,
    );
    expect(row).toEqual({ note: null, note_id: expect.any(String) });
    expect([...(await noteRows(CARA))]).toEqual([{ text: 'Cara Candidate: strongest evidence on evaluation' }]);
  });

  // SAFETY: mutation check: erasure of notes skipped (personErasure deleted nothing) -> erased-note-unreadable test failed
  it('Scenario: Erasing a person removes the personal text of their audit notes (erased-note-unreadable)', async () => {
    expect(await withWorkspace(app, W2, (tx) => personErasure.erase(tx, W2, CARA))).toEqual({ note: 1 });
    const [entry] = await audit.listFor(W2, { type: 'candidate', id: CARA });
    expect(entry).toMatchObject({
      action: 'decision.recorded',
      actor: { type: 'user', id: INTERVIEWER },
      occurredAt: NOW,
      subject: { type: 'candidate', id: CARA },
      after: { packId: PACK, decision: 'advance' },
      note: null,
      noteRemoved: true,
    });
    expect([...(await noteRows(CARA))]).toEqual([]);
  });

  it("Scenario: Other people's notes are untouched", async () => {
    const [entry] = await audit.listFor(W2, { type: 'candidate', id: HANA });
    expect(entry?.note).toBe('Hana Candidate: strong system design');
    expect(entry?.noteRemoved).toBeUndefined();
  });

  it('Scenario: Entries stay immutable: UPDATE, DELETE and TRUNCATE are refused for every role', async () => {
    for (const db of [app, migrator, admin]) {
      await expect(
        withWorkspace(db, W2, (tx) => tx.execute(sql`update audit.entry set note = 'x' where subject_id = ${HANA}`)),
      ).rejects.toThrow();
      await expect(
        withWorkspace(db, W2, (tx) => tx.execute(sql`delete from audit.entry where subject_id = ${HANA}`)),
      ).rejects.toThrow();
      await expect(db.execute(sql`truncate audit.entry`)).rejects.toThrow();
    }
  });

  it('the note table: row-level security keeps another workspace out, and aivera_app may not update a note', async () => {
    const seen = await withWorkspace(app, W1, (tx) =>
      tx.execute(sql`select id from audit.note where person_id = ${HANA}`),
    );
    expect([...seen]).toEqual([]);
    // Erasing from the wrong workspace scope deletes nothing.
    expect(await withWorkspace(app, W1, (tx) => personErasure.erase(tx, W2, HANA))).toEqual({ note: 0 });
    expect([...(await noteRows(HANA))]).toHaveLength(1);
    await expect(
      withWorkspace(app, W2, (tx) => tx.execute(sql`update audit.note set text = 'x' where person_id = ${HANA}`)),
    ).rejects.toEqual(PERMISSION_DENIED);
  });
});
