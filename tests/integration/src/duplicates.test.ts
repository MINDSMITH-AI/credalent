import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { CandidateError, type CandidatesContract } from '@credalent/candidates';
import { createCandidates, createContactRecorder, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, createEvidenceRecords } from '@credalent/evidence/composition';
import type { IntakeContract, Source } from '@credalent/intake';
import { applicationRecords, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { provenAccount } from './githubProofFixture.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-018 acceptance scenarios against real PostgreSQL, connected as the non-owner aivera_app role (ADR-004, ADR-005).
// Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // creates the workspaces: admin
const MARIA = '0190d4a2-0000-7000-8000-0000000011cc'; // recruiter
const LINA = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer
const FAISAL = '0190d4a2-0000-7000-8000-0000000011ff'; // hiring owner, granted a job in AIV-P1-474's scenarios
const NOW = new Date('2026-11-20T09:00:00.000Z');
const DAY = 86_400_000;
const cvHash = (n: number) => n.toString(16).padStart(64, '0');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let candidates: CandidatesContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let w1: string;
let w2: string;
let clock = NOW;
const now = () => clock;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

const newJob = (title: string) =>
  as(
    ALEX,
    w1,
    async (ctx) =>
      (await jobs.createJob(ctx, { title, jobType: 'ai_llm_engineering', description: `${title}.`, synthetic: true }))
        .id,
  );

const arrive = (
  jobId: string,
  displayName: string,
  source: Source,
  identifiers: { email?: string; phone?: string; cv?: number },
  workspaceId = w1,
  // Runs in the arrival's transaction after it is recorded, to hold it open for the concurrent cases.
  hold?: () => Promise<void>,
) =>
  as(ALEX, workspaceId, async (ctx) => {
    const fileIds = [crypto.randomUUID()];
    const result = await intake.receiveApplication(ctx, {
      jobId,
      person: {
        displayName,
        identifiers: [
          ...(identifiers.email ? [{ type: 'email' as const, value: identifiers.email }] : []),
          ...(identifiers.phone ? [{ type: 'phone' as const, value: identifiers.phone }] : []),
          ...(identifiers.cv ? [{ type: 'cv_hash' as const, value: cvHash(identifiers.cv) }] : []),
        ],
        synthetic: true,
      },
      source,
      fileIds,
    });
    await hold?.();
    return { ...result, fileIds };
  });

// Waits until another connection is blocked on a row lock; gives up after 2 s, so a lock the code under test fails to
// take shows as a wrong result instead of a hung test.
const blockedOnLock = async () => {
  for (let tries = 0; tries < 100; tries++) {
    // admin's own connection: both app connections are in the transactions being watched.
    const [row] = await admin.execute<{ n: string }>(
      sql`select count(*) as n from pg_stat_activity where wait_event_type = 'Lock'`,
    );
    if (Number(row?.n) > 0) return;
    await sleep(20);
  }
};

const repository = (candidateId: string, name: string) =>
  as(ALEX, w1, (ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: {
        kind: 'repository',
        label: name,
        url: `https://code.credalent.example/${name}`,
        blobFileId: null,
        capturedAt: NOW,
        checkedAt: NOW,
        checkMethod: 'Commit history',
      },
      items: [
        {
          excerpt: 'authored 212 of 240 commits',
          excerptSpan: null,
          provenance: 'corroborated',
          strength: 'strong',
          limit: 'Shows the code, not its use in production.',
          competencies: [],
        },
      ],
      synthetic: true,
    }),
  );

const rows = <T extends Record<string, unknown>>(query: ReturnType<typeof sql>, workspaceId = w1) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute<T>(query))]);

/** Each application of the person: its job and its sources' channels, as the database holds them. */
const applicationsOf = (personId: string) =>
  rows<{ id: string; job_id: string; sources: string[] }>(sql`
    select a.id, a.job_id, array_agg(s.source order by s.received_at, s.id) as sources
    from intake.application a join intake.application_source s on s.application_id = a.id
    where a.person_id = ${personId} group by a.id, a.job_id order by a.id`);

const sourcesOf = async (personId: string) =>
  (await rows<{ id: string }>(sql`select id from evidence.source where candidate_id = ${personId} order by id`)).map(
    (r) => r.id,
  );

const auditFor = async (personId: string) =>
  (
    await rows<{ action: string; actor_type: string; actor_id: string | null; note: string; occurred_at: string }>(sql`
      select action, actor_type, actor_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, occurred_at from audit.entry
      where subject_type = 'candidate' and subject_id = ${personId} and action like 'candidate.%merged'
      order by occurred_at, id`)
  ).map((r) => ({ ...r, occurred_at: new Date(r.occurred_at) }));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 }); // two connections, for the concurrent cases
  const audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, now);
  candidates = createCandidates(workspaces, now, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(now),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, now);
  evidence = createEvidence(workspaces, audit, now);
  const newWorkspace = async (name: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX }))
      .id;
  w1 = await newWorkspace('Demo Hiring Co');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${LINA}, 'interviewer', 'active'),
        (${w1}, ${MARIA}, 'recruiter', 'active')`,
    ),
  );
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Nothing is joined without confirmation (AIV-P1-789)', () => {
  // SAFETY: mutation check: joined every other match into the target in useMatches (application/people.ts), as it was
  // -> this test failed (Reem Khoury's record was merged into Rana Malik's)
  it('an arrival with the email of one and the phone of another is filed under the email’s holder; both records stay and the pair is offered', async () => {
    clock = NOW;
    const [email, phone] = ['rana.malik@example.com', '+971500000002'];
    const malik = await arrive(await newJob('Data Engineer'), 'Rana Malik', 'linkedin', { email });
    clock = new Date(NOW.getTime() + 60_000);
    const khoury = await arrive(await newJob('QA Lead'), 'Reem Khoury', 'referral', { phone });
    const both = await arrive(await newJob('Staff Backend Engineer'), 'Rana Malik', 'email', { email, phone });

    expect(both.personId).toBe(malik.personId);
    const [first, second] = await as(ALEX, w1, (ctx) =>
      Promise.all([candidates.getPerson(ctx, malik.personId), candidates.getPerson(ctx, khoury.personId)]),
    );
    // The phone is contact on Rana Malik's record; Reem Khoury's alone is still known by it.
    expect(first).toMatchObject({ emails: [email], phones: [phone], mergedIntoId: null });
    expect(second).toMatchObject({ emails: [], phones: [phone], mergedIntoId: null });
    const held = sql`select type, value, person_id from candidates.person_identifier
      where person_id in (${malik.personId}, ${khoury.personId}) order by type`;
    expect(await rows(held)).toEqual([
      { type: 'email', value: email, person_id: malik.personId },
      { type: 'phone', value: phone, person_id: khoury.personId },
    ]);
    expect(
      await rows(sql`select 1 from candidates.merge where survivor_id in (${malik.personId}, ${khoury.personId})
        or merged_id in (${malik.personId}, ${khoury.personId})`),
    ).toEqual([]);
    expect([...(await auditFor(malik.personId)), ...(await auditFor(khoury.personId))]).toEqual([]);
    // Offered as a possible duplicate on the newer record, with the existing preview.
    const [report] = await as(MARIA, w1, (ctx) => candidates.detectDuplicates(ctx, [khoury.personId]));
    expect(report?.possible).toEqual([
      { personId: malik.personId, displayName: 'Rana Malik', reasons: ['same_phone'] },
    ]);
    const preview = await as(MARIA, w1, (ctx) => candidates.previewMerge(ctx, malik.personId, khoury.personId));
    expect([preview.survivor.displayName, preview.merged.displayName]).toEqual(['Rana Malik', 'Reem Khoury']);
  });
});

describe('Scenario: Two records an arrival bridges are joined by a person', () => {
  let job: string;
  let linkedin: Awaited<ReturnType<typeof arrive>>;
  let email: Awaited<ReturnType<typeof arrive>>;
  let sourceId: string;

  it('Sneha via LinkedIn and via Email stay two people when a third arrival has both details, until Maria confirms', async () => {
    clock = NOW;
    job = await newJob('Senior AI Engineer');
    linkedin = await arrive(job, 'Sneha Iyer', 'linkedin', { email: 'sneha.iyer@example.com' });
    email = await arrive(job, 'Sneha Iyer', 'email', { cv: 1 });
    expect(email.personId).not.toBe(linkedin.personId);
    ({ sourceId } = await repository(email.personId, 'sneha-rag'));

    // The CV file is the surer of the two.
    const both = await arrive(job, 'Sneha Iyer', 'email', { email: 'sneha.iyer@example.com', cv: 1 });
    expect(both.personId).toBe(email.personId);
    expect(await auditFor(email.personId)).toEqual([]);

    await as(MARIA, w1, (ctx) => candidates.mergePeople(ctx, linkedin.personId, email.personId, 'Same Sneha'));
    const people = await as(ALEX, w1, (ctx) => candidates.listPeople(ctx));
    expect(people.filter((p) => p.displayName === 'Sneha Iyer').map((p) => p.id)).toEqual([linkedin.personId]);
    // Both applied to the same job: one application, holding every source.
    expect(await applicationsOf(linkedin.personId)).toEqual([
      { id: linkedin.applicationId, job_id: job, sources: ['linkedin', 'email', 'email'] },
    ]);
    expect(await sourcesOf(linkedin.personId)).toEqual([sourceId]);
    // Her emptied application is kept for the undo, but is no longer an application of the job.
    const listed = await as(ALEX, w1, (ctx) => intake.listApplicationsForJob(ctx, job));
    expect(listed.map((a) => [a.applicationId, a.personId])).toEqual([[linkedin.applicationId, linkedin.personId]]);
    const [report] = await as(ALEX, w1, (ctx) => candidates.detectDuplicates(ctx, [linkedin.personId]));
    expect(report?.merged).toMatchObject([{ displayName: 'Sneha Iyer', automatic: false, undoable: true }]);
    expect(await auditFor(email.personId)).toMatchObject([
      { action: 'candidate.merged', actor_type: 'user', actor_id: MARIA, note: 'Same Sneha' },
    ]);
    // The survivor is assessed again with the merged evidence.
    expect(
      await rows(sql`select 1 from evidence.outbox where type = 'EvidenceRecorded.v1'
        and payload->>'candidateId' = ${linkedin.personId} and dedupe_key like 'merge:%'`),
    ).toHaveLength(1);
  });

  // SAFETY: mutation check: skipped evidence.restore in unmergePeople (application/merge.ts) -> this test failed (the repository stayed with the survivor)
  it('undoing it gives the emptied application its sources back', async () => {
    const [report] = await as(ALEX, w1, (ctx) => candidates.detectDuplicates(ctx, [linkedin.personId]));
    const mergeId = report?.merged[0]?.mergeId ?? '';
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await applicationsOf(email.personId)).toEqual([
      { id: email.applicationId, job_id: job, sources: ['email', 'email'] },
    ]);
    expect(await applicationsOf(linkedin.personId)).toEqual([
      { id: linkedin.applicationId, job_id: job, sources: ['linkedin'] },
    ]);
    expect(await sourcesOf(email.personId)).toEqual([sourceId]);
    expect(await sourcesOf(linkedin.personId)).toEqual([]);
    const listed = await as(ALEX, w1, (ctx) => intake.listApplicationsForJob(ctx, job));
    expect(listed.map((a) => a.applicationId).toSorted()).toEqual(
      [linkedin.applicationId, email.applicationId].toSorted(),
    );
  });
});

describe('Scenario: A likely duplicate needs a person', () => {
  it('"Omar Alsuwaidi" shows "Possible duplicate of Omar Al Suwaidi"; nothing is merged', async () => {
    const job = await newJob('Staff Backend Engineer');
    const first = await arrive(job, 'Omar Al Suwaidi', 'linkedin', { cv: 11 });
    const second = await arrive(job, 'Omar Alsuwaidi', 'email', { cv: 12 });
    const reports = await as(MARIA, w1, (ctx) => candidates.detectDuplicates(ctx, [first.personId, second.personId]));
    expect(reports).toEqual([
      { personId: first.personId, possible: [], merged: [] },
      {
        personId: second.personId,
        possible: [{ personId: first.personId, displayName: 'Omar Al Suwaidi', reasons: ['same_name'] }],
        merged: [],
      },
    ]);
    const people = await as(ALEX, w1, (ctx) => candidates.listPeople(ctx));
    expect(people.map((p) => p.id)).toEqual(expect.arrayContaining([first.personId, second.personId]));
  });
});

/** The files an arrival at NOW carried, as the merge preview lists them (AIV-P1-475). */
const files = (arrival: { fileIds: string[] }) => arrival.fileIds.map((fileId) => ({ fileId, receivedAt: NOW }));

/** What the worker's CV parse records (AIV-P1-025): the CV's contact on the record, never as an identifier. */
const recordCvContact = (personId: string, contact: { emails: string[]; phones: string[] }) =>
  withWorkspace(app, w1, (tx) => createContactRecorder()(tx, w1, personId, contact));

// AIV-P1-474: a CV address never merges on its own (AIV-P1-025); the duplicate check reads it once parsed and flags the
// arrival against every earlier record sharing it, contact matches first. AIV-P1-475: the preview shows each record's
// contacts and files to admins and recruiters only.
describe('Scenario: Same email and phone on another job is flagged against that record (AIV-P1-474)', () => {
  const RANA = { emails: ['rana.khoury@example.com'], phones: ['+44 7700 900102'] };
  let po: string;
  let qaRana: string;
  let vpRana: Awaited<ReturnType<typeof arrive>>;
  let poRana: string;

  beforeAll(async () => {
    const qa = await newJob('QA Automation Engineer');
    const vp = await newJob('VP of Product');
    po = await newJob('Product Owner, Payments');
    clock = new Date(NOW.getTime() + DAY);
    // The oldest Rana shares her name only; the VP one her CV's email and phone too.
    qaRana = (await arrive(qa, 'Rana Khoury', 'linkedin', { cv: 4741 })).personId;
    await recordCvContact(qaRana, { emails: ['rana.k@example.com'], phones: [] });
    clock = new Date(NOW.getTime() + 2 * DAY);
    vpRana = await arrive(vp, 'Rana Khoury', 'email', { cv: 4742 });
    await recordCvContact(vpRana.personId, RANA);
    clock = new Date(NOW.getTime() + 3 * DAY);
    // Add CVs on the second job: the CV hash only, then the parse records the same email and phone.
    const batch = await as(MARIA, w1, (ctx) =>
      intake.receiveBatch(ctx, {
        jobId: po,
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        arrivals: [
          {
            person: {
              displayName: 'Rana Khoury',
              identifiers: [{ type: 'cv_hash', value: cvHash(4743) }],
              synthetic: true,
            },
            source: 'email',
            fileIds: [crypto.randomUUID()],
          },
        ],
      }),
    );
    poRana = batch.applications[0]?.personId ?? '';
    await recordCvContact(poRana, RANA);
    clock = NOW;
    await withWorkspace(app, w1, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${FAISAL}, 'hiring_owner', 'active')`,
      ),
    );
    await as(ALEX, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId: FAISAL, jobId: po }));
  });

  // SAFETY: mutation check: dropped the contact-first sort from detectDuplicates -> this test failed (the name-only record came first)
  it('her new record is flagged against the VP record first, with every reason, then the name-only one; nothing merged', async () => {
    expect(new Set([qaRana, vpRana.personId, poRana]).size).toBe(3);
    const [report] = await as(MARIA, w1, (ctx) => candidates.detectDuplicates(ctx, [poRana]));
    expect(report?.possible).toEqual([
      { personId: vpRana.personId, displayName: 'Rana Khoury', reasons: ['same_email', 'same_phone', 'same_name'] },
      { personId: qaRana, displayName: 'Rana Khoury', reasons: ['same_name'] },
    ]);
    expect(report?.merged).toEqual([]);
    expect(
      await rows(sql`select id from candidates.merge where merged_id = ${poRana} or survivor_id = ${poRana}`),
    ).toEqual([]);
    // The Add CVs summary counts her once: "1 person · 1 possible duplicate to check".
    expect(await possibleMatches(po)).toEqual({ cvs: 1, people: 1, matched: 1 });
  });

  // Regression guard: the event schemas are strict, so the protection is there (tried: added her emails to the
  // PersonCreated.v1 payload -> ZodError before the outbox write); this checks no future event field carries them.
  it('Scenario: Nothing personal leaves the database: no event holds her email or phone', async () => {
    for (const schema of ['candidates', 'intake'] as const) {
      const payloads = await rows<{ payload: string }>(
        sql`select payload::text as payload from ${sql.identifier(schema)}.outbox`,
      );
      expect(payloads.length).toBeGreaterThan(0);
      expect(payloads.map((r) => r.payload).join('\n')).not.toMatch(/rana\.khoury@|\+447700900102/);
    }
  });

  it('Scenario: Different names with nothing shared are not paired: Arjun Menon and Kristine Dela Cruz', async () => {
    const job = await newJob('Engineering Manager');
    const kristine = await arrive(job, 'Kristine Dela Cruz', 'linkedin', { cv: 4744 });
    await recordCvContact(kristine.personId, {
      emails: ['kristine.delacruz@example.com'],
      phones: ['+44 7700 900301'],
    });
    const arjun = await arrive(job, 'Arjun Menon', 'email', { cv: 4745 });
    await recordCvContact(arjun.personId, { emails: ['arjun.menon@example.com'], phones: ['+44 7700 900202'] });
    const [report] = await as(MARIA, w1, (ctx) => candidates.detectDuplicates(ctx, [arjun.personId]));
    expect(report?.possible.map((p) => p.personId)).not.toContain(kristine.personId);
  });

  it('the merge preview shows both records’ emails, phones and files to a recruiter and an admin', async () => {
    for (const member of [MARIA, ALEX]) {
      const preview = await as(member, w1, (ctx) => candidates.previewMerge(ctx, vpRana.personId, poRana));
      expect(preview.survivor).toMatchObject({
        emails: ['rana.khoury@example.com'],
        phones: ['+447700900102'],
        applications: [
          { files: vpRana.fileIds.map((fileId) => ({ fileId, receivedAt: new Date(NOW.getTime() + 2 * DAY) })) },
        ],
      });
      expect(preview.merged).toMatchObject({ emails: ['rana.khoury@example.com'], phones: ['+447700900102'] });
    }
  });

  // SAFETY: mutation check: removed `await authorize(ctx, 'candidate.duplicates')` from previewMerge -> the interviewer and hiring owner cases failed (the preview with her contacts came back)
  it.each([
    ['the job’s hiring owner', FAISAL],
    ['an interviewer', LINA],
  ])(
    'Scenario Outline: %s gets 403 from the merge preview and the merge, and nothing is merged',
    async (_role, member) => {
      await expect(as(member, w1, (ctx) => candidates.previewMerge(ctx, vpRana.personId, poRana))).rejects.toThrow(
        ForbiddenError,
      );
      await expect(
        as(member, w1, (ctx) => candidates.mergePeople(ctx, vpRana.personId, poRana, 'Same Rana')),
      ).rejects.toThrow(ForbiddenError);
      expect((await as(ALEX, w1, (ctx) => candidates.getPerson(ctx, poRana)))?.mergedIntoId).toBeNull();
    },
  );

  // SAFETY: mutation check: ALTER POLICY person_tenant_isolation ON candidates.person USING (true) -> this test failed (W2 read her record)
  it('row-level security hides her records and contact from another workspace, with no WHERE clause on the workspace', async () => {
    const hers = sql`select id from candidates.person where 'rana.khoury@example.com' = any(emails)`;
    expect(await rows(hers)).toHaveLength(2);
    expect(await rows(hers, w2)).toEqual([]);
    const identifiers = sql`select value from candidates.person_identifier where person_id = ${poRana}`;
    expect(await rows(identifiers)).toHaveLength(1);
    expect(await rows(identifiers, w2)).toEqual([]);
  });
});

describe('Scenario: Merge preview, confirm and undo', () => {
  let job: string;
  let other: string;
  let huda: Awaited<ReturnType<typeof arrive>>;
  let dup: Awaited<ReturnType<typeof arrive>>;
  let hudaSources: string[];
  let dupSources: string[];
  let mergeId: string;

  beforeAll(async () => {
    clock = NOW;
    job = await newJob('QA Automation Engineer');
    other = await newJob('Senior Product Manager, Payments');
    huda = await arrive(job, 'Huda Al Mansoori', 'referral', { cv: 21 });
    dup = await arrive(other, 'Huda Al  Mansoori', 'whatsapp', { cv: 22 });
    hudaSources = [(await repository(huda.personId, 'huda-tests')).sourceId];
    dupSources = [(await repository(dup.personId, 'huda-checkout')).sourceId];
    // The same link on both: the duplicate's read of it stays with her, as the survivor already holds that link.
    for (const candidateId of [huda.personId, dup.personId])
      await as(ALEX, w1, (ctx) =>
        evidence.requestLinkRead(ctx, {
          candidateId,
          url: 'https://shop.credalent.example/essay',
          label: 'Write-up',
          synthetic: true,
        }),
      );
  });

  it('the preview lists which applications, at which stage, sources and evidence combine; nothing changes until confirmed', async () => {
    const preview = await as(MARIA, w1, (ctx) => candidates.previewMerge(ctx, huda.personId, dup.personId));
    expect(preview).toEqual({
      survivor: {
        personId: huda.personId,
        displayName: 'Huda Al Mansoori',
        emails: [],
        phones: [],
        applications: [{ jobId: job, stage: 'new', sources: ['referral'], files: files(huda) }],
        evidenceSources: 2,
      },
      merged: {
        personId: dup.personId,
        displayName: 'Huda Al  Mansoori',
        emails: [],
        phones: [],
        applications: [{ jobId: other, stage: 'new', sources: ['whatsapp'], files: files(dup) }],
        evidenceSources: 2,
      },
    });
    expect((await as(ALEX, w1, (ctx) => candidates.getPerson(ctx, dup.personId)))?.mergedIntoId).toBeNull();
  });

  // SAFETY: mutation check: skipped evidence.move in merge (application/merge.ts) -> this test failed (the source stayed with the duplicate)
  it('confirming moves the applications and evidence, keeps the duplicate as merged, and records who, when and why', async () => {
    clock = NOW;
    ({ mergeId } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, huda.personId, dup.personId, 'Same person, two CVs'),
    ));
    expect((await as(ALEX, w1, (ctx) => candidates.getPerson(ctx, dup.personId)))?.mergedIntoId).toBe(huda.personId);
    expect((await applicationsOf(huda.personId)).map((a) => a.id).toSorted()).toEqual(
      [huda.applicationId, dup.applicationId].toSorted(),
    );
    // Her repository and link, and the duplicate's repository.
    expect(await sourcesOf(huda.personId)).toEqual(expect.arrayContaining([...hudaSources, ...dupSources]));
    expect(await sourcesOf(huda.personId)).toHaveLength(3);
    // The duplicate's items follow their source (ON UPDATE CASCADE).
    expect(
      await rows(
        sql`select 1 from evidence.item where source_id = ${dupSources[0] ?? ''} and candidate_id = ${huda.personId}`,
      ),
    ).toHaveLength(1);
    // Her read of the link both sent stays with her; nothing is deleted.
    expect(await sourcesOf(dup.personId)).toHaveLength(1);
    expect(await auditFor(dup.personId)).toEqual([
      {
        action: 'candidate.merged',
        actor_type: 'user',
        actor_id: MARIA,
        note: 'Same person, two CVs',
        occurred_at: NOW,
      },
    ]);
    // Merging her again, or into someone merged, is refused.
    await expect(
      as(MARIA, w1, (ctx) => candidates.mergePeople(ctx, huda.personId, dup.personId, 'again')),
    ).rejects.toThrow(CandidateError);
  });

  it('a recruiter cannot undo a merge; an admin can, within the undo window', async () => {
    clock = new Date(NOW.getTime() + 3 * DAY);
    await expect(as(MARIA, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Wrong person'))).rejects.toThrow(
      ForbiddenError,
    );
  });

  it('Scenario: Undo a merge made 3 days ago restores both people and their original applications, audited', async () => {
    clock = new Date(NOW.getTime() + 3 * DAY);
    const before = await sourcesOf(huda.personId);
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect((await as(ALEX, w1, (ctx) => candidates.getPerson(ctx, dup.personId)))?.mergedIntoId).toBeNull();
    expect(await applicationsOf(huda.personId)).toEqual([
      { id: huda.applicationId, job_id: job, sources: ['referral'] },
    ]);
    expect(await applicationsOf(dup.personId)).toEqual([
      { id: dup.applicationId, job_id: other, sources: ['whatsapp'] },
    ]);
    expect(await sourcesOf(huda.personId)).toEqual(before.filter((s) => !dupSources.includes(s)));
    expect(await sourcesOf(dup.personId)).toEqual(expect.arrayContaining(dupSources));
    expect(await sourcesOf(dup.personId)).toHaveLength(2);
    expect((await auditFor(dup.personId)).at(-1)).toEqual({
      action: 'candidate.unmerged',
      actor_type: 'user',
      actor_id: ALEX,
      note: 'Two different people',
      occurred_at: clock,
    });
    await expect(as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'again'))).rejects.toMatchObject({
      code: 'merge_not_found',
    });
  });

  it('after the 30-day window an undo is refused', async () => {
    clock = NOW;
    const { mergeId: late } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, huda.personId, dup.personId, 'Same person after all'),
    );
    clock = new Date(NOW.getTime() + 30 * DAY);
    await expect(as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, late, 'Too late'))).rejects.toMatchObject({
      code: 'undo_expired',
    });
    clock = NOW;
  });
});

describe('Scenario: Never merge across workspaces', () => {
  it("detection in W1 never proposes W2's person with the same email and name", async () => {
    const jobW1 = await newJob('Data Engineer');
    const jobW2 = await as(
      ALEX,
      w2,
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title: 'Data Engineer',
            jobType: 'ai_llm_engineering',
            description: 'x',
            synthetic: true,
          })
        ).id,
    );
    const inW2 = await arrive(jobW2, 'Priya Nair', 'email', { email: 'priya.nair@example.com' }, w2);
    const inW1 = await arrive(jobW1, 'Priya Nair', 'linkedin', { email: 'priya.nair@example.com', cv: 31 });
    expect(inW1.personId).not.toBe(inW2.personId);
    const [report] = await as(ALEX, w1, (ctx) => candidates.detectDuplicates(ctx, [inW1.personId, inW2.personId]));
    expect(report).toEqual({ personId: inW1.personId, possible: [], merged: [] });
    await expect(
      as(ALEX, w1, (ctx) => candidates.mergePeople(ctx, inW1.personId, inW2.personId, 'Same Priya')),
    ).rejects.toMatchObject({ code: 'merge_people' });
  });

  // SAFETY: mutation check: ALTER POLICY merge_tenant_isolation USING (true) -> this test failed (W2 saw W1's merges)
  it("row-level security hides W1's merges from W2 and from a session with no workspace, with no WHERE clause", async () => {
    expect((await rows(sql`select workspace_id from candidates.merge`)).length).toBeGreaterThan(0);
    expect(await rows(sql`select * from candidates.merge`, w2)).toEqual([]);
    expect([...(await app.execute(sql`select * from candidates.merge`))]).toEqual([]);
  });
});

/** The Add CVs page's count (loadAddCvs, AIV-P1-284): the newest save's people with a possible duplicate. */
const possibleMatches = (jobId: string) =>
  as(MARIA, w1, async (ctx) => {
    const batch = await intake.latestBatch(ctx, jobId);
    if (!batch) return null;
    const reports = await candidates.detectDuplicates(ctx, batch.personIds);
    return { cvs: batch.cvs, people: batch.personIds.length, matched: reports.filter((r) => r.possible.length).length };
  });

describe('Scenario: The Add CVs summary counts possible matches in this workspace only (AIV-P1-284)', () => {
  // SAFETY: mutation check: dropped eq(person.workspaceId) from candidates' listPeople -> still passed (row-level
  // security holds); then also ALTER POLICY person_tenant_isolation USING (true) -> this test failed (matched: 2)
  it('Hessa from QA Automation Engineer is a possible match; Lukas of another workspace, same email, is not', async () => {
    const otherJob = await as(
      ALEX,
      w2,
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title: 'QA Lead',
            jobType: 'ai_llm_engineering',
            description: 'x',
            synthetic: true,
          })
        ).id,
    );
    await arrive(otherJob, 'Lukas Schmidt', 'email', { email: 'lukas.schmidt@example.com', cv: 41 }, w2);
    const qa = await newJob('QA Automation Engineer');
    await arrive(qa, 'Hessa Al Mazrouei', 'linkedin', { cv: 42 });
    const senior = await newJob('Senior QA Automation Engineer');
    expect(await possibleMatches(senior)).toBeNull();
    await as(MARIA, w1, (ctx) =>
      intake.receiveBatch(ctx, {
        jobId: senior,
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        arrivals: [
          ['Hessa Al Mazrouei', 43, undefined],
          ['Lukas Schmidt', 44, 'lukas.schmidt@example.com'],
          ['Lukas Schmidt', 44, 'lukas.schmidt@example.com'],
        ].map(([displayName, cv, email]) => ({
          jobId: senior,
          person: {
            displayName: String(displayName),
            identifiers: [
              { type: 'cv_hash' as const, value: cvHash(Number(cv)) },
              ...(email ? [{ type: 'email' as const, value: String(email) }] : []),
            ],
            synthetic: true,
          },
          source: 'email' as const,
          fileIds: [crypto.randomUUID()],
        })),
      }),
    );
    // Three CVs, two people (Lukas's CV twice merged in the save), one possible match: Hessa.
    expect(await possibleMatches(senior)).toEqual({ cvs: 3, people: 2, matched: 1 });
    // Row-level security, with no WHERE clause: W1 sees no person and no batch of W2, and W2 none of W1's batches.
    const lukas = sql`select id from candidates.person where 'lukas.schmidt@example.com' = any(emails)`;
    expect(await rows(lukas)).toHaveLength(1);
    expect(await rows(lukas, w2)).toHaveLength(1);
    expect(await rows(sql`select id from intake.import_batches where job_id = ${senior}`, w2)).toEqual([]);
  });

  // SAFETY: mutation check: removed `if (!job) throw new IntakeError('job_not_found')` from latestBatch -> this test failed (Lina read the batch)
  it('an interviewer not granted the job learns nothing: job not found', async () => {
    const job = await newJob('Test Automation Lead');
    await as(MARIA, w1, (ctx) =>
      intake.receiveBatch(ctx, {
        jobId: job,
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        arrivals: [
          {
            person: {
              displayName: 'Anna Schmidt',
              identifiers: [{ type: 'cv_hash', value: cvHash(45) }],
              synthetic: true,
            },
            source: 'email',
            fileIds: [crypto.randomUUID()],
          },
        ],
      }),
    );
    await expect(as(LINA, w1, (ctx) => intake.latestBatch(ctx, job))).rejects.toMatchObject({ code: 'job_not_found' });
  });
});

describe('Scenario: Interviewers cannot merge', () => {
  it('mergePeople, detection and undo as an interviewer are 403', async () => {
    const job = await newJob('ML Platform Engineer');
    const a = await arrive(job, 'Daniel Novak', 'email', { cv: 41 });
    const b = await arrive(job, 'Daniel Novak', 'linkedin', { cv: 42 });
    await expect(as(LINA, w1, (ctx) => candidates.mergePeople(ctx, a.personId, b.personId, 'x'))).rejects.toThrow(
      ForbiddenError,
    );
    await expect(as(LINA, w1, (ctx) => candidates.detectDuplicates(ctx, [b.personId]))).rejects.toThrow(ForbiddenError);
    const { mergeId } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, a.personId, b.personId, 'Same Daniel'),
    );
    await expect(as(LINA, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'x'))).rejects.toThrow(ForbiddenError);
    expect((await as(ALEX, w1, (ctx) => candidates.getPerson(ctx, b.personId)))?.mergedIntoId).toBe(a.personId);
  });
});

describe('Arrivals, merges and undos of the same people at once', () => {
  // SAFETY: mutation check: findPeople followed merges with plain reads and no lockPeople -> this test failed (the arrival was filed under the survivor while the undo was taking the merge apart)
  it("an arrival on the merged person's CV during an undo waits for it and is filed under them", async () => {
    clock = NOW;
    const tarek = await arrive(await newJob('Platform Engineer'), 'Tarek Mansour', 'referral', { cv: 81 });
    const dup = await arrive(await newJob('Infrastructure Engineer'), 'Tarek Mansour', 'whatsapp', { cv: 82 });
    const { mergeId } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, tarek.personId, dup.personId, 'Same person, two CVs'),
    );
    const gate = Promise.withResolvers<void>();
    const undone = Promise.withResolvers<void>();
    const undo = as(ALEX, w1, async (ctx) => {
      await candidates.unmergePeople(ctx, mergeId, 'Two different people');
      undone.resolve();
      await gate.promise; // holds the undo's locks until the arrival is waiting on them
    });
    await undone.promise;
    const third = await newJob('Site Reliability Engineer');
    const later = arrive(third, 'Tarek Mansour', 'email', { cv: 82 });
    await blockedOnLock();
    gate.resolve();
    await undo;
    expect((await later).personId).toBe(dup.personId);
  });

  // SAFETY: mutation check: findPeople locked once and did not lock again when the chain left the locked set -> this test failed (identifier holder or merge chain not found)
  it('an arrival that waited on a merge of its person is filed under the survivor', async () => {
    clock = NOW;
    const job = await newJob('Frontend Engineer');
    const rana = await arrive(job, 'Rana Khoury', 'referral', { cv: 85 });
    const dup = await arrive(await newJob('Design Engineer'), 'Rana Khoury', 'whatsapp', { cv: 86 });
    const gate = Promise.withResolvers<void>();
    const merged = Promise.withResolvers<void>();
    const merge = as(MARIA, w1, async (ctx) => {
      await candidates.mergePeople(ctx, rana.personId, dup.personId, 'Same Rana');
      merged.resolve();
      await gate.promise; // the arrival reads dup unmerged, then waits on the merge's locks
    });
    await merged.promise;
    const later = arrive(await newJob('Mobile Engineer'), 'Rana Khoury', 'email', { cv: 86 });
    await blockedOnLock();
    gate.resolve();
    await merge;
    expect((await later).personId).toBe(rana.personId);
  });

  // Both queue on id-ordered locks (lockPeople, a re-lock starts afresh in a savepoint), the order merge and undo use
  // too; the interleaving a deadlock needs cannot be forced from outside a transaction, so this proves the queueing only.
  it('two arrivals for the same person, each with a new CV, both land on them', async () => {
    clock = NOW;
    const job = await newJob('Backend Engineer');
    const karim = await arrive(job, 'Karim Nasser', 'referral', { email: 'karim.nasser@example.com' });
    const gate = Promise.withResolvers<void>();
    const firstIn = Promise.withResolvers<void>();
    const first = arrive(job, 'Karim Nasser', 'email', { email: 'karim.nasser@example.com', cv: 83 }, w1, async () => {
      firstIn.resolve();
      await gate.promise;
    });
    await firstIn.promise;
    const second = arrive(job, 'Karim Nasser', 'linkedin', { email: 'karim.nasser@example.com', cv: 84 });
    await blockedOnLock();
    gate.resolve();
    const [a, b] = await Promise.all([first, second]);
    expect([a.personId, b.personId]).toEqual([karim.personId, karim.personId]);
  });
});

describe('Undo moves back exactly what the merge moved (intake applicationRecords)', () => {
  // SAFETY: mutation check: restore ignored applicationSourceIds (moved the application back whole) -> this test failed (email went to the merged person)
  it("a source that arrived on a moved application after the merge stays with the survivor, in the survivor's application for that job", async () => {
    clock = NOW;
    const first = await newJob('Data Scientist');
    const second = await newJob('Forward Deployed Engineer');
    const fatima = await arrive(first, 'Fatima Al Hammadi', 'referral', { cv: 61 });
    const dup = await arrive(second, 'Fatima Al Hammadi', 'whatsapp', { cv: 62 });
    const { mergeId } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, fatima.personId, dup.personId, 'Same person, two CVs'),
    );
    const later = await arrive(second, 'Fatima Al Hammadi', 'email', { cv: 61 });
    expect([later.personId, later.applicationId]).toEqual([fatima.personId, dup.applicationId]);
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await applicationsOf(dup.personId)).toEqual([
      { id: dup.applicationId, job_id: second, sources: ['whatsapp'] },
    ]);
    expect(await applicationsOf(fatima.personId)).toEqual([
      { id: fatima.applicationId, job_id: first, sources: ['referral'] },
      { id: expect.any(String), job_id: second, sources: ['email'] },
    ]);
  });

  // Pins the `shortcut:` on intake's applicationRecords.restore: the arrival matched the merged person's own CV.
  it("an arrival after the merge by the merged person's own identifiers also stays with the survivor on undo", async () => {
    clock = NOW;
    const first = await newJob('Data Engineer');
    const second = await newJob('Analytics Engineer');
    const tarek = await arrive(first, 'Tarek Mansour', 'referral', { cv: 65 });
    const dup = await arrive(second, 'Tarek Mansour', 'whatsapp', { cv: 66 });
    const { mergeId } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, tarek.personId, dup.personId, 'Same person, two CVs'),
    );
    const later = await arrive(second, 'Tarek Mansour', 'email', { cv: 66 });
    expect([later.personId, later.applicationId]).toEqual([tarek.personId, dup.applicationId]);
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await applicationsOf(dup.personId)).toEqual([
      { id: dup.applicationId, job_id: second, sources: ['whatsapp'] },
    ]);
    expect((await applicationsOf(tarek.personId)).map((a) => [a.job_id === second, a.sources])).toEqual([
      [false, ['referral']],
      [true, ['email']],
    ]);
  });

  it('a merge stored before applicationSourceIds still undoes: its applications move back whole', async () => {
    clock = NOW;
    const job = await newJob('Applied Scientist');
    const anna = await arrive(job, 'Anna Schmidt', 'linkedin', { cv: 63 });
    const other = await newJob('Research Engineer');
    const dup = await arrive(other, 'Anna Schmidt', 'referral', { cv: 64 });
    const { mergeId } = await as(MARIA, w1, (ctx) =>
      candidates.mergePeople(ctx, anna.personId, dup.personId, 'Same Anna'),
    );
    await admin.execute(
      sql`update candidates.merge set moved = moved #- '{applications,applicationSourceIds}' where id = ${mergeId}`,
    );
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await applicationsOf(dup.personId)).toEqual([
      { id: dup.applicationId, job_id: other, sources: ['referral'] },
    ]);
  });

  // SAFETY: mutation check: dropped eq(source.candidateId, fromId) from evidence's moveSource -> this test failed (Mark's repository went to Youssef)
  it("evidence moves only what it finds where the merge left it: a stale record moves nothing, so another person's evidence stays", async () => {
    clock = NOW;
    const job = await newJob('ML Platform Engineer');
    const mark = await arrive(job, 'Mark Reyes', 'linkedin', { cv: 71 });
    const youssef = await arrive(job, 'Youssef Aziz', 'referral', { cv: 72 });
    const { sourceId } = await repository(mark.personId, 'mark-ocr');
    await withWorkspace(app, w1, (tx) =>
      createEvidenceRecords(now).restore(
        tx,
        w1,
        youssef.personId,
        crypto.randomUUID(),
        { sourceIds: [sourceId], requestIds: [] },
        crypto.randomUUID(),
      ),
    );
    expect(await sourcesOf(mark.personId)).toEqual([sourceId]);
    expect(await sourcesOf(youssef.personId)).toEqual([]);
  });
});

// AIV-P1-165 §8: the recruiter corrects a name read wrongly from a CV. Here because this suite wires the candidates
// module with the audit log, as the app does.
const renames = (personId: string, workspaceId = w1) =>
  rows<{ actor_type: string; actor_id: string; note: string; before: unknown; after: unknown; occurred_at: string }>(
    sql`select actor_type, actor_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, before, after, occurred_at from audit.entry
        where subject_type = 'candidate' and subject_id = ${personId} and action = 'candidate.renamed'
        order by seq`,
    workspaceId,
  );
const nameOf = async (personId: string, workspaceId = w1) =>
  (
    await rows<{ n: string }>(sql`select display_name as n from candidates.person where id = ${personId}`, workspaceId)
  )[0]?.n;

describe('Scenario: The recruiter can correct a name, audited (AIV-P1-165)', () => {
  const REASON = 'Typo in read name';

  it('Ayesha corrects "Maria Santo" to "Maria Santos": the name shows wherever the candidate is listed, and the audit log holds who, when and why, never a name', async () => {
    clock = new Date(NOW.getTime() + DAY);
    const job = await newJob('QA Automation Engineer');
    const other = await newJob('QA Lead');
    const maria = await arrive(job, 'Maria Santo', 'linkedin', { cv: 9181 });
    await arrive(other, 'Maria Santo', 'referral', { cv: 9181 });

    await as(MARIA, w1, (ctx) =>
      candidates.correctName(ctx, maria.personId, { name: '  Maria   Santos ', reason: ` ${REASON} ` }),
    );

    // One person record names her on every job's list: intake reads the name from it, and stores none of its own.
    for (const jobId of [job, other]) {
      const listed = await as(MARIA, w1, (ctx) => intake.listApplicationsForJob(ctx, jobId));
      expect(listed.map((a) => a.displayName)).toEqual(['Maria Santos']);
    }
    const entries = await renames(maria.personId);
    expect(entries.map((e) => ({ ...e, occurred_at: new Date(e.occurred_at) }))).toEqual([
      { actor_type: 'user', actor_id: MARIA, note: REASON, before: null, after: null, occurred_at: clock },
    ]);
    // SAFETY: mutation check: wrote `after: { displayName: name }` on the audit entry -> the audit module refused it
    // (`personal_data`) and this test failed; no name, old or new, is in the append-only log (AGENTS.md 1.2).
    expect(JSON.stringify(entries)).not.toMatch(/Santo/);
  });

  // SAFETY: mutation check: wrote the audit entry before the rename and swallowed its failure -> this test failed (the
  // name changed with nothing on record).
  it('the audit write is last in its transaction: when it fails, the name is not changed', async () => {
    const job = await newJob('QA Analyst');
    const daniel = await arrive(job, 'DANIEL NOVAK', 'linkedin', { cv: 9182 });
    const failing = createCandidates(workspaces, now, {
      audit: { record: async () => Promise.reject(new Error('audit down')) },
      applications: applicationRecords,
      evidence: createEvidenceRecords(now),
    });
    await expect(
      as(MARIA, w1, (ctx) => failing.correctName(ctx, daniel.personId, { name: 'Daniel Novak', reason: REASON })),
    ).rejects.toThrow('audit down');
    expect(await nameOf(daniel.personId)).toBe('DANIEL NOVAK');
    expect(await renames(daniel.personId)).toEqual([]);
  });

  it('refuses a correction with no reason or no name, changing nothing', async () => {
    const job = await newJob('QA Engineer');
    const priya = await arrive(job, 'Priya Nair – Senior AI Engineer', 'linkedin', { cv: 9183 });
    for (const [input, code] of [
      [{ name: 'Priya Nair', reason: '   ' }, 'name_reason'],
      [{ name: 'Priya Nair', reason: 'x'.repeat(501) }, 'name_reason'],
      [{ name: ' ', reason: REASON }, 'display_name'],
      [{ name: 'P'.repeat(201), reason: REASON }, 'name_too_long'],
    ] as const)
      await expect(as(MARIA, w1, (ctx) => candidates.correctName(ctx, priya.personId, input))).rejects.toMatchObject({
        code,
      });
    expect(await nameOf(priya.personId)).toBe('Priya Nair – Senior AI Engineer');
    expect(await renames(priya.personId)).toEqual([]);
  });

  // SAFETY: mutation check: removed `authorize(ctx, 'candidate.rename')` from the use case -> this test failed (the
  // interviewer renamed the candidate).
  it('an interviewer is refused; admins and recruiters only', async () => {
    const job = await newJob('SDET');
    const omar = await arrive(job, 'Omar Al Suwaidi', 'linkedin', { cv: 9184 });
    await expect(
      as(LINA, w1, (ctx) => candidates.correctName(ctx, omar.personId, { name: 'Omar', reason: REASON })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await nameOf(omar.personId)).toBe('Omar Al Suwaidi');
    await as(ALEX, w1, (ctx) =>
      candidates.correctName(ctx, omar.personId, { name: 'Omar Al-Suwaidi', reason: REASON }),
    );
    expect(await nameOf(omar.personId)).toBe('Omar Al-Suwaidi');
  });

  // SAFETY: mutation check: dropped `eq(person.workspaceId, workspaceId)` from the store's `rename` -> this test
  // still passed: with the repository filter gone, row-level security alone hides W1's row from W2's transaction
  // (the second layer, AGENTS.md 1.4). The raw update below asks the database the same thing with no filter at all.
  it("another workspace's person is not found, by the workspace filter and by row-level security", async () => {
    const job = await newJob('Test Engineer');
    const sara = await arrive(job, 'Sara Al Qahtani', 'linkedin', { cv: 9185 });
    // ALEX is an admin of both workspaces.
    await expect(
      as(ALEX, w2, (ctx) => candidates.correctName(ctx, sara.personId, { name: 'Someone Else', reason: REASON })),
    ).rejects.toMatchObject({ code: 'person_not_found' });
    // With no repository filter at all, row-level security still hides the row from W2's transaction.
    const touched = await rows(
      sql`update candidates.person set display_name = 'Someone Else' where id = ${sara.personId} returning id`,
      w2,
    );
    expect(touched).toEqual([]);
    expect(await nameOf(sara.personId)).toBe('Sara Al Qahtani');
    expect(await renames(sara.personId, w2)).toEqual([]);
  });

  it('a person merged into another is not renamed: the survivor carries the name', async () => {
    const job = await newJob('Release Engineer');
    const other = await newJob('Build Engineer');
    const kept = await arrive(job, 'Kristine Dela Cruz', 'linkedin', { cv: 9186 });
    const dup = await arrive(other, 'Kristine Dela Cruz', 'referral', { cv: 9187 });
    await as(MARIA, w1, (ctx) => candidates.mergePeople(ctx, kept.personId, dup.personId, 'Same person, two CVs'));
    await expect(
      as(MARIA, w1, (ctx) => candidates.correctName(ctx, dup.personId, { name: 'Kristine D.', reason: REASON })),
    ).rejects.toMatchObject({ code: 'person_not_found' });
  });
});

const corrections = (personId: string, workspaceId = w1) =>
  rows<{ actor_type: string; actor_id: string | null; note: string | null; before: unknown; after: unknown }>(
    sql`select actor_type, actor_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, before, after from audit.entry
      where subject_type = 'candidate' and subject_id = ${personId} and action = 'candidate.email_corrected'`,
    workspaceId,
  );
const identifiersOf = (personId: string) =>
  rows<{ value: string }>(
    sql`select value from candidates.person_identifier where person_id = ${personId} and type = 'email' order by value`,
  ).then((r) => r.map((x) => x.value));

describe('Scenario: The recruiter can correct the address a candidate is emailed at, audited (AIV-P1-497)', () => {
  it('replaces the first address on the person and as their email identifier, and audits who and when, never an address', async () => {
    clock = new Date(NOW.getTime() + 2 * DAY);
    const job = await newJob('Data Engineer');
    const youssef = await arrive(job, 'Youssef Aziz', 'linkedin', { email: 'youssef.aziz@example.com', cv: 9301 });
    await as(MARIA, w1, (ctx) => candidates.correctEmail(ctx, youssef.personId, ' Youssef.Aziz@Example.org '));
    expect(await emailsOf(youssef.personId)).toEqual(['youssef.aziz@example.org']);
    expect(await identifiersOf(youssef.personId)).toEqual(['youssef.aziz@example.org']);
    const entries = await corrections(youssef.personId);
    expect(entries).toEqual([{ actor_type: 'user', actor_id: MARIA, note: null, before: null, after: null }]);
    // SAFETY: mutation check: wrote the new address in the audit entry's `after` -> the audit module refused it
    // (`personal_data`) and this test failed; no address is in the append-only log (AGENTS.md 1.2).
    expect(JSON.stringify(entries)).not.toMatch(/example/);
    // The person is still found by the new address, and an application with the old one is a different person.
    const found = await as(MARIA, w1, (ctx) =>
      candidates.findPerson(ctx, { type: 'email', value: 'youssef.aziz@example.org' }),
    );
    expect(found?.id).toBe(youssef.personId);
  });

  // SAFETY: mutation check: dropped the 'taken' check in `replaceEmail` -> this test failed (the database's primary
  // key made the insert a no-op while the person's emails changed, so two people shared an address, or `email_taken` was not thrown).
  it("refuses an address another candidate holds, an invalid one, and an interviewer's attempt, changing nothing", async () => {
    const job = await newJob('ML Engineer');
    const rana = await arrive(job, 'Rana Haddad', 'linkedin', { email: 'rana.haddad@example.com', cv: 9302 });
    await arrive(job, 'Karim Nasser', 'linkedin', { email: 'karim.nasser@example.com', cv: 9303 });
    await expect(
      as(MARIA, w1, (ctx) => candidates.correctEmail(ctx, rana.personId, 'karim.nasser@example.com')),
    ).rejects.toMatchObject({ code: 'email_taken' });
    await expect(
      as(MARIA, w1, (ctx) => candidates.correctEmail(ctx, rana.personId, 'not an address')),
    ).rejects.toMatchObject({ code: 'invalid_identifier' });
    await expect(
      as(LINA, w1, (ctx) => candidates.correctEmail(ctx, rana.personId, 'rana@example.org')),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await emailsOf(rana.personId)).toEqual(['rana.haddad@example.com']);
    expect(await corrections(rana.personId)).toEqual([]);
  });

  it('the audit write is last: when it fails, the address is not changed', async () => {
    const job = await newJob('BI Developer');
    const dina = await arrive(job, 'Dina Farah', 'linkedin', { email: 'dina.farah@example.com', cv: 9304 });
    const failing = createCandidates(workspaces, now, {
      audit: { record: async () => Promise.reject(new Error('audit down')) },
      applications: applicationRecords,
      evidence: createEvidenceRecords(now),
    });
    await expect(as(MARIA, w1, (ctx) => failing.correctEmail(ctx, dina.personId, 'dina@example.org'))).rejects.toThrow(
      'audit down',
    );
    expect(await emailsOf(dina.personId)).toEqual(['dina.farah@example.com']);
    expect(await identifiersOf(dina.personId)).toEqual(['dina.farah@example.com']);
  });

  it("another workspace's person is not found, by the workspace filter and by row-level security", async () => {
    const job = await newJob('Platform Engineer');
    const lara = await arrive(job, 'Lara Saleh', 'linkedin', { email: 'lara.saleh@example.com', cv: 9305 });
    await expect(
      as(ALEX, w2, (ctx) => candidates.correctEmail(ctx, lara.personId, 'lara@example.org')),
    ).rejects.toMatchObject({ code: 'person_not_found' });
    // With no repository filter at all, row-level security still hides the rows from W2's transaction.
    expect(
      await rows(
        sql`update candidates.person set emails = '{x@example.org}' where id = ${lara.personId} returning id`,
        w2,
      ),
    ).toEqual([]);
    expect(
      await rows(
        sql`delete from candidates.person_identifier where person_id = ${lara.personId} returning person_id`,
        w2,
      ),
    ).toEqual([]);
    expect(await emailsOf(lara.personId)).toEqual(['lara.saleh@example.com']);
  });
});

// AIV-P1-296: the addresses an evidence request, its resend and an interview invitation go to (`contactEmails`).
const emailsOf = (personId: string, userId = MARIA, workspaceId = w1) =>
  as(userId, workspaceId, (ctx) => candidates.contactEmails(ctx, personId));

describe('Scenario: An email on a record merged into a candidate reaches her while the merge stands', () => {
  const SARA_EMAIL = 'sara.alqahtani@example.com';
  let sara: string;
  let second: string;

  it('Sara applied first with a CV and no email; her address came on a second record a recruiter merged into hers', async () => {
    clock = NOW;
    const job = await newJob('Senior AI Engineer (contact)');
    sara = (await arrive(job, 'Sara Al Qahtani', 'linkedin', { cv: 2961 })).personId;
    second = (await arrive(job, 'Sara Al Qahtani', 'email', { email: SARA_EMAIL })).personId;
    await as(MARIA, w1, (ctx) => candidates.mergePeople(ctx, sara, second, 'Same Sara'));
    expect((await as(MARIA, w1, (ctx) => candidates.getPerson(ctx, sara)))?.emails).toEqual([]);
    expect(await emailsOf(sara)).toEqual([SARA_EMAIL]);
  });

  // SAFETY: mutation check: dropped the workspace filter from the store's getPerson and activeMergesInto -> this test
  // still passed (row-level security alone hid W1's rows from W2's transaction); with the filter dropped and
  // person_tenant_isolation and merge_tenant_isolation altered to USING (true) -> this test failed (W2 read Sara's address).
  // SAFETY: mutation check: both policies altered to USING (true), filter kept -> the contract read still gave [] (the
  // filter held) and the raw-SQL assertion below failed (W2 saw both records).
  it("never another workspace's: W2 reads none of Sara's, by the workspace filter and by row-level security", async () => {
    // ALEX is an admin of both workspaces.
    expect(await emailsOf(sara, ALEX, w2)).toEqual([]);
    // With no repository filter at all, row-level security still hides both records and the merge from W2.
    expect(await rows(sql`select emails from candidates.person where id in (${sara}, ${second})`, w2)).toEqual([]);
    expect(await rows(sql`select id from candidates.merge where survivor_id = ${sara}`, w2)).toEqual([]);
  });

  // SAFETY: mutation check: removed `authorize(ctx, 'candidate.view')` from contactEmails -> this test failed (the
  // interviewer read Sara's address).
  it('an interviewer is refused', async () => {
    await expect(emailsOf(sara, LINA)).rejects.toBeInstanceOf(ForbiddenError);
  });

  // SAFETY: mutation check: dropped `isNull(merge.undoneAt)` from the store's activeMergesInto -> this test failed (the
  // undone merge's address was still in Sara's list).
  it('after the merge is undone her list is empty, and the restored record holds the address as its own', async () => {
    const [report] = await as(ALEX, w1, (ctx) => candidates.detectDuplicates(ctx, [sara]));
    const mergeId = report?.merged[0]?.mergeId ?? '';
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await emailsOf(sara)).toEqual([]);
    expect(await emailsOf(second)).toEqual([SARA_EMAIL]);
  });

  it('Arjun: his own email first, then a chain (a record merged into one later merged into his)', async () => {
    clock = NOW;
    const job = await newJob('ML Engineer (contact)');
    const arjun = await arrive(job, 'Arjun Menon', 'linkedin', { email: 'arjun.menon@example.com', cv: 2962 });
    const mid = await arrive(job, 'Arjun Menon', 'referral', { email: 'arjun.m@example.com', cv: 2963 });
    const old = await arrive(job, 'Arjun Menon', 'email', { email: 'a.menon@example.com', cv: 2964 });
    await as(MARIA, w1, (ctx) => candidates.mergePeople(ctx, mid.personId, old.personId, 'Same person, two CVs'));
    clock = new Date(NOW.getTime() + 60_000);
    await as(MARIA, w1, (ctx) => candidates.mergePeople(ctx, arjun.personId, mid.personId, 'Same person, two CVs'));
    expect(await emailsOf(arjun.personId)).toEqual([
      'arjun.menon@example.com',
      'arjun.m@example.com',
      'a.menon@example.com',
    ]);
  });
});

const owners = () =>
  rows<{ candidate_id: string; login: string }>(
    sql`select candidate_id, login from evidence.github_proof order by login`,
  );

describe('A proof of a GitHub account follows the merged person (AIV-P2-111)', () => {
  it('moves to the survivor on a merge and back on its undo', async () => {
    clock = NOW;
    const newPerson = (displayName: string, email: string) =>
      as(
        ALEX,
        w1,
        async (ctx) =>
          (
            await candidates.findOrCreatePerson(ctx, {
              displayName,
              identifiers: [{ type: 'email', value: email }],
              synthetic: true,
            })
          ).personId,
      );
    const survivor = await newPerson('Maria Santos', 'maria.proof@example.com');
    const duplicate = await newPerson('Maria Santos', 'maria.proof.second@example.com');
    const { sourceId } = await repository(duplicate, 'proof-suite');
    await withWorkspace(app, w1, (tx) =>
      provenAccount(tx, w1, duplicate, sourceId, 'maria-credalent-example', crypto.randomUUID(), ALEX, NOW),
    );
    const { mergeId } = await as(ALEX, w1, (ctx) =>
      candidates.mergePeople(ctx, survivor, duplicate, 'Same person, two emails'),
    );
    expect(await owners()).toEqual([{ candidate_id: survivor, login: 'maria-credalent-example' }]);
    await as(ALEX, w1, (ctx) => candidates.unmergePeople(ctx, mergeId, 'Two different people'));
    expect(await owners()).toEqual([{ candidate_id: duplicate, login: 'maria-credalent-example' }]);
  });
});
