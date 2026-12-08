import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract, LiveProcessReads } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { applicationRecords, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-140: archive and restore against real PostgreSQL, connected as the non-owner aivera_app role. The person's
// archive state, the audit, the Inbox, the ranking's applicant list, the restore on arrival and the merge rule are real;
// the interviews, decision packs and evidence requests the live-process check reads are those modules' contracts
// (tested in their own suites), given here as the lists they would return. Synthetic cast (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a1e1';
const HASSAN = '0190d4a2-0000-7000-8000-0000000000a5';
const RAMI = '0190d4a2-0000-7000-8000-0000000000a6';
const OMAR = '0190d4a2-0000-7000-8000-0000000000a7';
const DEC3 = Date.parse('2026-12-03T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let candidates: CandidatesContract;
let intake: IntakeContract;
let w1: string;
let w2: string;
let clock = DEC3;
const ids = {} as Record<'hala' | 'fatima' | 'sara' | 'arjun' | 'omar' | 'maria', string>;
const jobIds = {} as Record<'ai' | 'qa', string>;

// What the interviews, decisions and evidence contracts would return; a test changes them.
const live = {
  interviews: [] as { candidateId: string; jobId: string }[],
  packs: new Map<string, string[]>(),
  requests: new Map<string, string[]>(),
};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const now = () => new Date((clock += 60_000));
const sql1 = (statement: ReturnType<typeof sql>) => withWorkspace(app, w1, (tx) => tx.execute(statement));

const newWorkspace = async (name: string) =>
  (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: AYESHA }))
    .id;
const newJob = (workspaceId: string, title: string) =>
  as(
    AYESHA,
    workspaceId,
    async (ctx) =>
      (await jobs.createJob(ctx, { title, jobType: 'ai_llm_engineering', description: `${title}.`, synthetic: true }))
        .id,
  );
const apply = (workspaceId: string, displayName: string, email: string, jobId: string) =>
  as(AYESHA, workspaceId, async (ctx) => {
    const [first] = (
      await intake.receiveBatch(ctx, {
        jobId,
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        batchId: crypto.randomUUID(),
        arrivals: [
          {
            person: { displayName, identifiers: [{ type: 'email', value: email }], synthetic: true },
            source: 'email',
            fileIds: [crypto.randomUUID()],
          },
        ],
      })
    ).applications;
    return { personId: first?.personId ?? '', applicationId: first?.applicationId ?? '' };
  });
const archive = (personIds: string[], reason = 'Moved abroad', userId = AYESHA) =>
  as(userId, w1, (ctx) => candidates.archivePeople(ctx, { personIds, reason }));
const restore = (personIds: string[], reason = 'Back in the UAE', userId = AYESHA) =>
  as(userId, w1, (ctx) => candidates.restorePeople(ctx, { personIds, reason }));
const archivedIds = async () =>
  (
    await as(AYESHA, w1, (ctx) => candidates.searchPeople(ctx, { query: '', offset: 0, limit: 100, archived: true }))
  ).people.map((p) => p.id);
const activeIds = async () =>
  (await as(AYESHA, w1, (ctx) => candidates.searchPeople(ctx, { query: '', offset: 0, limit: 100 }))).people.map(
    (p) => p.id,
  );
const trail = (personId: string) => audit.listFor(w1, { type: 'candidate', id: personId });
const inbox = (jobId: string) => as(AYESHA, w1, (ctx) => intake.listNewApplications(ctx, jobId));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, now);
  // As apps/web/src/server/people.ts wires it, with the three other modules' reads given as lists.
  const reads: LiveProcessReads = {
    applications: (ctx, personIds) => intake.listApplicationsOfPeople(ctx, personIds),
    jobs: async (ctx) =>
      (await jobs.listJobs(ctx)).map((j) => ({ id: j.id, title: j.title, closed: j.stage === 'closed' })),
    ongoingInterviews: async () => live.interviews,
    undecidedInPacks: async (_ctx, jobId) => live.packs.get(jobId) ?? [],
    openRequests: async (_ctx, jobId) => live.requests.get(jobId) ?? [],
  };
  candidates = createCandidates(workspaces, now, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(now),
    liveProcess: reads,
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, now);
  w1 = await newWorkspace('Meridian Talent');
  w2 = await newWorkspace('Gulf Talent Partners');
  jobIds.ai = await newJob(w1, 'Senior AI Engineer');
  jobIds.qa = await newJob(w1, 'QA Automation Engineer');
  const hala = await apply(w1, 'Hala Saleh', 'hala.saleh@example.com', jobIds.ai);
  ids.hala = hala.personId;
  ids.fatima = (await apply(w1, 'Fatima Al Hammadi', 'fatima.hammadi@example.com', jobIds.qa)).personId;
  ids.sara = (await apply(w1, 'Sara Al Qahtani', 'sara.alqahtani@example.com', jobIds.ai)).personId;
  ids.arjun = (await apply(w1, 'Arjun Menon', 'arjun.menon@example.com', jobIds.ai)).personId;
  ids.omar = (await apply(w1, 'Omar Al Suwaidi', 'omar.suwaidi@example.com', jobIds.qa)).personId;
  const maria = await apply(w1, 'Maria Santos', 'maria.santos@example.com', jobIds.ai);
  ids.maria = maria.personId;
  await sql1(sql`update intake.application set stage = 'in_pool' where id = ${hala.applicationId}`);
  await sql1(sql`update intake.application set stage = 'not_advanced' where id = ${maria.applicationId}`);
  // One evidence source of Hala's, so "her evidence is unchanged" compares a real row.
  await sql1(sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, captured_at, synthetic, created_at)
    values (${crypto.randomUUID()}, ${w1}, ${ids.hala}, 'cv', 'Synthetic CV', now(), true, now())`);
  live.interviews.push({ candidateId: ids.sara, jobId: jobIds.ai });
  live.packs.set(jobIds.ai, [ids.arjun]);
  live.requests.set(jobIds.qa, [ids.omar]);
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${HASSAN}, 'hiring_owner', 'active'), (${w1}, ${RAMI}, 'interviewer', 'active')`),
  );
  await withWorkspace(app, w2, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w2}, ${OMAR}, 'recruiter', 'active')`,
    ),
  );
  for (const userId of [HASSAN, RAMI])
    await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId, jobId: jobIds.ai }));
}, 300_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Archive one person after a preview', () => {
  it('Hala leaves All people for "Archived", with who, when and why, audited, and nothing else changes', async () => {
    const before = await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`select
        (select count(*) from notifications.outbox) as emails,
        (select stage from intake.application where person_id = ${ids.hala}) as stage,
        (select md5(coalesce(jsonb_agg(to_jsonb(s) order by s.id)::text, '')) from evidence.source s
          where s.candidate_id = ${ids.hala}) as sources,
        (select md5(coalesce(jsonb_agg(to_jsonb(i) order by i.id)::text, '')) from evidence.item i
          where i.candidate_id = ${ids.hala}) as items,
        (select md5(coalesce(jsonb_agg(to_jsonb(r) order by r.id)::text, '')) from assessment.result r
          where r.candidate_id = ${ids.hala}) as scores`),
    );
    expect(await as(AYESHA, w1, (ctx) => candidates.previewArchive(ctx, [ids.hala]))).toEqual([]);
    await expect(archive([ids.hala], '  ')).rejects.toMatchObject({ code: 'archive_reason' });
    expect(await archivedIds()).toEqual([]);

    expect(await archive([ids.hala])).toEqual({ archived: [ids.hala], blocked: [] });
    expect(await activeIds()).not.toContain(ids.hala);
    const [listed] = (
      await as(AYESHA, w1, (ctx) =>
        candidates.searchPeople(ctx, { query: 'hala', offset: 0, limit: 5, archived: true }),
      )
    ).people;
    expect(listed).toMatchObject({ id: ids.hala, archivedBy: AYESHA, archiveReason: 'Moved abroad' });
    expect(listed?.archivedAt).toBeInstanceOf(Date);
    // The reason is read only by the list that shows it, never with the person the contract gives everywhere else.
    const record = await as(AYESHA, w1, (ctx) => candidates.getPerson(ctx, ids.hala));
    expect(record).not.toHaveProperty('archiveReason');
    const [entry] = (await trail(ids.hala)).filter((e) => e.action === 'candidate.archived');
    expect(entry).toMatchObject({ actor: { type: 'user', id: AYESHA }, note: 'Moved abroad' });
    // SAFETY: mutation check: set stage = 'withdrawn' in the store's archive update -> this test failed (stage changed)
    // SAFETY: mutation check: relabelled Hala's evidence.source in the store's archive update -> this test failed
    const after = await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`select
        (select count(*) from notifications.outbox) as emails,
        (select stage from intake.application where person_id = ${ids.hala}) as stage,
        (select md5(coalesce(jsonb_agg(to_jsonb(s) order by s.id)::text, '')) from evidence.source s
          where s.candidate_id = ${ids.hala}) as sources,
        (select md5(coalesce(jsonb_agg(to_jsonb(i) order by i.id)::text, '')) from evidence.item i
          where i.candidate_id = ${ids.hala}) as items,
        (select md5(coalesce(jsonb_agg(to_jsonb(r) order by r.id)::text, '')) from assessment.result r
          where r.candidate_id = ${ids.hala}) as scores`),
    );
    expect(after).toEqual(before);
    // The evidence hash covers a real row, not an empty set.
    expect((before[0] as { sources: string }).sources).not.toBe('d41d8cd98f00b204e9800998ecf8427e');
  });
});

describe('Scenario: Restore', () => {
  it('Hala is back in All people and the pool as before, audited', async () => {
    expect(await restore([ids.hala])).toEqual({ restored: [ids.hala] });
    expect(await activeIds()).toContain(ids.hala);
    expect((await as(AYESHA, w1, (ctx) => intake.listApplicationsOfPeople(ctx, [ids.hala])))[0]?.stage).toBe('in_pool');
    expect((await trail(ids.hala)).at(-1)).toMatchObject({ action: 'candidate.restored', note: 'Back in the UAE' });
    // A second restore restores nobody and audits nothing.
    expect(await restore([ids.hala])).toEqual({ restored: [] });
  });
});

describe('Scenario Outline: Not while a process is running', () => {
  // SAFETY: mutation check: skipped blocks() in archivePeople (application/archive.ts) -> this test failed (all three archived)
  it.each([
    ['Sara, with a Round 1 interview planned', 'sara', { kind: 'process', jobTitle: 'Senior AI Engineer' }],
    ['Arjun, in a pack with no recorded decision', 'arjun', { kind: 'process', jobTitle: 'Senior AI Engineer' }],
    ['Omar, with an open evidence request', 'omar', { kind: 'request' }],
  ] as const)('%s: nothing changes', async (_who, key, block) => {
    expect(await archive([ids[key]])).toEqual({ archived: [], blocked: [{ personId: ids[key], block }] });
    expect(await archivedIds()).not.toContain(ids[key]);
  });

  it('an interview planned between the preview and the confirm still blocks', async () => {
    expect(await as(AYESHA, w1, (ctx) => candidates.previewArchive(ctx, [ids.fatima]))).toEqual([]);
    live.interviews.push({ candidateId: ids.fatima, jobId: jobIds.qa });
    expect((await archive([ids.fatima])).archived).toEqual([]);
    live.interviews.pop();
  });
});

describe('Scenario: Several people at once', () => {
  it('archives Fatima and Hala once each on two confirms at once, leaves Sara, and the Inbox drops Fatima', async () => {
    expect((await inbox(jobIds.qa)).map((a) => a.personId)).toContain(ids.fatima);
    const both = await Promise.all([
      archive([ids.fatima, ids.hala, ids.sara], 'Not hiring for these now'),
      archive([ids.fatima, ids.hala, ids.sara], 'Not hiring for these now'),
    ]);
    expect(both.flatMap((r) => r.archived).toSorted()).toEqual([ids.fatima, ids.hala].toSorted());
    expect(both.every((r) => r.blocked.map((b) => b.personId).join() === ids.sara)).toBe(true);
    for (const id of [ids.fatima, ids.hala])
      expect(
        (await trail(id)).filter((e) => e.action === 'candidate.archived' && e.note === 'Not hiring for these now'),
      ).toHaveLength(1);
    // SAFETY: mutation check: kept archived people in listNewApplications -> this test failed (Fatima still listed)
    expect((await inbox(jobIds.qa)).map((a) => a.personId)).not.toContain(ids.fatima);
  });
});

describe('Scenario: A new application brings the person back', () => {
  // SAFETY: mutation check: skipped restoreOnArrival in useMatches (application/people.ts) -> this test failed (Hala stayed archived)
  it('Hala, archived on 3 Dec, applies to QA: restored, in its Inbox reading when she was archived, audited as the system', async () => {
    await sql1(
      sql`update candidates.person set archived_at = ${new Date(DEC3).toISOString()}::timestamptz where id = ${ids.hala}`,
    );
    await apply(w1, 'Hala Saleh', 'hala.saleh@example.com', jobIds.qa);
    expect(await archivedIds()).not.toContain(ids.hala);
    const row = (await inbox(jobIds.qa)).find((a) => a.personId === ids.hala);
    expect(row?.wasArchivedAt).toEqual(new Date(DEC3));
    expect(
      (await trail(ids.hala)).find((e) => e.action === 'candidate.restored' && e.actor.type === 'system'),
    ).toMatchObject({ note: 'New application received' });
  });
});

describe('Scenario: A new application brings the person back, by every arrival path', () => {
  it('Fatima, archived, applies from the candidate site: restored by the system', async () => {
    expect(await archivedIds()).toContain(ids.fatima);
    await as(AYESHA, w1, (ctx) =>
      intake.receiveCareersApplication(ctx, {
        jobId: jobIds.ai,
        applyKey: crypto.randomUUID(),
        applicantConsented: true,
        applicant: { displayName: 'Fatima Al Hammadi', email: 'fatima.hammadi@example.com', synthetic: true },
      }),
    );
    expect(await archivedIds()).not.toContain(ids.fatima);
    expect((await trail(ids.fatima)).at(-1)).toMatchObject({
      action: 'candidate.restored',
      actor: { type: 'system' },
      note: 'New application received',
    });
  });
});

describe("Scenario: Still in the job's ranking and history", () => {
  it('Maria, not advanced and archived, keeps her place on the job, marked archived', async () => {
    expect((await archive([ids.maria], 'Not advanced, tidying')).archived).toEqual([ids.maria]);
    const applicants = await as(AYESHA, w1, (ctx) => intake.listApplicationsForJob(ctx, jobIds.ai));
    const maria = applicants.find((a) => a.personId === ids.maria);
    expect(maria).toMatchObject({ displayName: 'Maria Santos', stage: 'not_advanced' });
    expect(maria?.archivedAt).toBeInstanceOf(Date);
    // Everyone else's row keeps its shape.
    expect(applicants.find((a) => a.personId === ids.sara)).not.toHaveProperty('archivedAt');
  });
});

describe('Scenario: A merged record follows the surviving person', () => {
  it('an archived record merged into an active Tarek leaves him active; the undo leaves the earlier record archived', async () => {
    const old = await apply(w1, 'Tarek Mansour', 'tarek.old@example.com', jobIds.qa);
    const tarek = await apply(w1, 'Tarek Mansour', 'tarek.mansour@example.com', jobIds.ai);
    await archive([old.personId], 'Old record');
    const { mergeId } = await as(AYESHA, w1, (ctx) =>
      candidates.mergePeople(ctx, tarek.personId, old.personId, 'Same person, two emails'),
    );
    expect(await activeIds()).toContain(tarek.personId);
    expect(await archivedIds()).not.toContain(old.personId);
    await as(AYESHA, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await archivedIds()).toContain(old.personId);
    expect(await activeIds()).toContain(tarek.personId);
  });
});

describe('Scenario Outline: Who may archive', () => {
  // SAFETY: mutation check: added hiring_owner and interviewer to candidate.archive -> both cases failed
  it.each([
    ['Hassan, a hiring owner', HASSAN],
    ['Rami, an interviewer', RAMI],
  ])('%s, even granted the job, is refused and nothing changes', async (_who, userId) => {
    await expect(archive([ids.sara], 'x', userId)).rejects.toThrow(ForbiddenError);
    await expect(restore([ids.hala], 'x', userId)).rejects.toThrow(ForbiddenError);
    await expect(as(userId, w1, (ctx) => candidates.previewArchive(ctx, [ids.sara]))).rejects.toThrow(ForbiddenError);
  });

  it('a recruiter in Gulf Talent Partners does not find Hala, and archives nobody', async () => {
    const before = await archivedIds();
    expect(await as(OMAR, w2, (ctx) => candidates.archivePeople(ctx, { personIds: [ids.sara], reason: 'x' }))).toEqual({
      archived: [],
      blocked: [],
    });
    expect(await as(OMAR, w2, (ctx) => candidates.restorePeople(ctx, { personIds: [ids.maria], reason: 'x' }))).toEqual(
      { restored: [] },
    );
    expect(await archivedIds()).toEqual(before);
  });

  // RLS alone: an update with no workspace filter, in W2's scope, reaches none of W1's people.
  // SAFETY: mutation check: disabled row level security on candidates.person -> this test failed (W1's people archived)
  it('with the repository filter removed, row-level security still hides W1 from W2', async () => {
    const rows = await withWorkspace(app, w2, (tx) =>
      tx.execute(sql`update candidates.person set archived_at = now(), archived_by = ${OMAR}, archive_reason = 'x'
        where id = ${ids.sara} returning id`),
    );
    expect(rows).toHaveLength(0);
    const [seen] = await withWorkspace(app, w2, (tx) =>
      tx.execute<{ n: string }>(sql`select count(*) as n from candidates.person where archived_at is not null`),
    );
    expect(seen?.n).toBe('0');
  });
});
