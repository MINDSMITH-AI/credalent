import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { MatchingContract, MatchRunContract } from '@credalent/assessment';
import { MatchError } from '@credalent/assessment';
import { createAssessment, createMatching, createMatchRuns } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { CandidateError, type CandidatesContract } from '@credalent/candidates';
import {
  createCandidates,
  displayNamesInWorkspace,
  readPersonAsSystem,
  survivorsAsSystem,
} from '@credalent/candidates/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import type { DecisionsContract } from '@credalent/decisions';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence, createEvidenceRecords, createMatchEvidence } from '@credalent/evidence/composition';
import { IntakeError, type IntakeContract, type RowChoice } from '@credalent/intake';
import {
  applicationRecords,
  createApplicationReads,
  createCandidateJobResolver,
  createIntake,
  createPeopleInReach,
  readFilesOnJobsAsSystem,
} from '@credalent/intake/composition';
import { assertJobOpen, type JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import {
  ForbiddenError,
  type AssignableRole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { receiveConfirmed } from './confirmedBatch.ts';

// AIV-P2-219 (ADR-029 point 11) against real PostgreSQL, as the non-owner aivera_app role: the rest of intake (sheet
// imports, channels, invitations, upload links, "Add to job"), the pool behind "Add from your candidates" and the
// recorded hires, for a recruiter in a group. The fixture is group-candidates.test.ts's. Synthetic cast only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [OMAR, LAYLA, RANA] = [user(1), user(2), user(3)];
const NOW = new Date('2026-12-27T10:00:00Z');
const KEY = 'import.rightToProcess.v1';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let candidates: CandidatesContract;
let decisions: DecisionsContract;
let matching: MatchingContract;
let runs: MatchRunContract;

/** Gulf Talent Partners, an agency: Layla in "Falcon Pay desk", Rana in no group. */
let gulf: string;
/** Falcon Pay's jobs: `f1` has applicants, `f2` an approved scoring guide and nobody yet. Dune Logistics': `d1`. */
let f1: string;
let f2: string;
let d1: string;
/** Tarek is on f1 and d1, Sami on f1 only, Mariam on d1 only; Imran applied himself to f1, Noura herself to d1. */
let tarek: string;
let sami: string;
let mariam: string;
let imran: string;
let noura: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, gulf, fn);
const addMember = (userId: string, role: AssignableRole) =>
  withWorkspace(app, gulf, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${gulf}, ${userId}, ${role}, 'active')`,
    ),
  );
const email = (name: string) => `${name.toLowerCase().replaceAll(' ', '.')}@example.com`;
const apply = (jobId: string, name: string) =>
  as(OMAR, (ctx) =>
    receiveConfirmed(intake, ctx, {
      jobId,
      person: { displayName: name, identifiers: [{ type: 'email' as const, value: email(name) }], synthetic: true },
      source: 'email' as const,
    }),
  ).then((a) => a.personId);
const applyThemselves = (jobId: string, name: string, n: number) =>
  as(OMAR, (ctx) =>
    intake.receiveCareersApplication(ctx, {
      jobId,
      applyKey: user(900 + n),
      applicantConsented: true,
      applicant: { displayName: name, email: email(name), synthetic: true },
    }),
  ).then((a) => a.personId);
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error: unknown) =>
      error instanceof CandidateError
        ? error.code
        : error instanceof IntakeError
          ? `intake:${error.code}`
          : error instanceof MatchError
            ? `match:${error.code}`
            : error instanceof ForbiddenError
              ? '403'
              : `threw ${String(error)}`,
  );
/** Omar's choice for Layla on one job: "Not on it", "Can look", or back to what her group gives. */
const choose = (jobId: string, choice: 'hidden' | 'look' | null) =>
  as(OMAR, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId, choice }));
const count = async (query: ReturnType<typeof sql>) => Number((await admin.execute(query))[0]?.['n']);

const turnOnApi = (jobId: string) => (ctx: WorkspaceContext) =>
  intake.setChannel(ctx, {
    jobId,
    channel: 'api',
    enabled: true,
    rightToProcessConfirmed: true,
    wordingKey: 'channels.rightToProcess.v1',
  });
const previewInvite = (personId: string, jobId: string) => (ctx: WorkspaceContext) =>
  intake.previewInvitation(ctx, { personId, jobId });
const addExisting = (jobId: string, personIds: string[], n: number) => (ctx: WorkspaceContext) =>
  intake.addExistingToJob(ctx, {
    jobId,
    personIds,
    rightToProcessConfirmed: true,
    wordingKey: KEY,
    batchId: user(800 + n),
  });
const applicationOf = async (personId: string, jobId: string) =>
  String(
    (
      await admin.execute(sql`select id from intake.application where person_id = ${personId} and job_id = ${jobId}`)
    )[0]?.['id'],
  );
const removeFromJob = (applicationId: string) => (ctx: WorkspaceContext) =>
  intake.removeFromJob(ctx, { applicationIds: [applicationId], reason: 'wrong_cv' });

const applyWithFile = (jobId: string, name: string, fileId: string) =>
  as(OMAR, (ctx) =>
    receiveConfirmed(intake, ctx, {
      jobId,
      person: { displayName: name, identifiers: [{ type: 'email', value: email(name) }], synthetic: true },
      source: 'email',
      fileIds: [fileId],
    }),
  );
const filesOn = (jobIds: string[]) => withWorkspace(app, gulf, (tx) => readFilesOnJobsAsSystem(tx, gulf, jobIds));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(
    app,
    audit,
    () => NOW,
    async (ctx, jobId) => assertJobOpen(await jobs.getJob(ctx, jobId)),
    async (ctx) => (await jobs.listJobs(ctx)).map((job) => ({ jobId: job.id, clientId: job.clientId })),
  );
  jobs = createJobs(workspaces, audit, () => NOW);
  candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
    candidateJob: createCandidateJobResolver(jobs),
    peopleInReach: createPeopleInReach(workspaces),
  });
  const evidence = createEvidence(workspaces, audit, () => NOW, createCandidateJobResolver(jobs));
  const assessment = createAssessment(
    workspaces,
    audit,
    jobs,
    () => NOW,
    createCandidateJobResolver(jobs),
    createApplicationReads().candidatesForJobs,
  );
  decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  // As apps/web/src/server/intake.ts wires it.
  intake = createIntake(
    workspaces,
    candidates,
    jobs,
    displayNamesInWorkspace,
    audit,
    () => NOW,
    undefined,
    {
      packedCandidates: async (ctx, jobId) =>
        new Set((await decisions.listPacks(ctx, jobId)).flatMap((pack) => pack.candidateIds)),
      closeOpenRequest: async (ctx, candidateId, jobId) => {
        const request = await evidence.getOpenRequest(ctx, candidateId, jobId);
        if (request) await evidence.closeRequest(ctx, request.id);
        return request !== null;
      },
    },
    { eligiblePeople: async (ctx, jobId) => (await matching.listEligible(ctx, jobId)).eligible },
    async ({ tx, workspaceId }, personId) => {
      const person = await readPersonAsSystem(tx, workspaceId, personId);
      return person && { displayName: person.displayName, email: person.emails[0] ?? null };
    },
  );
  matching = createMatching(workspaces, { jobs, evidence, candidates, intake, decisions });
  runs = createMatchRuns(
    workspaces,
    audit,
    {
      matching,
      jobs,
      evidence: createMatchEvidence(() => NOW),
      approvedRubric: createApprovedRubricReads().approvedRubric,
      jobOpen: async (...args) => (await readJobAsSystem(...args))?.stage !== 'closed',
      candidatesForJobs: createApplicationReads().candidatesForJobs,
    },
    () => NOW,
  );

  gulf = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: OMAR,
    })
  ).id;
  await addMember(LAYLA, 'recruiter');
  await addMember(RANA, 'recruiter');
  await as(OMAR, (ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
  const falcon = (await as(OMAR, (ctx) => workspaces.addClient(ctx, 'Falcon Pay'))).id;
  const dune = (await as(OMAR, (ctx) => workspaces.addClient(ctx, 'Dune Logistics'))).id;
  const job = (title: string, clientId: string) =>
    as(OMAR, (ctx) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        description: `${title}, a synthetic job.`,
        synthetic: true,
        clientId,
      }),
    ).then((j) => j.id);
  f1 = await job('Falcon engineer', falcon);
  f2 = await job('Falcon analyst', falcon);
  d1 = await job('Dune dispatcher', dune);
  await as(OMAR, async (ctx) => {
    const draft = await jobs.saveRubric(ctx, f2, {
      successStatement: 'Ships.',
      competencies: [
        {
          name: 'Data analysis',
          evidenceExpected: 'Reports',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    await jobs.approveRubric(ctx, draft.id, 'Synthetic: approved for the test.', { revision: draft.revision });
  });
  await as(OMAR, (ctx) =>
    workspaces.createGroup(ctx, { name: 'Falcon Pay desk', leaderUserId: LAYLA, clientIds: [falcon] }),
  );
  tarek = await apply(f1, 'Tarek Mansour');
  expect(await apply(d1, 'Tarek Mansour')).toBe(tarek);
  sami = await apply(f1, 'Sami Haddad');
  mariam = await apply(d1, 'Mariam Saleh');
  imran = await applyThemselves(f1, 'Imran Qureshi', 1);
  noura = await applyThemselves(d1, 'Noura Al Ketbi', 2);
  // Tarek's Dune Logistics application ended "not advanced" and, for the test, a hire is recorded there too; Sami was
  // hired on Falcon Pay's job. A hire's pack is another journey's write: only the rows matter here.
  await admin.$client.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update intake.application set stage = 'not_advanced' where person_id = ${tarek} and job_id = ${d1}`;
    for (const { hired, jobId } of [
      { hired: tarek, jobId: d1 },
      { hired: sami, jobId: f1 },
    ])
      await tx`insert into decisions.hire (workspace_id, pack_id, candidate_id, job_id, recorded_by, recorded_at, note)
        values (${gulf}, gen_random_uuid(), ${hired}, ${jobId}, ${OMAR}, ${NOW.toISOString()}, 'Synthetic.')`;
  });
}, 240_000);

// A failed scenario leaves Layla's per-job choices as her group gives them, so the next one starts clean.
afterEach(async () => {
  await choose(f1, null);
  await choose(d1, null);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: A recruiter in a group adds people only to the jobs she works on (AIV-P2-219)', () => {
  it('Scenario: sheet import. Started on her job only, and one on a job since lost is not found', async () => {
    const file = user(700);
    expect(await refusal(as(LAYLA, (ctx) => intake.startSheetImport(ctx, { jobId: d1, fileId: file })))).toBe(
      'intake:job_not_found',
    );
    const { sheetImportId } = await as(LAYLA, (ctx) => intake.startSheetImport(ctx, { jobId: f1, fileId: file }));
    // The worker's steps are another suite's (sheet-import.test.ts): the check is ready, with Sami already on the job.
    const rows = [
      { row: 2, problem: null, name: 'Sami Haddad', email: email('Sami Haddad'), phone: null, cv: 'none' },
      { row: 3, problem: null, name: 'Hala Saleh', email: email('Hala Saleh'), phone: null, cv: 'none' },
    ];
    await admin.execute(
      sql`update intake.sheet_imports set status = 'ready', headers = '{Name,Email}', rows = ${JSON.stringify(rows)}::jsonb where id = ${sheetImportId}`,
    );
    const view = await as(LAYLA, (ctx) => intake.getSheetImport(ctx, sheetImportId));
    expect(view.rows.map((r) => r.problem)).toEqual(['on_job', null]);

    // SAFETY: mutation check: removed the job check in sheetImports.ts `own` -> this test failed (the lost job's
    // import answered 'intake:job_not_found' from the later email check, which says the import is hers and there)
    await choose(f1, 'hidden');
    const read = (ctx: WorkspaceContext) => intake.getSheetImport(ctx, sheetImportId);
    const add = (ctx: WorkspaceContext) =>
      intake.addSheetImport(ctx, { sheetImportId, rightToProcessConfirmed: true, wordingKey: KEY });
    expect(await refusal(as(LAYLA, read))).toBe('intake:sheet_not_found');
    expect(await refusal(as(LAYLA, add))).toBe('intake:sheet_not_found');
    // "Can look" reads the job and adds nobody to it.
    await choose(f1, 'look');
    expect(await refusal(as(LAYLA, add))).toBe('403');
    await choose(f1, null);
    expect(await count(sql`select count(*) as n from intake.application where job_id = ${f1}`)).toBe(3);
    expect(await refusal(as(LAYLA, add))).toBe('done');
    expect(await count(sql`select count(*) as n from intake.application where job_id = ${f1}`)).toBe(4);

    // A recruiter in no group starts one on any job, as before.
    expect(await refusal(as(RANA, (ctx) => intake.startSheetImport(ctx, { jobId: d1, fileId: user(701) })))).toBe(
      'done',
    );
  });

  // SAFETY: mutation check: `addingTo` authorising with no job for everyone (applications.ts) -> this test failed
  // (Layla turned a channel on for a job she only looks at; expected '403', got 'done')
  it('Scenario: channels. Turned on for a job she works on, never one she only looks at or does not see', async () => {
    expect(await refusal(as(LAYLA, turnOnApi(d1)))).toBe('intake:job_not_found');
    await choose(d1, 'look');
    expect(await refusal(as(LAYLA, turnOnApi(d1)))).toBe('403');
    expect(await as(LAYLA, (ctx) => intake.jobChannels(ctx, d1))).toEqual({ on: [], capReached: false });
    await choose(d1, null);
    expect(await refusal(as(LAYLA, turnOnApi(f1)))).toBe('done');
    expect(await as(LAYLA, (ctx) => intake.jobChannels(ctx, f1))).toEqual({ on: ['api'], capReached: false });
    expect(await refusal(as(RANA, turnOnApi(d1)))).toBe('done');
  });

  it('Scenario: invitation. Only someone she reaches, to a job she works on', async () => {
    expect((await as(LAYLA, previewInvite(imran, f2))).jobTitle).toBe('Falcon analyst');
    // SAFETY: mutation check: removed the `reachedPerson` check in invitations.ts, with the application_job_scope and
    // person_job_scope policies opened -> this test failed (Noura Al Ketbi was previewed); with the policies as they
    // are it still passed: row-level security refuses her too
    expect(await refusal(as(LAYLA, previewInvite(noura, f2)))).toBe('intake:not_invitable');
    expect(await refusal(as(LAYLA, (ctx) => intake.createInvitation(ctx, { personId: noura, jobId: f2 })))).toBe(
      'intake:not_invitable',
    );
    expect(await refusal(as(LAYLA, previewInvite(imran, d1)))).toBe('intake:job_not_found');
    expect(await count(sql`select count(*) as n from intake.job_invitations`)).toBe(0);
    expect((await as(RANA, previewInvite(noura, f2))).jobTitle).toBe('Falcon analyst');
  });

  it("Scenario: upload link. Issued for her job, and gone once the job is no longer hers; the link's job is checked again on use", async () => {
    expect(await refusal(as(LAYLA, (ctx) => intake.issueUploadLink(ctx, d1)))).toBe('intake:job_not_found');
    const { token } = await as(LAYLA, (ctx) => intake.issueUploadLink(ctx, f1));
    expect(await as(LAYLA, (ctx) => intake.openUploadLink(ctx, token))).toBe(f1);
    // SAFETY: mutation check: removed the job re-check in openUploadLink and useUploadLink -> this test failed (the
    // link opened on the hidden job, and was used)
    await choose(f1, 'hidden');
    expect(await as(LAYLA, (ctx) => intake.openUploadLink(ctx, token))).toBeNull();
    expect(await refusal(as(LAYLA, (ctx) => intake.useUploadLink(ctx, token)))).toBe('intake:job_not_found');
    await choose(f1, null);
    // The refused use rolled back, so the link is still hers to use once.
    expect(await as(LAYLA, (ctx) => intake.useUploadLink(ctx, token))).toBe(f1);
    expect(await as(LAYLA, (ctx) => intake.useUploadLink(ctx, token))).toBeNull();
  });

  it("the files on her jobs' applications are read by job, for the files module's reach", async () => {
    const [onFalcon, onDune] = [user(710), user(711)];
    await applyWithFile(f1, 'Sami Haddad', onFalcon);
    await applyWithFile(d1, 'Mariam Saleh', onDune);
    // SAFETY: mutation check: dropped the job filter from filesOnJobs -> this test failed (the Dune Logistics file was listed)
    expect(await filesOn([f1])).toEqual([onFalcon]);
    expect((await filesOn([f1, d1])).toSorted()).toEqual([onFalcon, onDune].toSorted());
    expect(await filesOn([])).toEqual([]);
  });

  it('Scenario: files on an application are read for a job she works on', async () => {
    expect(await as(LAYLA, async (ctx) => [...(await intake.attachedFiles(ctx, [user(702)], f1))])).toEqual([]);
    expect(await refusal(as(LAYLA, (ctx) => intake.attachedFiles(ctx, [user(702)], d1)))).toBe('intake:job_not_found');
    expect(await refusal(as(LAYLA, (ctx) => intake.attachedFiles(ctx, [user(702)])))).toBe('403');
    expect(await refusal(as(RANA, (ctx) => intake.attachedFiles(ctx, [user(702)])))).toBe('done');
  });
});

describe('Feature: "Add from your candidates" offers a recruiter in a group the people she reaches (AIV-P2-219)', () => {
  it("Scenario: the eligible pool. Nobody who is only on another group's job, and nothing of that job", async () => {
    const layla = await as(LAYLA, (ctx) => matching.listEligible(ctx, f2));
    const everyone = [...layla.eligible, ...Object.values(layla.leftOut).flat()].map((p) => p.candidateId);
    expect(everyone).not.toContain(mariam);
    expect(everyone).not.toContain(noura);
    // Tarek's Dune Logistics application ended "not advanced": she is told nothing of it, and no job is named.
    const hers = layla.eligible.find((p) => p.candidateId === tarek);
    expect(hers).toMatchObject({ notAdvanced: false, inInterviewElsewhere: false, latestOutcome: null });
    expect(await refusal(as(LAYLA, (ctx) => matching.listEligible(ctx, d1)))).toBe('403');

    // A recruiter in no group sees the whole workspace, as before: Tarek was hired on the Dune Logistics job.
    const rana = await as(RANA, (ctx) => matching.listEligible(ctx, f2));
    expect(rana.leftOut.hired.map((p) => p.candidateId)).toContain(tarek);
    expect([...rana.eligible, ...Object.values(rana.leftOut).flat()].map((p) => p.candidateId)).toContain(mariam);
  });

  // SAFETY: mutation check: kept every hire in listHiredCandidateIds (decisions packs.ts) -> this test failed (Layla
  // was told of Tarek Mansour's hire on the Dune Logistics job)
  it("Scenario: hired. A hire on another group's job is not listed", async () => {
    expect(await as(LAYLA, (ctx) => decisions.listHiredCandidateIds(ctx))).toEqual([sami]);
    expect((await as(RANA, (ctx) => decisions.listHiredCandidateIds(ctx))).toSorted()).toEqual(
      [sami, tarek].toSorted(),
    );
    expect((await as(OMAR, (ctx) => decisions.listHiredCandidateIds(ctx))).toSorted()).toEqual(
      [sami, tarek].toSorted(),
    );
  });

  it('Scenario: hired, by job (AIV-P1-799). Only the jobs a member sees, and never another workspace’s', async () => {
    const hires = (userId: string) => as(userId, (ctx) => decisions.listHiresForJobs(ctx, [f1, d1]));
    expect(await hires(OMAR)).toEqual(
      new Map([
        [f1, sami],
        [d1, tarek],
      ]),
    );
    expect(await hires(LAYLA)).toEqual(new Map([[f1, sami]]));
    const [owner, interviewer, stranger] = [user(951), user(952), user(953)];
    await addMember(owner, 'hiring_owner');
    await addMember(interviewer, 'interviewer');
    for (const ungranted of [owner, interviewer]) expect(await hires(ungranted)).toEqual(new Map());
    await as(OMAR, (ctx) => workspaces.grantJobAccess(ctx, { userId: owner, jobId: d1 }));
    expect(await hires(owner)).toEqual(new Map([[d1, tarek]]));
    const other = await workspaces.createWorkspace({
      name: 'Falcon Hiring',
      company: 'Falcon Hiring',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: stranger,
    });
    const theirs = { userId: stranger, secondFactor: true };
    expect(
      await workspaces.withWorkspace(theirs, other.id, (ctx) => decisions.listHiresForJobs(ctx, [f1, d1])),
    ).toEqual(new Map());
    // Nor does following a merge cross into another workspace.
    expect(await withWorkspace(app, other.id, (tx) => survivorsAsSystem(tx, other.id, [tarek, sami]))).toEqual(
      new Map(),
    );
  });

  it("Scenario Outline: Refused by id. Add to a job: someone only on another group's job is not offered and cannot be added", async () => {
    const preview = await as(LAYLA, (ctx) =>
      intake.previewAddExisting(ctx, { jobId: f2, personIds: [tarek, mariam, noura] }),
    );
    expect(preview.addable.map((p) => p.personId)).toEqual([tarek]);
    expect(preview.refused).toEqual([
      { personId: mariam, reason: 'not_eligible' },
      { personId: noura, reason: 'not_eligible' },
    ]);
    // SAFETY: mutation check: listConsiderable listing the whole workspace (candidates people.ts), with the
    // application_job_scope and person_job_scope policies opened -> this test failed (Mariam Saleh and Noura Al Ketbi
    // were offered for the Falcon Pay job)
    expect(await as(LAYLA, addExisting(f2, [mariam], 1))).toEqual({
      added: [],
      refused: [{ personId: mariam, reason: 'not_eligible' }],
    });
    expect(await count(sql`select count(*) as n from intake.application where person_id = ${mariam}`)).toBe(1);
    expect(await refusal(as(LAYLA, addExisting(d1, [sami], 2)))).toBe('intake:job_not_found');
    await choose(d1, 'look');
    expect(await refusal(as(LAYLA, addExisting(d1, [sami], 3)))).toBe('403');
    await choose(d1, null);
    expect(await count(sql`select count(*) as n from intake.application where person_id = ${sami}`)).toBe(1);
    expect((await as(LAYLA, addExisting(f2, [tarek], 4))).added).toEqual([tarek]);
  });

  // SAFETY: mutation check: removed the job authorize in matchRun.ts `matching` -> this test failed (a run on a job
  // she only looks at answered 'match:no_approved_guide', not '403')
  it('Scenario: match run. Read and started on a job she works on only', async () => {
    const match = await as(LAYLA, (ctx) => runs.getMatch(ctx, f2));
    const listed = [...match.people, ...Object.values(match.leftOut).flat()].map((p) => p.candidateId);
    expect(listed).not.toContain(mariam);
    expect(listed).not.toContain(noura);
    expect(await refusal(as(LAYLA, (ctx) => runs.startMatchRun(ctx, d1)))).toBe('403');
    await choose(d1, 'look');
    expect(await refusal(as(LAYLA, (ctx) => runs.startMatchRun(ctx, d1)))).toBe('403');
    expect(await refusal(as(LAYLA, (ctx) => runs.getMatch(ctx, d1)))).toBe('403');
    await choose(d1, null);
    expect(await refusal(as(RANA, (ctx) => runs.startMatchRun(ctx, d1)))).toBe('match:no_approved_guide');
    expect(await count(sql`select count(*) as n from assessment.match_run`)).toBe(0);
  });

  it('Scenario: Remove from job. Her own job only', async () => {
    expect(await refusal(as(LAYLA, removeFromJob(await applicationOf(mariam, d1))))).toBe(
      'intake:application_not_found',
    );
    expect(await refusal(as(LAYLA, removeFromJob(await applicationOf(tarek, d1))))).toBe(
      'intake:application_not_found',
    );
    const removed = await as(LAYLA, removeFromJob(await applicationOf(tarek, f1)));
    expect(removed.removed).toHaveLength(1);
  });
});

// The reads and writes of a person that tests/architecture/src/person-reads.test.ts lists against this file.
describe('Feature: a person is reached only through a job she sees, whatever the call (AIV-P2-219)', () => {
  it("Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job", async () => {
    const mariamAgain = {
      displayName: 'Mariam Saleh',
      identifiers: [{ type: 'email' as const, value: email('Mariam Saleh') }],
      synthetic: true,
    };
    // With no job, or another group's, nobody is found or created for her.
    expect(await refusal(as(LAYLA, (ctx) => candidates.findOrCreatePerson(ctx, mariamAgain)))).toBe('403');
    expect(
      await refusal(as(LAYLA, (ctx) => candidates.findOrCreatePerson(ctx, mariamAgain, { jobId: d1, clientId: null }))),
    ).toBe('403');
    await as(LAYLA, async (ctx) => {
      expect([...(await candidates.contactEmailsOf(ctx, [mariam, sami])).keys()]).toEqual([sami]);
      const pool = (await candidates.listConsiderable(ctx)).map((p) => p.id);
      expect(pool).toContain(sami);
      expect(pool).not.toContain(mariam);
      expect(pool).not.toContain(noura);
    });
    // Notes are a job's: Omar's note on the Dune Logistics job is not read, added to or deleted by her.
    const { noteId } = await as(OMAR, (ctx) =>
      candidates.addNote(ctx, { candidateId: tarek, jobId: d1, body: 'Synthetic note.' }),
    );
    expect(await refusal(as(LAYLA, (ctx) => candidates.listNotes(ctx, tarek, d1)))).toBe('403');
    expect(
      await refusal(as(LAYLA, (ctx) => candidates.addNote(ctx, { candidateId: tarek, jobId: d1, body: 'Synthetic.' }))),
    ).toBe('403');
    expect(await refusal(as(LAYLA, (ctx) => candidates.deleteNote(ctx, noteId)))).toBe('403');
    expect(await count(sql`select count(*) as n from candidates.note where deleted_at is null`)).toBe(1);
    // An application on a job she does not see is not hers to release or assess: nothing is found, nothing changes.
    const there = [{ candidateId: mariam, jobId: d1 }];
    expect(await as(LAYLA, (ctx) => intake.release(ctx, there))).toEqual({ released: 0 });
    expect(await as(LAYLA, (ctx) => intake.assessFully(ctx, there))).toEqual({ released: 0 });
    expect(await count(sql`select count(*) as n from intake.application where person_id = ${mariam} and held`)).toBe(1);
  });
});

// AIV-P1-782: the person a recruiter confirmed a new CV is.
const cv = (hash: number, personId: string) => (ctx: WorkspaceContext) =>
  receiveConfirmed(intake, ctx, {
    jobId: f1,
    person: {
      displayName: 'Unnamed applicant',
      identifiers: [{ type: 'cv_hash', value: hash.toString(16).padStart(64, '0') }],
      personId,
      synthetic: true,
    },
    source: 'email',
  });
const merges = () => count(sql`select count(*) as n from candidates.merge`);

// Last: the scenarios above count the job's applications.
describe('Feature: A CV known by the address in it (AIV-P1-782)', () => {
  it('Scenario: a CV known by its address. Only someone she reaches; anyone else reads as nobody', async () => {
    const asked = [email('Sami Haddad'), email('Mariam Saleh')];
    const known = (ctx: WorkspaceContext) => intake.checkCvEmails(ctx, { jobId: f1, emails: asked });
    expect([...(await as(OMAR, known)).values()].flat().map((c) => c.personId)).toEqual(
      expect.arrayContaining([sami, mariam]),
    );
    expect([...(await as(LAYLA, known)).entries()]).toEqual([
      [email('Sami Haddad'), [expect.objectContaining({ personId: sami, onJob: true })]],
    ]);
    const direct = await as(LAYLA, async (ctx) =>
      candidates.findPeopleByEmail(ctx, asked, {
        jobId: f1,
        clientId: (await jobs.getJob(ctx, f1))?.clientId ?? null,
      }),
    );
    expect([...direct.values()].flat().map((p) => p.id)).toEqual([sami]);
    // Named all the same, someone she does not reach is not touched: the CV is a new person's.
    const { personId, created } = await as(LAYLA, cv(7001, mariam));
    expect([personId === mariam, created]).toEqual([false, true]);
    expect(await count(sql`select count(*) as n from candidates.person_identifier where person_id = ${mariam}`)).toBe(
      1,
    );
  });

  it('joins no two records: the file is Tarek already, whoever the request names', async () => {
    const before = await merges();
    expect((await as(OMAR, cv(7002, tarek))).personId).toBe(tarek);
    expect((await as(OMAR, cv(7002, sami))).personId).toBe(tarek);
    expect(await merges()).toBe(before);
  });
});

/** Layla's import on f1, ready, with one row: `mail`'s email and a phone. */
const sheet = async (n: number, name: string, mail: string, phone: string) => {
  const { sheetImportId } = await as(LAYLA, (ctx) =>
    intake.startSheetImport(ctx, { jobId: f1, fileId: user(700 + n) }),
  );
  const rows = [{ row: 2, problem: null, name, email: mail, phone, cv: 'none' }];
  await admin.execute(
    sql`update intake.sheet_imports set status = 'ready', headers = '{Name,Email,Phone}', rows = ${JSON.stringify(rows)}::jsonb where id = ${sheetImportId}`,
  );
  return sheetImportId;
};
const known = async (jobId: string, name: string, identifier: { type: 'email' | 'phone'; value: string }) =>
  (
    await as(OMAR, (ctx) =>
      receiveConfirmed(intake, ctx, {
        jobId,
        person: { displayName: name, identifiers: [identifier], synthetic: true },
        source: 'email',
      }),
    )
  ).personId;
const addSheet = (sheetImportId: string, choices?: RowChoice[]) => (ctx: WorkspaceContext) =>
  intake.addSheetImport(ctx, { sheetImportId, rightToProcessConfirmed: true, wordingKey: KEY, choices });
const matchOf = async (userId: string, sheetImportId: string) => {
  const [row] = (await as(userId, (ctx) => intake.getSheetImport(ctx, sheetImportId))).rows;
  return row?.problem === null ? row.match : row;
};

describe('Feature: A sheet row that matches two people, for a recruiter in a group (AIV-P1-789)', () => {
  it('Scenario Outline: reaches both, one also on a job she does not see. Joining is an admin’s; the other choices work', async () => {
    const [mail, phone] = ['rana.malik@example.com', '+971500030001'];
    // On f2, so neither is on the job the sheet is for.
    const malik = await known(f2, 'Rana Malik', { type: 'email', value: mail });
    const khoury = await known(f2, 'Rana Khoury', { type: 'phone', value: phone });
    expect(await known(d1, 'Rana Khoury', { type: 'phone', value: phone })).toBe(khoury);
    const id = await sheet(11, 'Rana Malik', mail, phone);
    expect(await matchOf(LAYLA, id)).toEqual({
      email: { id: malik, name: 'Rana Malik', onJob: null },
      phone: { id: khoury, name: 'Rana Khoury', onJob: null },
      joinInto: null,
    });
    const shown = { row: 2, emailPersonId: malik, phonePersonId: khoury };
    const before = await merges();
    expect(await refusal(as(LAYLA, addSheet(id, [{ ...shown, choice: 'join', adds: true }])))).toBe(
      'intake:sheet_rows_changed',
    );
    expect(await merges()).toBe(before);
    expect(await refusal(as(LAYLA, addSheet(id, [{ ...shown, choice: 'apart', personId: khoury }])))).toBe('done');
    expect(
      await count(sql`select count(*) as n from intake.application where job_id = ${f1} and person_id = ${khoury}`),
    ).toBe(1);
  });

  // SAFETY: mutation check: dropped the `lookJobIds` half of `adminsToMerge` (candidates' people.ts) -> this test failed
  // (joinInto was set, and the add then answered 403)
  it('reaches one of the two only through a job she may look at. Joining is an admin’s; the other choices work', async () => {
    const [mail, phone] = ['dana.aziz@example.com', '+971500030003'];
    const dana = await known(f2, 'Dana Aziz', { type: 'email', value: mail });
    const dina = await known(d1, 'Dina Aziz', { type: 'phone', value: phone });
    await choose(d1, 'look');
    const id = await sheet(13, 'Dana Aziz', mail, phone);
    expect(await matchOf(LAYLA, id)).toMatchObject({ email: { id: dana }, phone: { id: dina }, joinInto: null });
    const shown = { row: 2, emailPersonId: dana, phonePersonId: dina };
    expect(await refusal(as(LAYLA, addSheet(id, [{ ...shown, choice: 'join', adds: true }])))).toBe(
      'intake:sheet_rows_changed',
    );
    expect(await refusal(as(LAYLA, addSheet(id, [{ ...shown, choice: 'apart', personId: dana }])))).toBe('done');
  });

  // SAFETY: mutation check: dropped the reach filter from holdersOf (candidates' people.ts) -> still passed (row-level
  // security alone hid him); then also read inside `asWorkspace`, past that policy -> this test failed (the row named
  // Hassan Aziz). With the filter kept and the policy lifted it passes: each layer holds alone.
  it('Scenario Outline: two people a row matches, one she does not reach. The row looks like any other, and only an admin sees the possible duplicate', async () => {
    const [mail, phone] = ['salma.nasser@example.com', '+971500030002'];
    const salma = await known(f2, 'Salma Nasser', { type: 'email', value: mail });
    const hassan = await known(d1, 'Hassan Aziz', { type: 'phone', value: phone });
    const id = await sheet(12, 'Salma Nasser', mail, phone);
    expect(await matchOf(LAYLA, id)).toBeNull();
    const holders = await as(LAYLA, async (ctx) =>
      candidates.holdersOf(
        ctx,
        [
          { type: 'email', value: mail },
          { type: 'phone', value: phone },
        ],
        { jobId: f1, clientId: (await jobs.getJob(ctx, f1))?.clientId ?? null },
      ),
    );
    expect(holders.map((h) => h.personId)).toEqual([salma]);
    // A choice that names him is refused as any choice for a row that does not ask: it says nothing of him.
    expect(
      await refusal(
        as(LAYLA, addSheet(id, [{ row: 2, emailPersonId: salma, phonePersonId: hassan, choice: 'join', adds: true }])),
      ),
    ).toBe('intake:sheet_rows_changed');
    const before = await merges();
    expect(await refusal(as(LAYLA, addSheet(id)))).toBe('done');
    expect(await merges()).toBe(before);
    expect(
      await count(sql`select count(*) as n from intake.application where job_id = ${f1} and person_id = ${salma}`),
    ).toBe(1);
    // The newer record's row has the prompt: his, on a job only the admin sees.
    const [report] = await as(OMAR, (ctx) => candidates.detectDuplicates(ctx, [hassan]));
    expect(report?.possible).toEqual([{ personId: salma, displayName: 'Salma Nasser', reasons: ['same_phone'] }]);
    const [hers] = await as(LAYLA, (ctx) => candidates.detectDuplicates(ctx, [salma]));
    expect(hers?.possible).toEqual([]);
    expect(await refusal(as(LAYLA, (ctx) => candidates.detectDuplicates(ctx, [hassan])))).toBe('403');
  });
});
