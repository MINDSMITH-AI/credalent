import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import { applicationRecords } from '@credalent/intake/composition';
import type { WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evidenceStore } from '../../../modules/evidence/src/infrastructure/repository.ts';
import { interviewStore } from '../../../modules/interviews/src/infrastructure/repository.ts';

// AIV-P1-410: job scope in PostgreSQL on every table with a job_id (ADR-005 point 6), as the non-owner aivera_app role.
// Rows are seeded by the superuser with foreign keys and check constraints off, so each table is one generic row; the
// policies, not the data, are under test. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

/** Every table with a `job_id` column that the job-scope policy covers. */
const TABLES = [
  'assessment.ai_feedback',
  'assessment.calibration',
  'assessment.interview_change',
  'assessment.interview_outcome',
  'assessment.match_check',
  'assessment.match_run',
  'assessment.result',
  'candidates.note',
  'decisions.hire',
  'decisions.pack',
  'evidence.code_reading',
  'evidence.comparison',
  'evidence.competency_link',
  'evidence.mapping',
  'evidence.mapping_failure',
  'evidence.reference_detail',
  'evidence.request',
  'insights.hire',
  'insights.interview',
  'insights.pack',
  'insights.shortlist_decision',
  'intake.application',
  'intake.channel_arrivals',
  'intake.channel_switches',
  'intake.import_batches',
  'intake.job_invitations',
  'intake.outlook_links',
  'intake.sheet_imports',
  'intake.upload_links',
  'interviews.interview',
  'interviews.live_task_attempt',
  'interviews.round_plans',
  'notifications.message',
  'notifications.notification',
];

/** Children with no `job_id`: scoped through their parent, [column, parent]. */
const CHILDREN: Record<string, [string, string]> = {
  'evidence.request_item': ['request_id', 'evidence.request'],
  'evidence.portal_token': ['request_id', 'evidence.request'],
  'evidence.request_answer': ['request_id', 'evidence.request'],
  'evidence.request_question': ['request_id', 'evidence.request'],
  'evidence.request_question_answer': ['request_id', 'evidence.request'],
  'evidence.request_profile_item': ['request_id', 'evidence.request'],
  'evidence.portal_submission': ['request_id', 'evidence.request'],
  'decisions.pack_member': ['pack_id', 'decisions.pack'],
  'decisions.decision': ['pack_id', 'decisions.pack'],
  'decisions.member_summary': ['pack_id', 'decisions.pack'],
  'decisions.pack_note': ['pack_id', 'decisions.pack'],
  'decisions.member_facts': ['pack_id', 'decisions.pack'],
  'decisions.pack_share': ['pack_id', 'decisions.pack'],
  'decisions.client_response': ['share_id', 'decisions.pack_share'],
  'interviews.scorecard_drafts': ['interview_id', 'interviews.interview'],
  'interviews.guides': ['interview_id', 'interviews.interview'],
  'interviews.meeting_summaries': ['interview_id', 'interviews.interview'],
  'interviews.summary_proposals': ['summary_id', 'interviews.meeting_summaries'],
  'interviews.pending_interviewers': ['interview_id', 'interviews.interview'],
  'interviews.candidate_consents': ['interview_id', 'interviews.interview'],
  'interviews.candidate_links': ['interview_id', 'interviews.interview'],
  'interviews.transcripts': ['interview_id', 'interviews.interview'],
  'interviews.transcript_lines': ['transcript_id', 'interviews.transcripts'],
  'interviews.time_offers': ['interview_id', 'interviews.interview'],
  'interviews.live_task_prompt': ['attempt_id', 'interviews.live_task_attempt'],
  'interviews.teams_fetches': ['interview_id', 'interviews.interview'],
};

/** Deliberately outside the policy, with the reason. A new table is listed here or gets the policy. */
const EXEMPT: Record<string, string> = {
  'jobs.public_job': 'the public listing of published jobs, read with no job scope by the candidate site',
  'workspaces.job_grant': 'what the job scope is made from, read to work it out',
  'workspaces.work_group_job': 'what the job scope is made from, read to work it out',
  'workspaces.recruiter_job': 'what the job scope is made from, read to work it out',
  'candidate_accounts.consent': "the candidate's own record, under app.candidate_account_id",
  'candidate_accounts.guest_application': "the candidate's own record, under app.candidate_account_id",
  'candidate_accounts.link_code': "the candidate's own record, under app.candidate_account_id",
  'evidence.github_proof': "a candidate's proof of a GitHub account, read for every job they apply to",
  'evidence.github_proof_state': 'the sign-in behind that proof, read with it',
};
/** Their own, older job-scope policies (unset reads nothing): tested in jobs.test.ts. */
const JOBS_OWN = ['jobs.job_source_file', 'jobs.listing_decision', 'jobs.rubric_version'];

const HUDA = '0190d4a2-0000-7000-8000-0000000410aa'; // Huda Hiring, hiring owner granted Backend Engineer only
const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin
const NOW = new Date('2026-11-18T09:00:00.000Z');
const BACKEND = crypto.randomUUID();
const ANALYST = crypto.randomUUID(); // "Data Analyst", another client's

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let ws: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

type Values = Record<string, unknown>;
type Query = Pick<Db, 'execute'>;

const table = (name: string) =>
  sql.raw(
    name
      .split('.')
      .map((part) => `"${part}"`)
      .join('.'),
  );

/** A value of the column's type: any will do, the check constraints are gone. */
const generic = (type: string): unknown => {
  if (type === 'uuid') return crypto.randomUUID();
  if (type.startsWith('_')) return '{}';
  if (type === 'jsonb' || type === 'json') return '{}';
  if (type === 'bool') return false;
  if (type === 'timestamptz' || type === 'timestamp') return NOW.toISOString();
  if (type === 'date') return '2026-11-18';
  if (type === 'bytea') return '\\x00';
  if (/^(int|numeric|float)/.test(type)) return 1;
  return crypto.randomUUID();
};

/** An insert of one row: the overrides, plus a value of the right type for every other column that needs one. */
async function insertOf(name: string, overrides: Values): Promise<SQL> {
  const columns = await admin.execute<{ name: string; type: string; needed: boolean }>(sql`
    select a.attname as name, t.typname as type,
      a.attnotnull and not a.atthasdef and a.attidentity = '' as needed
    from pg_attribute a join pg_type t on t.oid = a.atttypid
    where a.attrelid = ${name}::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`);
  const row = [...columns].flatMap((c) =>
    c.name in overrides ? [[c.name, overrides[c.name]]] : c.needed ? [[c.name, generic(c.type)]] : [],
  );
  return sql`insert into ${table(name)} (${sql.join(
    row.map(([column]) => sql.raw(`"${column as string}"`)),
    sql`, `,
  )}) values (${sql.join(
    row.map(([, value]) => sql`${value}`),
    sql`, `,
  )})`;
}

/** Seeds a row as the superuser: foreign keys and triggers off (check constraints are dropped once, below). */
async function seed(name: string, overrides: Values) {
  const insert = await insertOf(name, overrides);
  await admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(insert);
  });
}

/** The row that puts `name` on a job, seeding its parents first; the child's own values are returned, not inserted. */
async function onJob(name: string, jobId: string): Promise<Values> {
  const child = CHILDREN[name];
  if (!child) return { workspace_id: ws, job_id: jobId };
  const [column, parent] = child;
  const id = crypto.randomUUID();
  await seed(parent, { ...(await onJob(parent, jobId)), id });
  return { workspace_id: ws, [column]: id };
}

/** A transaction of the app role as a member scoped to `jobs`, as `setJobScope` leaves it. */
const scoped = <T>(
  scope: 'granted' | 'all' | null,
  work: (tx: Query & Parameters<typeof evidenceStore>[0]) => Promise<T>,
) =>
  withWorkspace(app, ws, async (tx) => {
    if (scope)
      await tx.execute(sql`select set_config('app.job_scope', ${scope}, true),
        set_config('app.job_ids', ${`{${BACKEND}}`}, true), set_config('app.client_ids', '{}', true),
        set_config('app.job_hidden_ids', '{}', true)`);
    return work(tx);
  });

/** Why a statement was refused (the message is redacted: its SQLSTATE and the server routine), or '' when it ran. */
const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => '',
    (error: { code?: string; routine?: string }) => `${error.code} ${error.routine}`,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg18').start();
  admin = createDb(container.getConnectionUri());
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { PATH: process.env.PATH, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
    stdio: 'pipe',
  });
  app = createDb(urlFor('aivera_app'));
  workspaces = createWorkspaces(app, createAudit(app), () => NOW);
  ws = (
    await workspaces.createWorkspace({
      name: 'Demo',
      company: 'Demo',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  const checks = await admin.execute<{ table: string; name: string }>(sql`
    select conrelid::regclass::text as table, conname as name from pg_constraint
    where contype = 'c' and conrelid <> 0`);
  for (const c of checks) await admin.execute(sql.raw(`alter table ${c.table} drop constraint "${c.name}"`));
  for (const [id, title] of [
    [BACKEND, 'Backend Engineer'],
    [ANALYST, 'Data Analyst'],
  ])
    await seed('jobs.job', { id, workspace_id: ws, title, stage: 'round_1', client_id: null });
  await seed('workspaces.member', { workspace_id: ws, user_id: HUDA, role: 'hiring_owner', status: 'active' });
  await seed('workspaces.job_grant', { workspace_id: ws, user_id: HUDA, job_id: BACKEND });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: the policy covers every job-bearing table', () => {
  it('every table with a job_id has the policy or a listed reason', async () => {
    const found = await admin.execute<{ name: string }>(sql`
      select c.table_schema || '.' || c.table_name as name from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.column_name = 'job_id' and t.table_type = 'BASE TABLE'`);
    const unlisted = [...found].map((t) => t.name).filter((t) => !(t in EXEMPT) && !JOBS_OWN.includes(t));
    expect(unlisted.toSorted()).toEqual(TABLES.toSorted());
  });

  it('every child of a request, a pack or an interview is scoped or has a listed reason', async () => {
    const found = await admin.execute<{ name: string }>(sql`
      select distinct c.table_schema || '.' || c.table_name as name from information_schema.columns c
      where c.table_schema in ('evidence', 'decisions', 'interviews')
        and c.column_name in ('request_id', 'pack_id', 'share_id', 'interview_id', 'transcript_id', 'summary_id', 'attempt_id')
        and not exists (select 1 from information_schema.columns j where j.table_schema = c.table_schema
          and j.table_name = c.table_name and j.column_name = 'job_id')`);
    const unlisted = [...found].map((t) => t.name).filter((t) => !(t in EXEMPT));
    expect(unlisted.toSorted()).toEqual(Object.keys(CHILDREN).toSorted());
  });

  it('each is restrictive, for the app role, on reads and writes', async () => {
    const policies = await admin.execute<{ name: string; shape: string }>(sql`
      select schemaname || '.' || tablename as name,
        permissive || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' ' || (qual = with_check)::text as shape
      from pg_policies where policyname in (tablename || '_job_scope', tablename || '_granted_jobs') and qual like '%app.job_scope%'
        and qual like '%''all''%'`);
    const covered = new Map([...policies].map((p) => [p.name, p.shape]));
    for (const name of [...TABLES, ...Object.keys(CHILDREN)])
      expect.soft(covered.get(name), name).toBe('RESTRICTIVE ALL aivera_app true');
  });

  // SAFETY: mutation check: DROP POLICY application_granted_jobs ON intake.application and pack_member_job_scope ON
  // decisions.pack_member -> this test failed for both, and "Huda, through her own request context" failed
  it.each([...TABLES, ...Object.keys(CHILDREN)])(
    '%s: scoped reads only the granted job, all and unset read both, another job is refused',
    async (name) => {
      const column = CHILDREN[name]?.[0] ?? 'job_id';
      const mine = await onJob(name, BACKEND);
      const theirs = await onJob(name, ANALYST);
      await seed(name, mine);
      await seed(name, theirs);
      const both = [mine[column], theirs[column]].map(String);
      const read = (scope: 'granted' | 'all' | null) =>
        scoped(scope, async (tx) => {
          const found = await tx.execute<{ key: string }>(
            sql`select ${sql.raw(`"${column}"`)}::text as key from ${table(name)}
              where ${sql.raw(`"${column}"`)} in (${both[0]}, ${both[1]})`,
          );
          return [...found].map((r) => r.key).toSorted();
        });
      expect(await read('granted')).toEqual([both[0]]);
      // A recruiter with scope all, and a worker or public token page, which set only the workspace.
      expect(await read('all')).toEqual(both.toSorted());
      expect(await read(null)).toEqual(both.toSorted());

      const [{ may } = { may: false }] = await admin.execute<{ may: boolean }>(
        sql`select has_table_privilege('aivera_app', ${name}, 'insert') as may`,
      );
      if (!may) return;
      const insert = await insertOf(name, await onJob(name, ANALYST));
      // A row-level security check, not a missing privilege: the workspace is right, so only the job scope refuses.
      expect(await refusal(scoped('granted', (tx) => tx.execute(insert)))).toBe('42501 ExecWithCheckOptions');
    },
  );

  it('a row naming no job is every job’s: the default round plan stays readable', async () => {
    await seed('interviews.round_plans', { workspace_id: ws, job_id: null });
    const found = await scoped('granted', (tx) =>
      tx.execute(sql`select 1 from interviews.round_plans where job_id is null`),
    );
    expect([...found]).toHaveLength(1);
  });
});

describe('Scenario: a forgotten job filter does not leak', () => {
  it('Huda, through her own request context, reads no Data Analyst application with no filter at all', async () => {
    const found = await workspaces.withWorkspace({ userId: HUDA }, ws, async ({ tx }) => [
      ...(await tx.execute<{ job_id: string }>(sql`select distinct job_id from intake.application`)),
    ]);
    expect(found).toEqual([{ job_id: BACKEND }]);
  });
});

const applicationsOf = async (personId: string) =>
  (await admin.execute(sql`select 1 from intake.application where person_id = ${personId}`)).length;

describe('what must still see every job under a narrowed scope', () => {
  it('a clash and a shared meeting link on another job are found, though its interview is not listed', async () => {
    const interviewer = crypto.randomUUID();
    const meetingUrl = 'https://meet.credalent.example/room';
    await seed('interviews.interview', {
      workspace_id: ws,
      job_id: ANALYST,
      interviewer_user_id: interviewer,
      status: 'scheduled',
      scheduled_at: NOW.toISOString(),
      meeting_url: meetingUrl,
    });
    await scoped('granted', async (tx) => {
      const store = interviewStore(tx);
      expect(await store.list(ws, ['scheduled'], interviewer)).toEqual([]);
      expect((await store.bookings(ws, interviewer)).map((b) => b.scheduledAt)).toEqual([NOW]);
      expect(await store.othersOnLink(ws, meetingUrl, crypto.randomUUID())).toEqual([NOW]);
      // The caller's scope is back afterwards.
      expect(await store.list(ws, ['scheduled'], interviewer)).toEqual([]);
    });
  });

  it("another job's reference stays out of this job's evidence, and its contradiction still stands", async () => {
    const candidateId = crypto.randomUUID();
    const item = async (label: string) => {
      const sourceId = crypto.randomUUID();
      const id = crypto.randomUUID();
      await seed('evidence.source', {
        id: sourceId,
        workspace_id: ws,
        candidate_id: candidateId,
        kind: 'document',
        label,
      });
      await seed('evidence.item', { id, workspace_id: ws, candidate_id: candidateId, source_id: sourceId });
      return { id, sourceId };
    };
    const cv = await item('CV');
    const reference = await item('Reference call');
    await seed('evidence.reference_detail', {
      workspace_id: ws,
      job_id: ANALYST,
      candidate_id: candidateId,
      source_id: reference.sourceId,
      claims: '[]',
    });
    await seed('evidence.comparison', {
      workspace_id: ws,
      job_id: ANALYST,
      item_id: cv.id,
      other_item_id: crypto.randomUUID(),
      outcome: 'contradiction',
      resolution: null,
    });
    const found = await scoped('granted', (tx) => evidenceStore(tx).list(ws, { candidateId }, BACKEND));
    expect(found.map((i) => [i.id, i.openContradiction])).toEqual([[cv.id, true]]);
  });

  it("a merge and its undo move every job's application", async () => {
    const [survivorId, mergedId] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of [survivorId, mergedId])
      await seed('candidates.person', { id, workspace_id: ws, display_name: 'Daniel Demo', synthetic: true });
    for (const jobId of [BACKEND, ANALYST])
      await seed('intake.application', {
        workspace_id: ws,
        job_id: jobId,
        person_id: mergedId,
        stage: 'new',
        held: false,
      });
    const candidates = createCandidates(workspaces, () => NOW, {
      audit: createAudit(app),
      applications: applicationRecords,
      evidence: createEvidenceRecords(),
    });
    // No role that may merge is narrowed today; a narrowed context must still never leave a job's rows behind.
    const narrowed = <T>(work: (ctx: Parameters<typeof candidates.mergePeople>[0]) => Promise<T>) =>
      workspaces.withWorkspace({ userId: ALEX }, ws, async (ctx) => {
        await ctx.tx.execute(sql`select set_config('app.job_scope', 'granted', true),
          set_config('app.job_ids', ${`{${BACKEND}}`}, true)`);
        return work(ctx);
      });
    const { mergeId } = await narrowed((ctx) =>
      candidates.mergePeople(ctx, survivorId, mergedId, 'Synthetic: the same person.'),
    );
    expect([await applicationsOf(survivorId), await applicationsOf(mergedId)]).toEqual([2, 0]);
    await narrowed((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: two people after all.'));
    expect([await applicationsOf(survivorId), await applicationsOf(mergedId)]).toEqual([0, 2]);
  });
});
