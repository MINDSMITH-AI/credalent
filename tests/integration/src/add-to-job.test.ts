import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract, MatchingContract } from '@credalent/assessment';
import { createAssessment, createMatching } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createDecisions } from '@credalent/decisions/composition';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, createEvidenceRecords } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  createApplicationReads,
  createCandidateJobResolver,
  createIntake,
} from '@credalent/intake/composition';
import { JobClosedError, type JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-156: "Add to job" for people the team uploaded, over the real modules on PostgreSQL as aivera_app. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000156a1'; // recruiter and admin
const HANA = '0190d4a2-0000-7000-8000-0000000156a2'; // hiring owner of the QA job
const NOOR = '0190d4a2-0000-7000-8000-0000000156a3'; // interviewer
const NOW = new Date('2026-12-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let candidates: CandidatesContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let matching: MatchingContract;
let assessment: AssessmentContract;
let demo: string;
let other: string;
let qa: string;
let backend: string;
const ids: Record<string, string> = {};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const asAyesha = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(AYESHA, demo, fn);

const person = (displayName: string, workspaceId = demo) =>
  as(AYESHA, workspaceId, async (ctx) => {
    const { personId } = await candidates.findOrCreatePerson(ctx, {
      displayName,
      identifiers: [{ type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}@example.com` }],
      synthetic: true,
    });
    return personId;
  });

type Approved = NonNullable<Awaited<ReturnType<ReturnType<typeof createApprovedRubricReads>['approvedRubric']>>>;
const KEY = 'import.rightToProcess.v1';
const batch = (n: number) => `0190d4a2-0000-7000-8000-00000156ba${String(n).padStart(2, '0')}`;
const id = (name: string) => ids[name] as string;

/** As apps/web/src/server/intake.ts wires it. */
const intakeWith = (audit: ReturnType<typeof createAudit>) =>
  createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW, undefined, undefined, {
    eligiblePeople: async (ctx, jobId) => (await matching.listEligible(ctx, jobId)).eligible,
  });

const preview = (names: string[], userId = AYESHA) =>
  as(userId, demo, (ctx) => intake.previewAddExisting(ctx, { jobId: qa, personIds: names.map(id) }));
const add = (names: string[], batchId: string, userId = AYESHA, jobId = qa, using = intake) =>
  as(userId, demo, (ctx) =>
    using.addExistingToJob(ctx, {
      jobId,
      personIds: names.map(id),
      rightToProcessConfirmed: true,
      wordingKey: KEY,
      batchId,
    }),
  );

/** Everything the command could write. */
const written = async () => {
  const [row] = await admin.execute(sql`select
    (select count(*) from intake.application)::int as applications,
    (select count(*) from intake.application_source)::int as sources,
    (select count(*) from intake.import_batches)::int as batches,
    (select count(*) from intake.outbox)::int as events,
    (select count(*) from audit.entry)::int as audits`);
  return row;
};
const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );
/** The people whose held application was released, so their kept reads and mapping start. */
const released = async () =>
  (
    await admin.execute(
      sql`select payload ->> 'candidateId' as "candidateId" from intake.outbox where type = 'ApplicationReleased.v1'`,
    )
  )
    .map((r) => r['candidateId'])
    .toSorted();

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
  });
  intake = intakeWith(audit);
  evidence = createEvidence(workspaces, audit, () => NOW, createCandidateJobResolver(jobs));
  assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    createCandidateJobResolver(jobs),
    createApplicationReads().candidatesForJobs,
  );
  const decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  matching = createMatching(workspaces, { jobs, evidence, candidates, intake, decisions });

  const make = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'QA',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  demo = await make('Demo hiring team');
  other = await make('Gulf Talent Partners');
  await withWorkspace(app, demo, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${demo}, ${HANA}, 'hiring_owner', 'active'), (${demo}, ${NOOR}, 'interviewer', 'active')`),
  );
  const job = async (title: string) =>
    (
      await asAyesha((ctx) =>
        jobs.createJob(ctx, {
          title,
          jobType: 'qa_test_automation',
          description: 'Synthetic demo job.',
          synthetic: true,
        }),
      )
    ).id;
  qa = await job('QA Automation Engineer');
  backend = await job('Staff Backend Engineer');
  const approved = await asAyesha(async (ctx) => {
    await workspaces.grantJobAccess(ctx, { userId: HANA, jobId: qa });
    await workspaces.grantJobAccess(ctx, { userId: NOOR, jobId: qa });
    const draft = await jobs.saveRubric(ctx, qa, {
      successStatement: 'Ships.',
      competencies: [
        {
          name: 'Test automation',
          evidenceExpected: 'Playwright tests',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    await jobs.approveRubric(ctx, draft.id, 'Synthetic: approved for the test.', { revision: draft.revision });
    // Cast: approved on the line above.
    return (await createApprovedRubricReads().approvedRubric(ctx.tx, demo, qa)) as Approved;
  });

  for (const name of [
    'Hala Saleh',
    'Noura Al Ketbi',
    'Youssef Aziz',
    'Priya Nair',
    'Sara Al Qahtani',
    'Fatima Al Hammadi',
  ])
    ids[name] = await person(name);
  ids['Daniel Novak'] = await person('Daniel Novak', other);
  await asAyesha((ctx) =>
    intake.receiveCareersApplication(ctx, {
      jobId: backend,
      applyKey: '0190d4a2-0000-7000-8000-0000000156b1',
      applicantConsented: true,
      applicant: { displayName: 'Imran Qureshi', email: 'imran.qureshi@example.com', synthetic: true },
    }),
  );
  const [imran] = await admin.execute(sql`select person_id as id from intake.application where job_id = ${backend}`);
  ids['Imran Qureshi'] = imran?.['id'] as string;
  // Hala has a stored result on the approved guide, as a match run (AIV-P2-021) will leave one.
  await asAyesha((ctx) =>
    assessment.assessCandidate(ctx, {
      candidateId: id('Hala Saleh'),
      jobId: qa,
      rubric: { versionId: approved.id, competencies: approved.competencies },
      evidence: [],
      cause: { cause: 'rubric', causeId: approved.id },
    }),
  );
}, 240_000);

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Add your own candidates to a job', () => {
  it('previews who would be added and writes nothing, so Cancel changes nothing', async () => {
    const before = await written();
    expect(await preview(['Hala Saleh', 'Noura Al Ketbi', 'Imran Qureshi'])).toEqual({
      addable: [
        { personId: id('Hala Saleh'), displayName: 'Hala Saleh' },
        { personId: id('Noura Al Ketbi'), displayName: 'Noura Al Ketbi' },
      ],
      refused: [{ personId: id('Imran Qureshi'), reason: 'applied_directly' }],
    });
    expect(await written()).toEqual(before);
  });

  it('adds nobody without the right-to-process confirmation', async () => {
    const before = await written();
    const error = await refusal(
      asAyesha((ctx) =>
        intake.addExistingToJob(ctx, {
          jobId: qa,
          personIds: [id('Hala Saleh')],
          rightToProcessConfirmed: false as true,
          wordingKey: KEY,
          batchId: batch(1),
        }),
      ),
    );
    expect(error).toMatchObject({ code: 'confirmation_required' });
    expect(await written()).toEqual(before);
  });

  it('adds them, keeps the stored score, releases them, audits last; a second confirm adds nobody', async () => {
    expect(await add(['Hala Saleh', 'Noura Al Ketbi'], batch(2))).toEqual({
      added: [id('Hala Saleh'), id('Noura Al Ketbi')],
      refused: [],
    });
    const applications = await admin.execute(sql`select a.person_id, a.stage, a.held, s.source, s.applicant_consented,
      cardinality(s.file_ids)::int as files, s.batch_id from intake.application a
      join intake.application_source s on s.application_id = a.id where a.job_id = ${qa} order by a.person_id`);
    expect([...applications]).toEqual(
      [id('Hala Saleh'), id('Noura Al Ketbi')].toSorted().map((personId) => ({
        person_id: personId,
        stage: 'assessing',
        held: false,
        source: 'recruiter',
        applicant_consented: false,
        files: 0,
        batch_id: batch(2),
      })),
    );
    expect(await released()).toEqual([id('Hala Saleh'), id('Noura Al Ketbi')].toSorted());
    const ranking = await asAyesha((ctx) => assessment.listRanking(ctx, qa));
    expect(ranking.status === 'ranked' && ranking.rows.map((r) => r.candidateId)).toEqual([id('Hala Saleh')]);
    const entries = await admin.execute(sql`select action, actor_id, after from audit.entry order by seq desc limit 3`);
    expect(entries.map((e) => e['action'])).toEqual([
      'intake.batch_confirmed',
      'application.released',
      'application.released',
    ]);
    expect(entries[0]).toMatchObject({
      actor_id: AYESHA,
      after: { jobId: qa, wordingVersion: 'v1', people: 2, cvs: 2 },
    });
    // Not the job's newest CV save (the Add CVs page).
    expect(await asAyesha((ctx) => intake.latestBatch(ctx, qa))).toBeNull();

    const after = await written();
    expect(await refusal(add(['Hala Saleh', 'Noura Al Ketbi'], batch(2)))).toMatchObject({
      code: 'batch_already_added',
    });
    expect((await add(['Hala Saleh'], batch(3))).added).toEqual([]);
    expect(await written()).toEqual(after);
  });

  it('refuses someone who applied themselves, creating nothing for them', async () => {
    const before = await written();
    expect(await add(['Imran Qureshi'], batch(4))).toEqual({
      added: [],
      refused: [{ personId: id('Imran Qureshi'), reason: 'applied_directly' }],
    });
    expect(await written()).toEqual(before);
  });

  it('leaves out someone archived since the preview and adds the rest', async () => {
    expect((await preview(['Youssef Aziz', 'Sara Al Qahtani'])).addable).toHaveLength(2);
    await admin.execute(sql`update candidates.person set archived_at = ${NOW.toISOString()}, archived_by = ${AYESHA},
      archive_reason = 'Synthetic: put aside.' where id = ${id('Sara Al Qahtani')}`);
    expect(await add(['Youssef Aziz', 'Sara Al Qahtani'], batch(5))).toEqual({
      added: [id('Youssef Aziz')],
      refused: [{ personId: id('Sara Al Qahtani'), reason: 'not_eligible' }],
    });
  });

  it('adds no source, event or batch count for someone already on the job by the time of the insert', async () => {
    const stale = createIntake(
      workspaces,
      candidates,
      jobs,
      displayNamesInWorkspace,
      createAudit(app, () => NOW),
      () => NOW,
      undefined,
      undefined,
      {
        eligiblePeople: async () =>
          ['Hala Saleh', 'Priya Nair'].map((name) => ({
            candidateId: id(name),
            displayName: name,
            arrived: 'uploaded_by_team' as const,
          })),
      },
    );
    const before = await written();
    expect(await add(['Hala Saleh'], batch(11), AYESHA, qa, stale)).toEqual({
      added: [],
      refused: [{ personId: id('Hala Saleh'), reason: 'not_eligible' }],
    });
    expect(await written()).toEqual(before);
    expect((await add(['Hala Saleh', 'Priya Nair'], batch(12), AYESHA, qa, stale)).added).toEqual([id('Priya Nair')]);
    expect(await written()).toMatchObject({
      sources: Number(before?.['sources']) + 1,
      events: Number(before?.['events']) + 2,
    });
    const [saved] = await admin.execute(sql`select cvs from intake.import_batches where id = ${batch(12)}`);
    expect(saved).toEqual({ cvs: 1 });
  });

  it('changes nothing when saving fails', async () => {
    const real = createAudit(app, () => NOW);
    const failing = intakeWith({
      ...real,
      record: async () => {
        throw new Error('synthetic failure');
      },
    });
    const before = await written();
    expect(await refusal(add(['Fatima Al Hammadi'], batch(6), AYESHA, qa, failing))).toMatchObject({
      message: 'synthetic failure',
    });
    expect(await written()).toEqual(before);
  });

  it.each([
    ['Hana Owner, hiring owner', HANA],
    ['Noor Panel, interviewer', NOOR],
  ])('refuses %s of that job and creates nothing', async (_who, userId) => {
    const before = await written();
    expect(await refusal(add(['Noura Al Ketbi'], batch(7), userId))).toBeInstanceOf(ForbiddenError);
    expect(await refusal(preview(['Noura Al Ketbi'], userId))).toBeInstanceOf(ForbiddenError);
    expect(await written()).toEqual(before);
  });

  it("reaches neither another workspace's job nor its people", async () => {
    const before = await written();
    const elsewhere = (ctx: WorkspaceContext) =>
      intake.previewAddExisting(ctx, { jobId: qa, personIds: [id('Imran Qureshi')] });
    expect(await refusal(as(AYESHA, other, elsewhere))).toMatchObject({ code: 'job_not_found' });
    // The repository's workspace filter satisfied, row-level security alone: the demo's job is not there.
    expect(await refusal(as(AYESHA, other, (ctx) => elsewhere({ ...ctx, workspaceId: demo })))).toMatchObject({
      code: 'job_not_found',
    });
    expect((await add(['Daniel Novak'], batch(9))).refused).toEqual([
      { personId: id('Daniel Novak'), reason: 'not_eligible' },
    ]);
    expect(await written()).toEqual(before);
  });

  it('refuses a closed job', async () => {
    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${qa}`);
    const before = await written();
    expect(await refusal(add(['Noura Al Ketbi'], batch(10)))).toBeInstanceOf(JobClosedError);
    expect(await written()).toEqual(before);
  });
});
