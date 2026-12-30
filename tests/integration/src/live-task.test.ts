import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { AiUnavailable, createAiClient, fakeProvider, type AiClient } from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createIntake, findApplication } from '@credalent/intake/composition';
import { taskPath, type InterviewsContract, type PageTasks, type TaskLinks } from '@credalent/interviews';
import { createInterviews, createPageTasks, createTaskLinks } from '@credalent/interviews/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createAiTokenBudget, createWorkspaces, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-055 against real PostgreSQL, connected as the non-owner aivera_app role: a live task revealed in Rana Khoury's
// Round 1, answered on its signed link, and what closes the link. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000a1e5a'; // admin, creator of both workspaces
const LINA = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer granted Senior Product Manager, Payments
const OMAR = '0190d4a2-0000-7000-8000-0000000b0a4b'; // interviewer whose grant is revoked
const KARIM = '0190d4a2-0000-7000-8000-0000000c0a4c'; // recruiter, not the interviewer
const NOW = new Date('2026-12-08T10:00:00.000Z');
const COMPETENCY = 'Authorisation and conversion rates';
const SCENARIO =
  'Declines rose 4 points last week on one issuer. With the made-up table below, say what you would check first.';
const ANSWER = "select decline_code, count(*) from auths where issuer = 'X' group by 1";
const DISCLOSURE = 'Asked an assistant for the SQL syntax.';
const min = (n: number, s = 0) => new Date(NOW.getTime() + n * 60_000 + s * 1000);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let interviews: InterviewsContract;
let links: TaskLinks;
let pages: PageTasks;
let w1: string;
let w2: string;
let payments: string;
let backend: string;
let competencyId: string;
let at = NOW;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const clock = () => at;
const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

/** A job with one approved competency, `COMPETENCY`, both jobs alike so only the grant tells their library tasks apart. */
const newJob = (title: string) =>
  as(AYESHA, w1, async (ctx) => {
    const { id } = await jobs.createJob(ctx, {
      title,
      jobType: 'ai_llm_engineering',
      description: `${title}, synthetic.`,
      synthetic: true,
    });
    const saved = await jobs.saveRubric(ctx, id, {
      successStatement: 'Ships reliable payments.',
      competencies: [
        {
          name: COMPETENCY,
          evidenceExpected: 'A metric moved',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    return id;
  });

/** Rana Khoury's Round 1 on Payments with `interviewer`, its guide's live task stored, started unless `started` is false. */
const newInterview = async (interviewer = LINA, started = true, candidate = 'Rana Khoury') => {
  const intake = createIntake(
    workspaces,
    createCandidates(workspaces, clock),
    jobs,
    displayNamesInWorkspace,
    createAudit(app),
    clock,
  );
  const { applicationId } = await as(AYESHA, w1, (ctx) =>
    intake.receiveApplication(ctx, {
      jobId: payments,
      person: {
        displayName: candidate,
        identifiers: [{ type: 'email', value: `${crypto.randomUUID()}@example.com` }],
        synthetic: true,
      },
      source: 'careers_page',
    }),
  );
  const { interviewId } = await as(AYESHA, w1, (ctx) =>
    interviews.createInterview(ctx, {
      applicationId,
      round: 1,
      interviewerUserId: interviewer,
      competencyIds: [competencyId],
    }),
  );
  const gaps = [
    {
      competencyId,
      description: 'How you read authorisation rates.',
      questions: [],
      liveTask: {
        scenario: SCENARIO,
        minutes: 10,
        aiPolicy: 'allowed_with_disclosure',
        citations: [{ itemId: null, quote: 'Moves approval rates' }],
      },
      probe: null,
    },
  ];
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into interviews.guides (interview_id, workspace_id, status, gaps, prompt_version, created_at)
      values (${interviewId}, ${w1}, 'ready', ${JSON.stringify(gaps)}::jsonb, 'interviews.generateGuide@test', now())`),
  );
  if (started) await as(AYESHA, w1, (ctx) => interviews.startInterview(ctx, interviewId));
  return interviewId;
};

const fromGuide = () => ({ kind: 'guide' as const, competencyId });
const reveal = (interviewId: string, userId = LINA, over: Record<string, unknown> = {}) =>
  as(userId, w1, (ctx) =>
    interviews.revealLiveTask(ctx, interviewId, {
      source: fromGuide(),
      title: 'Fix the decline mix',
      aiPolicy: 'not_allowed',
      minutes: 10,
      ...over,
    }),
  );
const panel = (interviewId: string, userId = LINA) =>
  as(userId, w1, (ctx) => interviews.getLiveTasks(ctx, interviewId));
const attempts = () =>
  admin.execute<{ status: string; ai_policy: string; answer: string; disclosure: string; extra_minutes: number }>(
    sql`select status, ai_policy, answer, disclosure, extra_minutes from interviews.live_task_attempt`,
  );
/** Everything a candidate's page could have written besides the attempt: none of it may change. */
const elsewhere = async () =>
  (
    await admin.execute(sql`select (select count(*) from audit.entry) as audit,
      (select count(*) from interviews.outbox) as events, (select count(*) from assessment.result) as assessments,
      (select string_agg(i.status, '|' order by i.id) from interviews.interview i) as interviews,
      (select string_agg(a.stage, '|' order by a.id) from intake.application a) as stages`)
  )[0];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, clock);
  interviews = createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, clock);
  links = createTaskLinks({ db: app, readJob: readJobAsSystem, workspaceActive: workspaceActiveAsSystem, now: clock });
  pages = createPageTasks({ db: app, readJob: readJobAsSystem, workspaceActive: workspaceActiveAsSystem, now: clock });
  const newWorkspace = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'Payments',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  w1 = await newWorkspace('Demo Hiring Co');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${LINA}, 'interviewer', 'active'), (${w1}, ${OMAR}, 'interviewer', 'active'),
      (${w1}, ${KARIM}, 'recruiter', 'active')`),
  );
  payments = await newJob('Senior Product Manager, Payments');
  backend = await newJob('Staff Backend Engineer');
  await as(AYESHA, w1, async (ctx) => {
    await workspaces.grantJobAccess(ctx, { userId: LINA, jobId: payments });
    await workspaces.grantJobAccess(ctx, { userId: OMAR, jobId: payments });
  });
  const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, payments));
  competencyId = rubric?.competencies[0]?.id ?? '';
});

beforeEach(async () => {
  at = NOW;
  await admin.execute(sql`delete from interviews.live_task_attempt`);
  await admin.execute(sql`truncate workspaces.ai_token_usage`);
  await admin.execute(sql`delete from interviews.live_task_library`);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Reveal a task from the guide after a preview', () => {
  it('stores nothing before "Reveal and copy link", then the attempt with the chosen policy and only the token hash', async () => {
    const interviewId = await newInterview();
    expect(await attempts()).toHaveLength(0);
    const { attemptId, token } = await reveal(interviewId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = await admin.execute(
      sql`select status, ai_policy, minutes, title, scenario, competency_id, job_id, token_hash, closes_at = ${min(120).toISOString()}::timestamptz as closes
        from interviews.live_task_attempt where id = ${attemptId}`,
    );
    expect(row).toEqual({
      status: 'revealed',
      ai_policy: 'not_allowed',
      minutes: 10,
      title: 'Fix the decline mix',
      // The guide's own scenario: the request never names one.
      scenario: SCENARIO,
      competency_id: competencyId,
      job_id: payments,
      token_hash: sha256(token),
      closes: true,
    });
    const path = taskPath(token);
    expect(path).toBe(`/t/${token}`);
    for (const id of [interviewId, payments, competencyId]) expect(path).not.toContain(id);
    // The raw token is in no column.
    const found = await admin.execute(
      sql`select count(*) as n from interviews.live_task_attempt a where a::text like ${`%${token}%`}`,
    );
    expect(found[0]).toEqual({ n: '0' });
  });

  it('one open task at a time: a second reveal waits for "Close task"', async () => {
    const interviewId = await newInterview();
    const { attemptId } = await reveal(interviewId);
    await expect(reveal(interviewId)).rejects.toMatchObject({ code: 'task_open' });
    await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, attemptId));
    await expect(reveal(interviewId)).resolves.toMatchObject({ token: expect.any(String) });
  });

  // SAFETY: mutation check: dropped the rules on the interviewer's own task from create -> this test failed (revealed)
  it("the interviewer's own task goes out in their words, never one asking for a personal trait or on another competency", async () => {
    const interviewId = await newInterview();
    const own = (scenario: string, on = competencyId) => ({
      source: { kind: 'own' as const, competencyId: on, scenario },
    });
    await expect(
      reveal(interviewId, LINA, own('What is your nationality, and how old are you?')),
    ).rejects.toMatchObject({
      code: 'own_task_invalid',
    });
    for (const over of [{ title: 'What is your nationality?' }, { options: ['Under 30', 'What is your age?'] }])
      await expect(reveal(interviewId, LINA, { ...own('Sketch a cache.'), ...over })).rejects.toMatchObject({
        code: 'own_task_invalid',
      });
    await expect(
      reveal(interviewId, LINA, own('Sketch a cache.', '0190d4a2-0000-7000-8000-00000000dead')),
    ).rejects.toMatchObject({ code: 'task_not_found' });
    expect(await attempts()).toHaveLength(0);
    const { attemptId } = await reveal(interviewId, LINA, own('  Sketch how you would cache this query.  '));
    expect((await panel(interviewId)).find((t) => t.id === attemptId)).toMatchObject({
      scenario: 'Sketch how you would cache this query.',
      competencyId,
    });
  });

  it('a candidate who said no to live tasks gets none', async () => {
    const interviewId = await newInterview();
    await admin.execute(sql`insert into interviews.candidate_consents
      (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
      values (gen_random_uuid(), ${w1}, ${interviewId}, true, false, false, 'interview-consent@1', now())`);
    await expect(reveal(interviewId)).rejects.toMatchObject({ code: 'no_task_consent' });
    expect(await attempts()).toHaveLength(0);
  });
});

describe('Scenario: Pick a task from the workspace library', () => {
  it('lists tasks saved from granted jobs only, and reveals one with its stored scenario', async () => {
    const interviewId = await newInterview();
    await as(LINA, w1, (ctx) =>
      interviews.saveTaskToLibrary(ctx, interviewId, {
        source: fromGuide(),
        title: 'Retry storm',
        aiPolicy: 'allowed_with_disclosure',
        minutes: 15,
      }),
    );
    // Saved from a job Lina is not granted, on a competency of the same name.
    await admin.execute(sql`insert into interviews.live_task_library
      (id, workspace_id, title, scenario, ai_policy, minutes, competency_name, source_job_id, created_by, created_at)
      values (gen_random_uuid(), ${w1}, 'Route optimiser', 'A synthetic routing task.', 'not_allowed', 10, ${COMPETENCY},
        ${backend}, ${AYESHA}, now())`);
    const listed = await as(LINA, w1, (ctx) => interviews.listTaskLibrary(ctx, interviewId));
    expect(listed.map((t) => t.title)).toEqual(['Retry storm']);
    expect(listed[0]).toMatchObject({
      competencyId,
      scenario: SCENARIO,
      minutes: 15,
      aiPolicy: 'allowed_with_disclosure',
    });
    // An admin reaches every job.
    expect((await as(AYESHA, w1, (ctx) => interviews.listTaskLibrary(ctx, interviewId))).map((t) => t.title)).toEqual([
      'Route optimiser',
      'Retry storm',
    ]);
    // SAFETY: mutation check: offered every library task whatever its source job (dropped the reachable filter in libraryFor) -> this test failed
    const hidden = (await as(AYESHA, w1, (ctx) => interviews.listTaskLibrary(ctx, interviewId))).find(
      (t) => t.title === 'Route optimiser',
    );
    await expect(
      reveal(interviewId, LINA, { source: { kind: 'library', taskId: hidden?.id }, title: 'Route optimiser' }),
    ).rejects.toMatchObject({ code: 'task_not_found' });
    const { attemptId } = await reveal(interviewId, LINA, {
      source: { kind: 'library', taskId: listed[0]?.id },
      title: 'Retry storm',
    });
    const [view] = await panel(interviewId);
    expect(view).toMatchObject({ id: attemptId, title: 'Retry storm', competencyId, scenario: SCENARIO });
  });
});

describe('Scenario: The candidate answers on the signed link without signing in', () => {
  it('opening writes nothing; the page starts the time box, saves the answer, and the submit closes the link', async () => {
    const interviewId = await newInterview();
    const { attemptId, token } = await reveal(interviewId, LINA, { aiPolicy: 'allowed_with_disclosure' });
    const before = await elsewhere();
    const page = await links.openTask(token);
    expect(page).toEqual({
      jobTitle: 'Senior Product Manager, Payments',
      title: 'Fix the decline mix',
      // SAFETY: mutation check: sent the scenario before the time box started (pageOf without the openedAt check) -> this test failed
      // No scenario off the clock: a fetch that runs no script cannot read the task before its time starts.
      scenario: null,
      options: null,
      code: null,
      aiPolicy: 'allowed_with_disclosure',
      minutes: 10,
      extraMinutes: 0,
      remainingMs: 600_000,
      opened: false,
      timeRequested: false,
      answer: '',
      answerFormat: 'text',
      disclosure: '',
      assistant: [],
      allowanceUsed: false,
    });
    expect(JSON.stringify(page)).not.toMatch(/Rana|Khoury/);
    expect((await attempts())[0]).toMatchObject({ status: 'revealed' });
    at = min(1);
    expect(await links.startTask(token)).toMatchObject({ opened: true, remainingMs: 600_000, scenario: SCENARIO });
    // A second tab or a reload does not restart the clock.
    at = min(2);
    expect(await links.startTask(token)).toMatchObject({ remainingMs: 540_000 });
    at = min(5);
    const saved = await links.saveAnswer(token, { answer: 'select 1', format: 'code', disclosure: '' }, false);
    expect(saved).toMatchObject({ answer: 'select 1', answerFormat: 'code' });
    // The interviewer sees no answer until it is sent.
    expect((await panel(interviewId))[0]).toMatchObject({ status: 'opened', seconds: 240, answer: null });
    at = min(9, 40);
    expect(await links.saveAnswer(token, { answer: ANSWER, format: 'code', disclosure: DISCLOSURE }, true)).toBe(
      'sent',
    );
    expect((await attempts())[0]).toMatchObject({ status: 'submitted', answer: ANSWER, disclosure: DISCLOSURE });
    expect(await links.openTask(token)).toBeNull();
    expect(await elsewhere()).toEqual(before);

    // Scenario: The interviewer sees the answer and the time, and nothing is auto-scored.
    const [view] = await panel(interviewId);
    expect(view).toMatchObject({
      id: attemptId,
      competencyId,
      status: 'submitted',
      seconds: 520,
      answer: ANSWER,
      answerFormat: 'code',
      disclosure: DISCLOSURE,
    });
  });

  it('a not-allowed task keeps no disclosure, and nothing but the answer text, format and disclosure is taken', async () => {
    const { token } = await reveal(await newInterview());
    await links.startTask(token);
    await links.saveAnswer(token, { answer: 'Plain words.', format: 'text', disclosure: 'Should not be kept' }, false);
    expect((await attempts())[0]).toMatchObject({ answer: 'Plain words.', disclosure: '' });
    for (const input of [
      { answer: 'x', format: 'text', disclosure: '', focus: 'lost' },
      { answer: 'x'.repeat(20_001), format: 'text', disclosure: '' },
      null,
    ])
      expect(await links.saveAnswer(token, input, false)).toBeNull();
  });

  it('when the time box ends, the last saved answer is the one sent', async () => {
    const interviewId = await newInterview();
    const { token } = await reveal(interviewId);
    await links.startTask(token);
    at = min(6);
    await links.saveAnswer(token, { answer: 'Most of it', format: 'text', disclosure: '' }, false);
    at = min(11);
    expect(await links.saveAnswer(token, { answer: 'Too late', format: 'text', disclosure: '' }, false)).toBeNull();
    expect(await links.openTask(token)).toBeNull();
    expect((await panel(interviewId))[0]).toMatchObject({ status: 'submitted', seconds: 600, answer: 'Most of it' });
  });
});

describe('Scenario: Extra time on request', () => {
  it('the request shows on the panel; 10 more minutes moves the time box and the link, and the request is answered', async () => {
    const interviewId = await newInterview();
    const { attemptId, token } = await reveal(interviewId);
    await links.startTask(token);
    at = min(8);
    expect(await links.askForTime(token)).toMatchObject({ timeRequested: true, remainingMs: 120_000 });
    expect((await panel(interviewId))[0]).toMatchObject({ timeRequested: true, extraMinutes: 0 });
    await as(LINA, w1, (ctx) => interviews.extendLiveTask(ctx, attemptId));
    expect(await links.openTask(token)).toMatchObject({ remainingMs: 720_000, extraMinutes: 10, timeRequested: false });
    const [{ closes } = { closes: false }] = await admin.execute<{ closes: boolean }>(
      sql`select closes_at = ${min(130).toISOString()}::timestamptz as closes from interviews.live_task_attempt`,
    );
    expect(closes).toBe(true);
    at = min(19);
    expect(await links.openTask(token)).not.toBeNull();
    at = min(19, 50);
    await links.saveAnswer(token, { answer: 'Done', format: 'text', disclosure: '' }, true);
    expect((await panel(interviewId))[0]).toMatchObject({ seconds: 1190, extraMinutes: 10, timeRequested: false });
  });

  it('the interviewer may give it unasked; a link never opened stays open 10 minutes longer', async () => {
    const { attemptId, token } = await reveal(await newInterview());
    await as(LINA, w1, (ctx) => interviews.extendLiveTask(ctx, attemptId));
    at = min(125);
    expect(await links.openTask(token)).toMatchObject({ remainingMs: 1_200_000 });
    at = min(130);
    expect(await links.openTask(token)).toBeNull();
  });
});

/** A link in `state`: its token. */
const closed = async (state: string) => {
  const interviewId = await newInterview();
  const { attemptId, token } = await reveal(interviewId);
  if (state === 'unknown') return 'A'.repeat(43);
  if (state === 'expired') at = min(120);
  if (state === 'closed') await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, attemptId));
  if (state === 'submitted') await links.saveAnswer(token, { answer: 'x', format: 'text', disclosure: '' }, true);
  if (state === 'interview ended')
    await admin.execute(sql`update interviews.interview set status = 'completed' where id = ${interviewId}`);
  return token;
};

describe('Scenario Outline: A link that is no longer open reveals nothing', () => {
  // SAFETY: mutation check: let the lookup accept an expired token (dropped `!takesAnswers(...)` in taskLinkUseCases' open) -> the expired, closed and submitted rows failed
  it.each(['unknown', 'expired', 'closed', 'submitted', 'interview ended'])(
    '%s: null for every call, the same for all',
    async (state) => {
      const token = await closed(state);
      expect(await links.openTask(token)).toBeNull();
      expect(await links.startTask(token)).toBeNull();
      expect(await links.askForTime(token)).toBeNull();
      expect(await links.saveAnswer(token, { answer: 'y', format: 'text', disclosure: '' }, true)).toBeNull();
    },
  );
});

describe('Scenario Outline: Only the assigned interviewer reveals and reads', () => {
  // SAFETY: mutation check: dropped policies interview_job_scope and live_task_attempt_job_scope and removed the job-grant
  // check from scorecardHolder (`if (!job) throw` and its authorize) -> this test failed (the attempt was stored). With both
  // policies in place it still passed; with only the attempt's, the database refused the insert. No unit test reveals a
  // task; the shared check alone is proven on a draft save in modules/interviews/src/application/interviews.test.ts.
  it('an interviewer whose grant on the job was revoked is refused, and no attempt is stored', async () => {
    const interviewId = await newInterview(OMAR);
    await as(AYESHA, w1, async (ctx) => {
      const grant = (await workspaces.listJobGrants(ctx)).find((g) => g.userId === OMAR);
      await workspaces.revokeJobAccess(ctx, grant?.id ?? '');
    });
    await expect(reveal(interviewId, OMAR)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await attempts()).toHaveLength(0);
  });

  it('a recruiter who is not the interviewer cannot read the answer, nor reveal, extend or close', async () => {
    const interviewId = await newInterview();
    const { attemptId } = await reveal(interviewId);
    await expect(panel(interviewId, KARIM)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reveal(interviewId, KARIM)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(as(KARIM, w1, (ctx) => interviews.extendLiveTask(ctx, attemptId))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(as(KARIM, w1, (ctx) => interviews.closeLiveTask(ctx, attemptId))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(as(KARIM, w1, (ctx) => interviews.listTaskLibrary(ctx, interviewId))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    // Another workspace finds no such task.
    await expect(as(AYESHA, w2, (ctx) => interviews.closeLiveTask(ctx, attemptId))).rejects.toMatchObject({
      code: 'task_not_found',
    });
  });

  it('the assigned interviewer of an interview not started yet is told to start it first', async () => {
    const interviewId = await newInterview(LINA, false);
    await expect(reveal(interviewId)).rejects.toMatchObject({
      code: 'task_not_started',
      message: 'Start the interview before revealing a task.',
    });
  });
});

const publicRead = (hash: string, columns = 'workspace_id') =>
  app.transaction(async (tx) => {
    await tx.execute(sql`set local role aivera_public`);
    await tx.execute(sql`select set_config('app.live_task_token_hash', ${hash}, true)`);
    return tx.execute(sql.raw(`select ${columns} from interviews.live_task_attempt`));
  });

describe('Scenario: Both tables are tenant-safe, and the token lookup reads one row by its hash', () => {
  // SAFETY: mutation check: dropped FORCE ROW LEVEL SECURITY on live_task_attempt (migration 0023) -> this test failed;
  // dropped it on live_task_prompt (migration 0026) -> this test failed
  it.each(['live_task_library', 'live_task_attempt', 'live_task_prompt'])(
    '%s has row-level security forced',
    async (table) => {
      const [row] = await admin.execute<{ force: boolean; enabled: boolean }>(
        sql`select relforcerowsecurity as force, relrowsecurity as enabled from pg_class
        where oid = ${`interviews.${table}`}::regclass`,
      );
      expect(row).toEqual({ force: true, enabled: true });
    },
  );

  it("with the repository filter removed, row-level security alone hides another workspace's tasks", async () => {
    const interviewId = await newInterview();
    await reveal(interviewId);
    await as(LINA, w1, (ctx) =>
      interviews.saveTaskToLibrary(ctx, interviewId, {
        source: fromGuide(),
        title: 'Retry storm',
        aiPolicy: 'not_allowed',
        minutes: 10,
      }),
    );
    for (const table of ['live_task_library', 'live_task_attempt']) {
      const seen = (workspaceId: string) =>
        withWorkspace(app, workspaceId, (tx) => tx.execute(sql.raw(`select 1 from interviews.${table}`)));
      expect(await seen(w1)).toHaveLength(1);
      expect(await seen(w2)).toHaveLength(0);
      // With no workspace set, nothing is readable: the lookup must set it first.
      expect(await app.execute(sql.raw(`select 1 from interviews.${table}`))).toHaveLength(0);
    }
  });

  it('the public role finds one attempt by its hash and reads nothing else of it', async () => {
    const { token } = await reveal(await newInterview());
    expect([...(await publicRead(sha256(token)))]).toEqual([{ workspace_id: w1 }]);
    expect([...(await publicRead(''))]).toEqual([]);
    await expect(publicRead(sha256(token), 'answer')).rejects.toThrow(/42501|permission denied/);
    await expect(publicRead(sha256(token), 'interview_id')).rejects.toThrow(/42501|permission denied/);
  });

  it('a link of a suspended workspace opens nothing', async () => {
    const { token } = await reveal(await newInterview());
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    try {
      expect(await links.openTask(token)).toBeNull();
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
    }
  });
});

// AIV-P2-056: the AI helper on an AI-allowed task and per-candidate variants, against the same database. The model is a
// fake at the AI client's edge (the client's own request shape is proven in packages/ai/src/assist.test.ts).
const PROMPT = 'Group these decline codes by cause';
const REPLY = 'Issuer refusals (05), funds (51), issuer unavailable (91).';
const identifiersOf = async (
  tx: Parameters<typeof readPersonAsSystem>[0],
  workspaceId: string,
  candidateId: string,
) => {
  const person = await readPersonAsSystem(tx, workspaceId, candidateId);
  return person ? { names: [person.displayName], emails: person.emails, phones: person.phones } : undefined;
};
/** Task links whose AI helper is `ai`. */
const helperLinks = (ai: Pick<AiClient, 'assistLiveTask'>) =>
  createTaskLinks({
    db: app,
    readJob: readJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    assistant: { ai, identifiersOf },
    now: clock,
  });
/** A fake AI client edge answering with `answer`, keeping every request it got. */
const fakeHelper = (answer: () => Promise<{ reply: string; usage: { inputTokens: number; outputTokens: number } }>) => {
  const asked: unknown[] = [];
  const assistLiveTask = vi.fn(async (input: unknown) => {
    asked.push(input);
    return answer();
  });
  return { asked, ai: { assistLiveTask } as Pick<AiClient, 'assistLiveTask'>, assistLiveTask };
};
const replying = () => fakeHelper(async () => ({ reply: REPLY, usage: { inputTokens: 300, outputTokens: 40 } }));
const prompts = () =>
  admin.execute<{
    sequence: number;
    prompt: string;
    reply: string;
    input_tokens: number;
    output_tokens: number;
    at: number;
  }>(
    sql`select sequence, prompt, reply, input_tokens, output_tokens, extract(epoch from at)::int as at
      from interviews.live_task_prompt order by sequence`,
  );
const epoch = (date: Date) => date.getTime() / 1000;
/** An AI-allowed task revealed in a new interview of Rana's and opened at minute 1. */
const openedAllowed = async (helper = helperLinks(replying().ai)) => {
  const interviewId = await newInterview();
  const { attemptId, token } = await reveal(interviewId, LINA, { aiPolicy: 'allowed_with_disclosure' });
  at = min(1);
  await helper.startTask(token);
  return { interviewId, attemptId, token };
};
/** Stores `n` turns on the attempt directly, as earlier prompts. */
const storeTurns = (attemptId: string, n: number, over: { tokens?: number; at?: Date } = {}) =>
  withWorkspace(app, w1, async (tx) => {
    for (let i = 1; i <= n; i++)
      await tx.execute(sql`insert into interviews.live_task_prompt
        (id, workspace_id, attempt_id, sequence, prompt, reply, input_tokens, output_tokens, at)
        values (gen_random_uuid(), ${w1}, ${attemptId}, ${i}, 'Earlier prompt', 'Earlier reply', ${(over.tokens ?? 100) / 2},
          ${(over.tokens ?? 100) / 2}, ${(over.at ?? min(1)).toISOString()}::timestamptz)`);
  });

describe('Scenario: The candidate uses the prompt panel and the interviewer sees the trail', () => {
  it('each prompt and reply is stored in order with tokens and time, and the panel shows the trail with times', async () => {
    const helper = helperLinks(replying().ai);
    const { interviewId, attemptId, token } = await openedAllowed(helper);
    at = min(2);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({
      status: 'answered',
      page: { assistant: [{ prompt: PROMPT, reply: REPLY }], allowanceUsed: false },
    });
    at = min(3, 30);
    await helper.askLiveTaskAssistant(token, '  Which one would you check first?  ');
    const second = 'Which one would you check first?';
    expect([...(await prompts())]).toEqual([
      { sequence: 1, prompt: PROMPT, reply: REPLY, input_tokens: 300, output_tokens: 40, at: epoch(min(2)) },
      { sequence: 2, prompt: second, reply: REPLY, input_tokens: 300, output_tokens: 40, at: epoch(min(3, 30)) },
    ]);
    // The interviewer's panel: the trail in order, each at its time from opening; the answer still hidden until sent.
    const [view] = await panel(interviewId);
    expect(view).toMatchObject({ id: attemptId, aiPolicy: 'allowed_with_disclosure', answer: null });
    expect(view?.prompts).toEqual([
      { prompt: PROMPT, reply: REPLY, seconds: 60 },
      { prompt: second, reply: REPLY, seconds: 150 },
    ]);
    // The candidate's page keeps the trail on reload.
    expect(await helper.openTask(token)).toMatchObject({ assistant: [{ prompt: PROMPT }, { prompt: second }] });
  });

  // SAFETY: mutation check: added the job's rubric to the request in askLiveTaskAssistant -> this test failed
  it("Scenario: The assistant knows only the task: the scenario and this attempt's own turns", async () => {
    const fake = replying();
    const helper = helperLinks(fake.ai);
    const { token } = await openedAllowed(helper);
    // Another attempt's turn on the same job is never sent.
    const other = await openedAllowed(helper);
    await helper.askLiveTaskAssistant(other.token, 'Another attempt prompt');
    fake.asked.length = 0;
    await helper.askLiveTaskAssistant(token, PROMPT);
    await helper.askLiveTaskAssistant(token, 'And then?');
    const identifiers = expect.objectContaining({ names: ['Rana Khoury'] });
    expect(fake.asked).toEqual([
      { workspaceId: w1, scenario: SCENARIO, turns: [], prompt: PROMPT, identifiers },
      {
        workspaceId: w1,
        scenario: SCENARIO,
        turns: [{ prompt: PROMPT, reply: REPLY }],
        prompt: 'And then?',
        identifiers,
      },
    ]);
    // Nothing of the rubric, the gap or a score; the identifiers are for the client to replace, never sent on.
    expect(JSON.stringify(fake.asked)).not.toMatch(new RegExp(`${COMPETENCY}|Moves approval rates|rubric|score`, 'i'));
  });
});

describe('Scenario: A not-allowed task has no AI helper', () => {
  // SAFETY: mutation check: removed the policy check (`helped`) from askLiveTaskAssistant -> this test failed
  it('a not-allowed task is refused with no model call and nothing stored, and its page offers no helper', async () => {
    const fake = replying();
    const helper = helperLinks(fake.ai);
    const { token } = await reveal(await newInterview());
    at = min(1);
    expect(await helper.startTask(token)).toMatchObject({
      aiPolicy: 'not_allowed',
      assistant: [],
      allowanceUsed: false,
    });
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toEqual({ status: 'refused' });
    expect(fake.assistLiveTask).not.toHaveBeenCalled();
    expect(await prompts()).toHaveLength(0);
  });

  it('a task not opened, an answered or closed one, an unknown token or a malformed prompt makes no model call', async () => {
    const fake = replying();
    const helper = helperLinks(fake.ai);
    const notOpened = await reveal(await newInterview(), LINA, { aiPolicy: 'allowed_with_disclosure' });
    expect(await helper.askLiveTaskAssistant(notOpened.token, PROMPT)).toEqual({ status: 'refused' });
    await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, notOpened.attemptId));
    const answered = await openedAllowed(helper);
    for (const prompt of ['', '   ', 'x'.repeat(2_001), { prompt: PROMPT }, null])
      expect(await helper.askLiveTaskAssistant(answered.token, prompt)).toEqual({ status: 'refused' });
    await helper.saveAnswer(answered.token, { answer: ANSWER, format: 'code', disclosure: '' }, true);
    expect(await helper.askLiveTaskAssistant(answered.token, PROMPT)).toEqual({ status: 'gone' });
    const ended = await openedAllowed(helper);
    await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, ended.attemptId));
    expect(await helper.askLiveTaskAssistant(ended.token, PROMPT)).toEqual({ status: 'gone' });
    expect(await helper.askLiveTaskAssistant('A'.repeat(43), PROMPT)).toEqual({ status: 'gone' });
    expect(fake.assistLiveTask).not.toHaveBeenCalled();
    expect(await prompts()).toHaveLength(0);
  });
});

/** After `setup`, one more prompt: no model call, nothing stored, and the allowance message. */
const capped = async (setup: (attemptId: string) => Promise<unknown>) => {
  const fake = replying();
  const helper = helperLinks(fake.ai);
  const { attemptId, token } = await openedAllowed(helper);
  await setup(attemptId);
  const before = (await prompts()).length;
  const outcome = await helper.askLiveTaskAssistant(token, PROMPT);
  expect(outcome).toMatchObject({ status: 'allowance_used' });
  expect(fake.assistLiveTask).not.toHaveBeenCalled();
  expect(await prompts()).toHaveLength(before);
  return outcome;
};

describe('Scenario Outline: The cost cap stops model calls', () => {
  it('sent 20 prompts', async () => {
    const outcome = await capped(async (attemptId) => {
      await storeTurns(attemptId, 20);
      at = min(5);
    });
    expect(outcome).toMatchObject({ page: { allowanceUsed: true } });
  });

  // SAFETY: mutation check: removed the token total from allowanceUsed -> this test failed
  it('used 20,000 tokens', async () => {
    await capped(async (attemptId) => {
      await storeTurns(attemptId, 1, { tokens: 20_000 });
      at = min(5);
    });
  });

  it('sent 6 prompts in the last minute, and a minute later may send again', async () => {
    const fake = replying();
    const helper = helperLinks(fake.ai);
    const { attemptId, token } = await openedAllowed(helper);
    await storeTurns(attemptId, 6, { at: min(2) });
    at = min(2, 50);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'allowance_used' });
    expect(fake.assistLiveTask).not.toHaveBeenCalled();
    at = min(3, 1);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'answered' });
  });

  it('a workspace that has spent its daily AI budget: the real client makes no model call (fails closed)', async () => {
    const provider = fakeProvider({ completion: JSON.stringify({ reply: REPLY }) });
    const languageModel = vi.fn(provider.languageModel);
    // The budget on its own pool, as the apps run it: the helper's transaction holds the app pool's one connection.
    const budgetDb = createDb(urlFor('aivera_app'), { max: 1 });
    const ai = createAiClient({ provider: { ...provider, languageModel }, budget: createAiTokenBudget(budgetDb) });
    const helper = helperLinks(ai);
    const { token } = await openedAllowed(helper);
    await admin.execute(sql`update workspaces.workspace set ai_daily_token_budget = 100000 where id = ${w1}`);
    try {
      await createAiTokenBudget(budgetDb).add(w1, new Date().toISOString().slice(0, 10), 100_000);
      expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'allowance_used' });
      expect(languageModel).not.toHaveBeenCalled();
      expect(await prompts()).toHaveLength(0);
      // With budget left the same client answers, and the call is charged to the workspace.
      await admin.execute(sql`update workspaces.workspace set ai_daily_token_budget = null where id = ${w1}`);
      expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'answered' });
      expect(languageModel).toHaveBeenCalledOnce();
    } finally {
      await admin.execute(sql`update workspaces.workspace set ai_daily_token_budget = null where id = ${w1}`);
      await budgetDb.$client.end();
    }
  });
});

describe('The model is called with no transaction open (AIV-P2-056)', () => {
  // SAFETY: mutation check: made the model call inside the first transaction -> this test timed out (the app pool's one
  // connection stayed held) and the reserved turn did not count
  it("a second prompt during the first one's model call runs on a free pool, and the first one's reserved turn counts", async () => {
    let during: unknown;
    let helper: TaskLinks | undefined;
    let token = '';
    const fake = fakeHelper(async () => {
      // The app pool has one connection: this read would wait forever if the first prompt held it in a transaction.
      during ??= await helper?.askLiveTaskAssistant(token, 'Second prompt while the first is answered');
      return { reply: REPLY, usage: { inputTokens: 300, outputTokens: 40 } };
    });
    helper = helperLinks(fake.ai);
    const opened = await openedAllowed(helper);
    token = opened.token;
    await storeTurns(opened.attemptId, 19);
    at = min(5);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'answered' });
    // 19 stored and 1 reserved: the 20th prompt's reservation used the allowance before its reply was in.
    expect(during).toMatchObject({ status: 'allowance_used' });
    expect(fake.assistLiveTask).toHaveBeenCalledOnce();
    expect(await prompts()).toHaveLength(20);
  });

  it('a time box that ends while the model answers keeps nothing of that prompt', async () => {
    const fake = fakeHelper(async () => {
      at = min(30);
      return { reply: REPLY, usage: { inputTokens: 300, outputTokens: 40 } };
    });
    const helper = helperLinks(fake.ai);
    const { token } = await openedAllowed(helper);
    at = min(2);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toEqual({ status: 'gone' });
    expect(await prompts()).toHaveLength(0);
  });
});

describe('A reservation keeps nothing when its call fails (AIV-P2-056)', () => {
  // SAFETY: mutation check: removed the catch that drops the reservation -> this test failed
  it('an unexpected error in the model call drops the reserved turn', async () => {
    const broken = fakeHelper(async () => {
      throw new Error('unexpected');
    });
    const helper = helperLinks(broken.ai);
    const { token } = await openedAllowed(helper);
    await expect(helper.askLiveTaskAssistant(token, PROMPT)).rejects.toThrow('unexpected');
    expect(await prompts()).toHaveLength(0);
  });

  it('a reservation left by a stopped process is dropped after three minutes and no longer counts', async () => {
    const fake = replying();
    const helper = helperLinks(fake.ai);
    const { attemptId, token } = await openedAllowed(helper);
    await storeTurns(attemptId, 20, { at: min(2) });
    await admin.execute(sql`update interviews.live_task_prompt set reply = null where sequence = 20`);
    at = min(3);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'allowance_used' });
    at = min(5, 30);
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'answered' });
    expect((await prompts()).map((r) => r.sequence)).toEqual([...Array.from({ length: 19 }, (_, i) => i + 1), 20]);
  });
});

describe('Scenario: The model is unavailable', () => {
  it('the helper says so, and nothing about the failure is stored against the candidate', async () => {
    const down = fakeHelper(async () => {
      throw new AiUnavailable('interviews.liveTaskAssist', 'http 503', true);
    });
    const helper = helperLinks(down.ai);
    const { token } = await openedAllowed(helper);
    const before = await elsewhere();
    expect(await helper.askLiveTaskAssistant(token, PROMPT)).toMatchObject({ status: 'unavailable' });
    expect(await prompts()).toHaveLength(0);
    expect(await elsewhere()).toEqual(before);
  });
});

describe('Scenario: The trail is tenant-safe', () => {
  it("with the repository filter removed, row-level security alone hides another workspace's trail", async () => {
    const helper = helperLinks(replying().ai);
    const { token } = await openedAllowed(helper);
    await helper.askLiveTaskAssistant(token, PROMPT);
    const seen = (workspaceId: string) =>
      withWorkspace(app, workspaceId, (tx) => tx.execute(sql`select 1 from interviews.live_task_prompt`));
    expect(await seen(w1)).toHaveLength(1);
    expect(await seen(w2)).toHaveLength(0);
    expect(await app.execute(sql`select 1 from interviews.live_task_prompt`)).toHaveLength(0);
    // The public role reads nothing of it.
    await expect(
      app.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        return tx.execute(sql`select prompt from interviews.live_task_prompt`);
      }),
    ).rejects.toThrow(/42501|permission denied/);
  });
});

const notUsed = async (): Promise<never> => {
  throw new Error('not used here');
};
const saveRetryStorm = (interviewId: string) =>
  as(LINA, w1, (ctx) =>
    interviews.saveTaskToLibrary(ctx, interviewId, {
      source: fromGuide(),
      title: 'Retry storm',
      aiPolicy: 'allowed_with_disclosure',
      minutes: 15,
    }),
  );

/** The interviews module with a variant drafter whose answers are `drafts`, in order. */
const withVariants = (drafts: (string | Error)[]) => {
  const generateStructured = vi.fn(async () => {
    const next = drafts.shift();
    if (next === undefined || next instanceof Error) throw next ?? new Error('no draft left');
    return {
      variant: {
        scenario: next,
        citations: [{ sourceId: 'task', quote: 'Declines rose', start: 0, end: 13 }],
        claim: false,
      },
    };
  });
  const module = createInterviews(
    workspaces,
    jobs,
    createApprovedRubricReads().approvedRubric,
    findApplication,
    clock,
    {
      latestAssessment: notUsed,
      previewScoreChange: notUsed,
      applyScoreChange: notUsed,
      recordSummaryEvidence: notUsed,
      variants: {
        ai: { generateStructured } as unknown as Pick<AiClient, 'generateStructured'>,
        identifiersOf: (ctx, candidateId) => identifiersOf(ctx.tx, ctx.workspaceId, candidateId),
      },
    },
  );
  return { module, generateStructured };
};

describe('Scenario: A variant is previewed before it is revealed', () => {
  const VARIANT =
    'Declines rose 6 points last week on one issuer at a made-up wallet. With the made-up table below, say what you would check first.';
  it('the variant keeps the competency, policy and time, cites the original, and nothing exists until it is used', async () => {
    const interviewId = await newInterview();
    const { taskId } = await saveRetryStorm(interviewId);
    const { module } = withVariants([VARIANT]);
    const source = { kind: 'library' as const, taskId };
    const variant = await as(LINA, w1, (ctx) => module.draftTaskVariant(ctx, interviewId, { source }));
    // The model quoted the original; a library task cites no evidence on this interview.
    expect(variant).toEqual({ scenario: VARIANT, quote: 'Declines rose', evidence: [] });
    // The guide's own task carries the evidence it cites.
    expect(
      await as(LINA, w1, (ctx) =>
        withVariants([VARIANT]).module.draftTaskVariant(ctx, interviewId, { source: fromGuide() }),
      ),
    ).toMatchObject({ evidence: ['Moves approval rates'] });
    expect(await attempts()).toHaveLength(0);
    const { attemptId } = await as(LINA, w1, (ctx) =>
      module.revealLiveTask(ctx, interviewId, {
        source: { kind: 'variant', of: source, scenario: variant.scenario },
        title: 'Retry storm',
        aiPolicy: 'allowed_with_disclosure',
        minutes: 15,
      }),
    );
    const [row] = await admin.execute(
      sql`select scenario, competency_id, ai_policy, minutes from interviews.live_task_attempt where id = ${attemptId}`,
    );
    expect(row).toEqual({
      scenario: VARIANT,
      competency_id: competencyId,
      ai_policy: 'allowed_with_disclosure',
      minutes: 15,
    });
  });

  it('Scenario: Candidates on the same job get different variants', async () => {
    const karims = await newInterview(LINA, true, 'Karim Nasser');
    const { taskId } = await saveRetryStorm(karims);
    const source = { kind: 'library' as const, taskId };
    // Karim Nasser was given a variant of "Retry storm" on the same job.
    await as(LINA, w1, (ctx) =>
      interviews.revealLiveTask(ctx, karims, {
        source: { kind: 'variant', of: source, scenario: VARIANT },
        title: 'Retry storm',
        aiPolicy: 'not_allowed',
        minutes: 10,
      }),
    );
    const ranas = await newInterview();
    // The same text is rejected and drafted once more: a different one is offered.
    const once = withVariants([VARIANT.toUpperCase(), `${VARIANT} Use the weekly figures.`]);
    expect(await as(LINA, w1, (ctx) => once.module.draftTaskVariant(ctx, ranas, { source }))).toMatchObject({
      scenario: `${VARIANT} Use the weekly figures.`,
    });
    expect(once.generateStructured).toHaveBeenCalledTimes(2);
    // And when that matches too: "Could not make a different variant. Edit the task or use the original."
    const twice = withVariants([VARIANT, VARIANT]);
    await expect(as(LINA, w1, (ctx) => twice.module.draftTaskVariant(ctx, ranas, { source }))).rejects.toMatchObject({
      code: 'variant_duplicate',
    });
    expect(twice.generateStructured).toHaveBeenCalledTimes(2);
    // Revealing that text directly is refused the same way.
    await expect(
      as(LINA, w1, (ctx) =>
        interviews.revealLiveTask(ctx, ranas, {
          source: { kind: 'variant', of: source, scenario: VARIANT },
          title: 'Retry storm',
          aiPolicy: 'not_allowed',
          minutes: 10,
        }),
      ),
    ).rejects.toMatchObject({ code: 'variant_duplicate' });
  });

  it('Scenario: The model is unavailable: "Could not make a variant", and nothing is stored', async () => {
    const interviewId = await newInterview();
    const { module } = withVariants([new AiUnavailable('interviews.liveTaskVariant', 'http 503', true)]);
    await expect(
      as(LINA, w1, (ctx) => module.draftTaskVariant(ctx, interviewId, { source: fromGuide() })),
    ).rejects.toMatchObject({ code: 'variant_failed' });
    expect(await attempts()).toHaveLength(0);
  });

  // SAFETY: mutation check: removed the variantRules check from revealLiveTask -> this test failed
  it("a variant text that breaks the drafted variant's rules is not revealed", async () => {
    const interviewId = await newInterview();
    for (const scenario of [`${VARIANT} Tell us your age and where your family is from.`, 'word '.repeat(121)])
      await expect(
        as(LINA, w1, (ctx) =>
          interviews.revealLiveTask(ctx, interviewId, {
            source: { kind: 'variant', of: fromGuide(), scenario },
            title: 'Fix the decline mix',
            aiPolicy: 'not_allowed',
            minutes: 10,
          }),
        ),
      ).rejects.toMatchObject({ code: 'variant_invalid' });
    expect(await attempts()).toHaveLength(0);
  });

  // SAFETY: mutation check: drafted on scorecardHolder alone (no `revealable`) -> this test failed
  it('no variant is drafted for an interview not in progress: no model call', async () => {
    const interviewId = await newInterview(LINA, false);
    const { module, generateStructured } = withVariants([VARIANT]);
    await expect(
      as(LINA, w1, (ctx) => module.draftTaskVariant(ctx, interviewId, { source: fromGuide() })),
    ).rejects.toMatchObject({ code: 'task_not_started' });
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('only who holds the scorecard drafts a variant', async () => {
    const interviewId = await newInterview();
    const { module, generateStructured } = withVariants([VARIANT]);
    await expect(
      as(KARIM, w1, (ctx) => module.draftTaskVariant(ctx, interviewId, { source: fromGuide() })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(generateStructured).not.toHaveBeenCalled();
  });
});

// AIV-P2-102: "Send to candidate": the task opens on the candidate's interview page, which asks for it every 5 seconds.

/** The candidate's interview page link for the interview's round, open for a day; its token is the page's credential. */
const pageLink = async (interviewId: string) => {
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '').slice(0, 43).padEnd(43, 'x');
  await admin.execute(sql`insert into interviews.candidate_links
    (id, workspace_id, interview_id, application_id, round, token_hash, created_at, expires_at)
    select gen_random_uuid(), workspace_id, id, application_id, round, ${sha256(token)}, ${NOW.toISOString()}::timestamptz,
      ${min(24 * 60).toISOString()}::timestamptz from interviews.interview where id = ${interviewId}`);
  // A task goes to the page only on a yes to live tasks; a test that needs another answer inserts a newer one.
  await admin.execute(sql`insert into interviews.candidate_consents
    (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
    values (gen_random_uuid(), ${w1}, ${interviewId}, true, true, false, 'interview-consent@1', now() - interval '1 hour')`);
  return token;
};
const send = (interviewId: string, userId = LINA, over: Record<string, unknown> = {}) =>
  as(userId, w1, (ctx) =>
    interviews.sendLiveTask(ctx, interviewId, {
      source: fromGuide(),
      title: 'Fix the decline mix',
      aiPolicy: 'not_allowed',
      minutes: 10,
      ...over,
    }),
  );
const answers = (token: string, answer: string, submit = true) =>
  pages.saveAnswer(token, { answer, format: 'text', disclosure: '' }, submit);

describe('Scenario: Send a task after a preview (AIV-P2-102)', () => {
  it('opens on the page that asked in the last 30 seconds, with no link made and no token handed out', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    expect(await pages.pollTask(token)).toEqual({ page: null });
    at = min(0, 20);
    const sent = await send(interviewId);
    expect(Object.keys(sent)).toEqual(['attemptId']);
    const polled = await pages.pollTask(token);
    expect(polled?.page).toMatchObject({ title: 'Fix the decline mix', opened: false, scenario: null, options: null });
    // The task's own link is unreachable: its token was never shown to anyone.
    expect((await attempts())[0]).toMatchObject({ status: 'revealed' });
    // The page starts the time box and the scenario appears; the answer goes through the same actions.
    expect((await pages.startTask(token))?.scenario).toBe(SCENARIO);
    expect(await answers(token, ANSWER)).toBe('sent');
    expect((await panel(interviewId))[0]).toMatchObject({ status: 'submitted', answer: ANSWER, warmUp: false });
  });

  it('a page that asked more than 30 seconds ago, or never, takes none, and nothing is stored', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await expect(send(interviewId)).rejects.toMatchObject({ code: 'page_not_open' });
    await pages.pollTask(token);
    at = min(0, 31);
    // SAFETY: mutation check: removed the 30-second test from create (any stamp counted) -> this test failed
    await expect(send(interviewId)).rejects.toMatchObject({ code: 'page_not_open' });
    expect(await attempts()).toHaveLength(0);
  });

  it('refuses a candidate who said no to live tasks, and another task while one is open', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    await send(interviewId);
    await expect(send(interviewId)).rejects.toMatchObject({ code: 'task_open' });
    expect(await attempts()).toHaveLength(1);
    const refused = await newInterview();
    const refusedToken = await pageLink(refused);
    await pages.pollTask(refusedToken);
    await admin.execute(sql`insert into interviews.candidate_consents
      (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
      values (gen_random_uuid(), ${w1}, ${refused}, true, false, false, 'interview-consent@1', now())`);
    // SAFETY: mutation check: removed the consent check from revealable -> this test failed (the send was stored)
    await expect(send(refused)).rejects.toMatchObject({ code: 'no_task_consent' });
    expect(await attempts()).toHaveLength(1);
  });

  it('is the interviewer who sends: a recruiter who is not the interviewer is refused and nothing is stored', async () => {
    const interviewId = await newInterview();
    await pages.pollTask(await pageLink(interviewId));
    await expect(send(interviewId, KARIM)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await attempts()).toHaveLength(0);
  });

  it("another round's page, and an unknown or malformed token, see nothing of the task", async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    await send(interviewId);
    const other = await newInterview(LINA, true, 'Daniel Novak');
    expect((await pages.pollTask(await pageLink(other)))?.page).toBeNull();
    expect(await pages.pollTask('x'.repeat(43))).toBeNull();
    expect(await pages.pollTask('short')).toBeNull();
    expect(await pages.pollTask(token.replace(/.$/, 'z'))).toBeNull();
  });

  it('a task link and a page link open only their own side, and another round of the same application sees nothing', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    const revealed = await reveal(interviewId);
    await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, revealed.attemptId));
    await send(interviewId);
    // SAFETY: mutation check: sentForRound matched on the application only, not its round -> the round case failed
    const [{ application_id: applicationId } = { application_id: '' }] = await admin.execute<{
      application_id: string;
    }>(sql`select application_id from interviews.interview where id = ${interviewId}`);
    const { interviewId: second } = await as(AYESHA, w1, (ctx) =>
      interviews.createInterview(ctx, {
        applicationId: applicationId ?? '',
        round: 2,
        interviewerUserId: LINA,
        competencyIds: [competencyId],
      }),
    );
    await as(AYESHA, w1, (ctx) => interviews.startInterview(ctx, second));
    const secondToken = await pageLink(second);
    expect((await pages.pollTask(secondToken))?.page).toBeNull();
    expect((await pages.pollTask(token))?.page).not.toBeNull();
    // The two token kinds are not interchangeable.
    expect(await pages.openTask(revealed.token)).toBeNull();
    expect(await links.openTask(token)).toBeNull();
  });

  it('an expired or revoked page link takes and shows nothing', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    await send(interviewId);
    // SAFETY: mutation check: removed the revoked/expired test from the page path -> this test failed
    await admin.execute(
      sql`update interviews.candidate_links set revoked_at = now() where token_hash = ${sha256(token)}`,
    );
    expect(await pages.pollTask(token)).toBeNull();
    expect(await pages.startTask(token)).toBeNull();
  });

  it('no answer to live tasks is not a yes: nothing goes to the page', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await admin.execute(sql`delete from interviews.candidate_consents where interview_id = ${interviewId}`);
    await pages.pollTask(token);
    // Not a refusal, and said as that (AIV-P1-784).
    // SAFETY: mutation check: removed the consent check from create -> this test failed (the send was stored)
    await expect(send(interviewId)).rejects.toMatchObject({ code: 'task_consent_unanswered' });
    expect(await attempts()).toHaveLength(0);
  });
});

describe('Scenario: Extra time is honoured without asking (AIV-P2-102)', () => {
  it('opens 50 % longer for a candidate who asked, rounded up, and changes no rating', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await admin.execute(sql`insert into interviews.candidate_consents
      (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
      values (gen_random_uuid(), ${w1}, ${interviewId}, true, true, true, 'interview-consent@1', now())`);
    await pages.pollTask(token);
    await send(interviewId, LINA, { minutes: 15 });
    const polled = await pages.pollTask(token);
    // 15 minutes suggested, 8 more: the page names the sum.
    expect(polled?.page).toMatchObject({ minutes: 15, extraMinutes: 8, remainingMs: 23 * 60_000 });
    expect((await attempts())[0]).toMatchObject({ extra_minutes: 8 });
  });

  it('adds none when the candidate did not ask', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    await send(interviewId);
    expect((await attempts())[0]).toMatchObject({ extra_minutes: 0 });
  });
});

describe('Scenario: Multiple choice is a warm-up only (AIV-P2-102)', () => {
  const options = ['Check the issuer mix first', 'Retrain the model', 'Wait a week'];

  it('is refused as the only task on a competency, then sent after a written one, answered by an option only', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    // SAFETY: mutation check: removed the `warm_up_only` check from create -> this test failed
    await expect(send(interviewId, LINA, { options })).rejects.toMatchObject({ code: 'warm_up_only' });
    expect(await attempts()).toHaveLength(0);
    const written = await send(interviewId);
    await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, written.attemptId));
    await pages.pollTask(token);
    await send(interviewId, LINA, { options, aiPolicy: 'allowed_with_disclosure' });
    const page = await pages.startTask(token);
    // The options come with the clock, as the scenario does; the policy is never the helper's for a warm-up.
    expect(page).toMatchObject({ options, aiPolicy: 'not_allowed' });
    expect(await pages.saveAnswer(token, { answer: 'Make it up', format: 'text', disclosure: '' }, true)).toBeNull();
    expect(await answers(token, options[0] ?? '')).toBe('sent');
    expect((await panel(interviewId))[0]).toMatchObject({ warmUp: true, answer: options[0] });
  });

  it('keeps its options from a page whose time box has not started', async () => {
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await pages.pollTask(token);
    const written = await send(interviewId);
    await as(LINA, w1, (ctx) => interviews.closeLiveTask(ctx, written.attemptId));
    await send(interviewId, LINA, { options });
    expect((await pages.pollTask(token))?.page).toMatchObject({ options: null, scenario: null });
  });
});

describe('Scenario: Show your prompting on an AI-allowed task sent to the page (AIV-P2-102)', () => {
  it("the candidate's prompts and replies reach the interviewer's panel, and nothing grades them", async () => {
    const helper = replying();
    const helped = createPageTasks({
      db: app,
      readJob: readJobAsSystem,
      workspaceActive: workspaceActiveAsSystem,
      assistant: { ai: helper.ai, identifiersOf },
      now: clock,
    });
    const interviewId = await newInterview();
    const token = await pageLink(interviewId);
    await helped.pollTask(token);
    const { attemptId } = await send(interviewId, LINA, { aiPolicy: 'allowed_with_disclosure' });
    at = min(0, 10);
    await helped.startTask(token);
    at = min(1);
    expect(await helped.askLiveTaskAssistant(token, PROMPT)).toMatchObject({
      status: 'answered',
      page: { assistant: [{ prompt: PROMPT, reply: REPLY }] },
    });
    expect(await helped.saveAnswer(token, { answer: ANSWER, format: 'text', disclosure: DISCLOSURE }, true)).toBe(
      'sent',
    );
    const [view] = await panel(interviewId);
    expect(view).toMatchObject({ id: attemptId, aiPolicy: 'allowed_with_disclosure', answer: ANSWER });
    expect(view?.prompts).toEqual([{ prompt: PROMPT, reply: REPLY, seconds: 50 }]);
    expect(await helper.assistLiveTask).toHaveBeenCalledTimes(1);
  });
});
