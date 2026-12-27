import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { IntakeContract, InterviewPorts } from '@credalent/intake';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import type { InterviewsContract } from '@credalent/interviews';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency, JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdInterviewer, whileHeld } from './lockWait.ts';

// AIV-P1-114 acceptance scenarios against real PostgreSQL, as the non-owner aivera_app role (ADR-004, ADR-005): intake's
// choose-for-interview with the real interviews, workspaces and audit modules. The assessment's gaps are a fixed port
// here (`selectGaps` is tested in the assessment module; apps/web/src/server/intake.ts wires it). Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000a1e5a'; // admin, creator of both workspaces
const ZAID = '0190d4a2-0000-7000-8000-00000000a1d0'; // recruiter
const FAISAL = '0190d4a2-0000-7000-8000-0000000fa15a'; // hiring owner granted Senior AI Engineer
const LINA = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer granted Senior AI Engineer
const NOW = new Date('2026-11-25T05:00:00.000Z');
const REASON = 'First shortlist';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let interviews: InterviewsContract;
let w1: string;
let w2: string;
let seniorAi: string;
let qa: string;
let retrieval: string;
let w2Job: string;
const applications = new Map<string, string>();

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: 'A repository, a document or a reference',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});
const idOf = (name: string) => {
  const id = applications.get(name);
  if (!id) throw new Error(`No application for ${name}`);
  return id;
};

const intakeWith = (ports: Pick<InterviewPorts, 'createInterview'>) =>
  createIntake(
    workspaces,
    createCandidates(workspaces, () => NOW),
    jobs,
    displayNamesInWorkspace,
    createAudit(app, () => NOW),
    () => NOW,
    { holdForBooking: interviews.holdForBooking, ...ports },
  );

const choose = (userId: string, workspaceId: string, jobId: string, names: string[], via = intake) =>
  as(userId, workspaceId, (ctx) =>
    via.chooseForInterview(ctx, { jobId, applicationIds: names.map(idOf), reason: REASON }),
  );

const triage = (userId: string, names: string[], to: 'assessing' | 'in_pool') =>
  as(userId, w1, (ctx) => intake.moveFromInbox(ctx, { applicationIds: names.map(idOf), to }));

const stageOf = async (name: string) =>
  (await admin.execute<{ stage: string }>(sql`select stage from intake.application where id = ${idOf(name)}`))[0]
    ?.stage;
const interviewsOf = (name: string) =>
  admin.execute<{ id: string; round: string; status: string; interviewer: string; competencies: string[] }>(sql`
    select id, round, status, interviewer_user_id as interviewer, competency_ids as competencies
    from interviews.interview where application_id = ${idOf(name)}`);
const auditsOf = (name: string) =>
  admin.execute<{ actor: string; at: Date; note: string; before: unknown; after: unknown }>(sql`
    select actor_id as actor, occurred_at as at, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, before, after from audit.entry
    where action = 'application.stage_changed' and subject_type = 'application' and subject_id = ${idOf(name)}
    order by seq`);
/**
 * Every row of every module's outbox and the send log: anything that would reach a candidate leaves through an outbox
 * (AIV-P0-014) or is logged in `notifications.message`.
 */
const outboxRows = async () => {
  const tables = await admin.execute<{ schema: string }>(
    sql`select table_schema as schema from information_schema.tables where table_name = 'outbox'`,
  );
  let n = 0;
  for (const { schema } of tables)
    n += Number(
      (await admin.execute<{ n: string }>(sql`select count(*) as n from ${sql.raw(`"${schema}".outbox`)}`))[0]?.n,
    );
  return n + Number((await admin.execute<{ n: string }>(sql`select count(*) as n from notifications.message`))[0]?.n);
};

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
  jobs = createJobs(workspaces, audit, () => NOW);
  interviews = createInterviews(
    workspaces,
    jobs,
    createApprovedRubricReads().approvedRubric,
    findApplication,
    () => NOW,
  );
  intake = intakeWith({
    // The gaps a plan round with no competencies of its own would test (AIV-P2-095).
    createInterview: (ctx, input) => interviews.createInterview(ctx, { ...input, competencyIds: [retrieval] }),
  });
  const newWorkspace = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  w1 = await newWorkspace('Demo Hiring Co');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${ZAID}, 'recruiter', 'active'), (${w1}, ${FAISAL}, 'hiring_owner', 'active'),
      (${w1}, ${LINA}, 'interviewer', 'active')`),
  );
  // Zaid is a recruiter in W2 too: "a recruiter in another workspace".
  await withWorkspace(app, w2, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w2}, ${ZAID}, 'recruiter', 'active')`,
    ),
  );
  const newJob = async (workspaceId: string, title: string) => {
    const job = await as(AYESHA, workspaceId, (ctx) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        description: `${title}, synthetic.`,
        synthetic: true,
      }),
    );
    const saved = await as(AYESHA, workspaceId, (ctx) =>
      jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Retrieval and evaluation', 50), competency('LLM systems in production', 50)],
      }),
    );
    const sent = await as(AYESHA, workspaceId, (ctx) => jobs.submitRubric(ctx, saved.id));
    await as(AYESHA, workspaceId, (ctx) =>
      jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision }),
    );
    return job.id;
  };
  seniorAi = await newJob(w1, 'Senior AI Engineer');
  qa = await newJob(w1, 'QA Automation Engineer');
  const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, seniorAi));
  retrieval = rubric?.competencies.find((c) => c.name === 'Retrieval and evaluation')?.id ?? '';
  for (const userId of [FAISAL, LINA])
    await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId, jobId: seniorAi }));
  const apply = async (workspaceId: string, jobId: string, name: string, key = name) => {
    const { applicationId } = await as(AYESHA, workspaceId, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: {
          displayName: name,
          identifiers: [{ type: 'email', value: `${key.toLowerCase().replaceAll(' ', '.')}@example.com` }],
          synthetic: true,
        },
        source: 'careers_page',
      }),
    );
    applications.set(key, applicationId);
  };
  for (const name of ['Daniel Novak', 'Priya Nair', 'Omar Al Suwaidi', 'Maria Santos', 'Arjun Menon'])
    await apply(w1, seniorAi, name);
  await apply(w1, qa, 'Sara Al Qahtani', 'Sara on QA');
  w2Job = await newJob(w2, 'Senior AI Engineer');
  await apply(w2, w2Job, 'Huda Al Mansoori', 'Huda in W2');
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Migrations', () => {
  it('the stage and audit checks accept the new values, and still refuse a rejected stage', async () => {
    await expect(
      withWorkspace(app, w1, (tx) =>
        tx.execute(sql`update intake.application set stage = 'rejected' where id = ${idOf('Arjun Menon')}`),
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'application_stage_check' });
  });

  // SAFETY: mutation check: left 'application.stage_changed' out of entry_note_check -> this test failed (the insert succeeded)
  it('the database refuses a stage change audited with no reason', async () => {
    await expect(
      withWorkspace(app, w1, (tx) =>
        tx.execute(sql`insert into audit.entry (id, workspace_id, occurred_at, actor_type, actor_id, action, subject_type,
          subject_id, note) values (gen_random_uuid(), ${w1}, now(), 'user', ${ZAID}, 'application.stage_changed',
          'application', ${idOf('Arjun Menon')}, ' ')`),
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'entry_note_check' });
  });
});

describe('Scenario: Preview, then confirm', () => {
  // SAFETY: mutation check: wrote ApplicationReceived.v1 to intake's outbox from chooseForInterview -> this test failed (outbox rows 2 more)
  it('moves both to interview, each with a Round 1 interview not scheduled yet, audited with the reason; nobody is contacted', async () => {
    const outboxBefore = await outboxRows();
    const result = await choose(ZAID, w1, seniorAi, ['Daniel Novak', 'Priya Nair']);
    expect(result.skipped).toEqual([]);
    expect(result.chosen.map((c) => c.applicationId)).toEqual([idOf('Daniel Novak'), idOf('Priya Nair')]);
    for (const name of ['Daniel Novak', 'Priya Nair']) {
      expect(await stageOf(name)).toBe('interview');
      const [interview, ...more] = await interviewsOf(name);
      expect(more).toEqual([]);
      expect(interview).toMatchObject({
        round: 1,
        status: 'to_schedule',
        interviewer: ZAID,
        competencies: [retrieval],
      });
      const [entry, ...others] = await auditsOf(name);
      expect(others).toEqual([]);
      expect({ ...entry, at: new Date(String(entry?.at)) }).toEqual({
        actor: ZAID,
        at: NOW,
        note: REASON,
        before: { stage: 'new' },
        // The candidate, so the reason can be erased with them (ADR-025).
        // SAFETY: mutation check: dropped `candidateId: personId` from intake's auditStageChanged -> this test failed
        after: { stage: 'interview', jobId: seniorAi, candidateId: expect.any(String), interviewId: interview?.id },
      });
    }
    // The Interviews page lists both as not scheduled yet.
    const listed = await as(ZAID, w1, (ctx) => interviews.listInterviews(ctx, 'ongoing'));
    expect(listed.filter((i) => i.jobId === seniorAi).map((i) => [i.applicationId, i.status])).toEqual(
      expect.arrayContaining([
        [idOf('Daniel Novak'), 'to_schedule'],
        [idOf('Priya Nair'), 'to_schedule'],
      ]),
    );
    expect(await outboxRows()).toBe(outboxBefore);
  });

  it('Scenario: Everyone else stays visible and unchanged', async () => {
    const listed = await as(ZAID, w1, (ctx) => intake.listApplicationsForJob(ctx, seniorAi));
    expect(listed).toHaveLength(5);
    expect(await stageOf('Omar Al Suwaidi')).toBe('new');
    expect(await stageOf('Maria Santos')).toBe('new');
    expect(await interviewsOf('Omar Al Suwaidi')).toEqual([]);
  });
});

describe('Scenario: Someone already chosen is not chosen twice', () => {
  // SAFETY: mutation check: removed `application.stage === 'interview' ||` from the skip -> this test failed (Daniel had 2 interviews)
  it('creates one interview, for the new person only', async () => {
    const result = await choose(ZAID, w1, seniorAi, ['Daniel Novak', 'Omar Al Suwaidi']);
    expect(result.skipped).toEqual([idOf('Daniel Novak')]);
    expect(result.chosen.map((c) => c.applicationId)).toEqual([idOf('Omar Al Suwaidi')]);
    expect(await interviewsOf('Daniel Novak')).toHaveLength(1);
    expect(await auditsOf('Daniel Novak')).toHaveLength(1);
    expect(await interviewsOf('Omar Al Suwaidi')).toHaveLength(1);
  });
});

describe('Scenario: An application from another job is refused', () => {
  // SAFETY: mutation check: replaced `application?.jobId !== job.jobId` with `!application` -> this test failed (resolved)
  it('"This candidate has not applied to this job", and nothing changes for anyone named', async () => {
    await expect(choose(ZAID, w1, seniorAi, ['Maria Santos', 'Sara on QA'])).rejects.toMatchObject({
      code: 'not_on_job',
      message: 'This candidate has not applied to this job',
    });
    expect(await stageOf('Maria Santos')).toBe('new');
    expect(await stageOf('Sara on QA')).toBe('new');
    expect(await interviewsOf('Maria Santos')).toEqual([]);
    expect(await auditsOf('Maria Santos')).toEqual([]);
  });
});

describe('Rollback', () => {
  it('when the interview insert fails, the stage, the interview and the audit entry all roll back', async () => {
    const failing = intakeWith({
      // Not a competency of the approved rubric: createInterview refuses after the stage has moved.
      createInterview: (ctx, input) =>
        interviews.createInterview(ctx, { ...input, competencyIds: ['0190d4a2-0000-7000-9000-00000000dead'] }),
    });
    await expect(choose(ZAID, w1, seniorAi, ['Maria Santos'], failing)).rejects.toMatchObject({
      code: 'competency_not_in_rubric',
    });
    expect(await stageOf('Maria Santos')).toBe('new');
    expect(await interviewsOf('Maria Santos')).toEqual([]);
    expect(await auditsOf('Maria Santos')).toEqual([]);
  });
});

describe('Scenario Outline: Only recruiters and admins on the job choose', () => {
  // Two layers refuse here: intake's own `interview.schedule` check, and createInterview's. Removing intake's alone
  // stays green in this test (createInterview refuses and the transaction rolls back); the unit test
  // (modules/intake/src/application/applications.test.ts) pins intake's check, mutation-checked.
  it.each([
    ["the job's hiring owner", FAISAL],
    ['an interviewer granted "Senior AI Engineer"', LINA],
  ])('%s is refused (403) and nothing changes', async (_who, userId) => {
    await expect(choose(userId, w1, seniorAi, ['Arjun Menon'])).rejects.toThrow(ForbiddenError);
    expect(await stageOf('Arjun Menon')).toBe('new');
    expect(await interviewsOf('Arjun Menon')).toEqual([]);
  });

  it('a recruiter in another workspace: the job is not found, and nothing changes', async () => {
    await expect(choose(ZAID, w2, seniorAi, ['Arjun Menon'])).rejects.toMatchObject({ code: 'job_not_found' });
    expect(await stageOf('Arjun Menon')).toBe('new');
  });
});

describe('Tenancy', () => {
  it("another workspace's application is not this job's, and RLS alone hides it with the repository filter removed", async () => {
    await expect(choose(ZAID, w1, seniorAi, ['Huda in W2'])).rejects.toMatchObject({ code: 'not_on_job' });
    expect(await stageOf('Huda in W2')).toBe('new');
    // W2 has an interview of its own, so the unfiltered read below has something to hide.
    const noGaps = intakeWith({
      createInterview: (ctx, input) => interviews.createInterview(ctx, { ...input, competencyIds: [] }),
    });
    await choose(AYESHA, w2, w2Job, ['Huda in W2'], noGaps);
    expect(await interviewsOf('Huda in W2')).toHaveLength(1);
    // SAFETY: mutation check: ran the select below with RLS disabled on interviews.interview (`alter table ... no force row level security; disable row level security`) -> this test failed (W2's interview came back)
    // No WHERE clause, as the app role in W1: only W1's applications and interviews come back.
    const seen = await withWorkspace(app, w1, async (tx) => ({
      applications: await tx.execute<{ id: string }>(sql`select id from intake.application`),
      interviews: await tx.execute<{ w: string }>(sql`select workspace_id as w from interviews.interview`),
    }));
    expect(seen.applications.map((r) => r.id)).not.toContain(idOf('Huda in W2'));
    expect(new Set(seen.interviews.map((r) => r.w))).toEqual(new Set([w1]));
  });
});

describe("Scenario: Round 1 comes from the job's plan (AIV-P2-095)", () => {
  it("plans the plan's round 1, with its name, format and competencies, when intake passes none", async () => {
    await as(ZAID, w1, (ctx) =>
      interviews.saveRoundPlan(ctx, seniorAi, [{ name: 'Phone screen', format: 'phone', competencyIds: [retrieval] }]),
    );
    const fromPlan = intakeWith({ createInterview: (ctx, input) => interviews.createInterview(ctx, input) });
    await choose(ZAID, w1, seniorAi, ['Maria Santos'], fromPlan);
    const [interview] = await interviewsOf('Maria Santos');
    expect(interview).toMatchObject({ round: 1, competencies: [retrieval] });
    const stored = interview && (await as(ZAID, w1, (ctx) => interviews.getInterview(ctx, interview.id)));
    expect(stored).toMatchObject({ roundName: 'Phone screen', roundFormat: 'phone' });
  });
});

// AIV-P1-023: moving new applications out of the Inbox, against the same real modules.
describe('Inbox bulk actions (moveFromInbox)', () => {
  beforeAll(async () => {
    for (const name of ['Fatima Al Hammadi', 'Tarek Mansour', 'Mark Reyes', 'Paolo Garcia']) {
      const { applicationId } = await as(AYESHA, w1, (ctx) =>
        intake.receiveApplication(ctx, {
          jobId: qa,
          person: {
            displayName: name,
            identifiers: [{ type: 'email', value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
            synthetic: true,
          },
          source: 'careers_page',
        }),
      );
      applications.set(name, applicationId);
    }
  });

  // SAFETY: mutation check: wrote ApplicationReceived.v1 to intake's outbox from moveFromInbox -> this test failed (outbox rows 2 more)
  it('Scenario: Assess fully after a preview: both move, audited with the member and time; nobody is contacted', async () => {
    const outboxBefore = await outboxRows();
    expect(await triage(ZAID, ['Fatima Al Hammadi', 'Tarek Mansour'], 'assessing')).toEqual({
      moved: [idOf('Fatima Al Hammadi'), idOf('Tarek Mansour')],
      skipped: [],
    });
    for (const name of ['Fatima Al Hammadi', 'Tarek Mansour']) {
      expect(await stageOf(name)).toBe('assessing');
      const audits = await auditsOf(name);
      expect(audits.map((a) => new Date(a.at).getTime())).toEqual([NOW.getTime()]);
      expect(audits).toMatchObject([
        {
          actor: ZAID,
          note: 'Assess fully, from the Inbox',
          before: { stage: 'new' },
          after: { stage: 'assessing', jobId: qa, interviewId: null },
        },
      ]);
    }
    expect(await outboxRows()).toBe(outboxBefore);
  });

  it('Scenario: Save for later, then Partial failure: one already moved is reported and left unchanged', async () => {
    expect(await triage(ZAID, ['Mark Reyes'], 'in_pool')).toEqual({ moved: [idOf('Mark Reyes')], skipped: [] });
    expect(await stageOf('Mark Reyes')).toBe('in_pool');
    expect(await triage(ZAID, ['Mark Reyes', 'Paolo Garcia'], 'assessing')).toEqual({
      moved: [idOf('Paolo Garcia')],
      skipped: [{ applicationId: idOf('Mark Reyes'), reason: 'moved' }],
    });
    expect(await stageOf('Mark Reyes')).toBe('in_pool');
    const audits = await auditsOf('Mark Reyes');
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).toContain('Saved for later, from the Inbox');
    expect(JSON.stringify(audits[0])).toContain(ZAID);
  });

  it('Scenario: Interviewers cannot run bulk actions: 403, and nothing changes', async () => {
    await expect(triage(LINA, ['Arjun Menon'], 'in_pool')).rejects.toThrow(ForbiddenError);
    await expect(triage(FAISAL, ['Arjun Menon'], 'in_pool')).rejects.toThrow(ForbiddenError);
    expect(await stageOf('Arjun Menon')).toBe('new');
  });

  it("Tenancy: another workspace's application is not found, and nothing changes", async () => {
    await expect(triage(ZAID, ['Daniel Novak', 'Huda in W2'], 'in_pool')).rejects.toMatchObject({
      code: 'application_not_found',
    });
    expect(await stageOf('Huda in W2')).not.toBe('in_pool');
  });
});

// AIV-P1-247 and AIV-P1-236 from the assistant: the choice's `via: connector` entry, its schedule in the same
// transaction before that entry, a clash rolling the whole choice back, and the read-only clash check. The MCP tools'
// own steps are in apps/web/src/features/mcp/services/interviews.test.ts.
/** A new applicant to Senior AI Engineer, for the assistant scenarios. */
const applicant = async (name: string) => {
  const { applicationId } = await as(AYESHA, w1, (ctx) =>
    intake.receiveApplication(ctx, {
      jobId: seniorAi,
      person: {
        displayName: name,
        identifiers: [{ type: 'email', value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
        synthetic: true,
      },
      source: 'careers_page',
    }),
  );
  applications.set(name, applicationId);
};
const interviewRows = async () =>
  Number((await admin.execute<{ n: string }>(sql`select count(*) as n from interviews.interview`))[0]?.n);

describe('From the assistant (AIV-P1-247, AIV-P1-236)', () => {
  const SLOT = new Date('2026-12-08T06:00:00.000Z');
  const CONNECTOR = {
    client: 'Claude',
    tool: 'choose_for_interview',
    confirmed: 'Confirmed in Credalent, prepared in Claude',
  };

  beforeAll(async () => {
    for (const name of ['Rana Malik', 'Karim Nasser', 'Anjali Iyer', 'Rana Khoury']) await applicant(name);
    // Lina's interview at 10:30 Gulf time on Tue 8 Dec: the clash the next checks meet.
    const { chosen } = await choose(ZAID, w1, seniorAi, ['Rana Malik']);
    await as(ZAID, w1, (ctx) =>
      interviews.scheduleInterview(ctx, {
        interviewId: chosen[0]?.interviewId ?? '',
        scheduledAt: new Date('2026-12-08T06:30:00.000Z'),
        interviewerUserId: LINA,
      }),
    );
  });

  // SAFETY: mutation check: checkSchedule's interview path called scheduleInterview -> this test failed (status moved)
  it("the read-only clash check reports Lina's other interview and writes nothing", async () => {
    // Rana Khoury's Round 1, chosen and still "Not scheduled yet": what schedule_interview previews.
    const { chosen } = await choose(ZAID, w1, seniorAi, ['Rana Khoury']);
    const interviewId = chosen[0]?.interviewId ?? '';
    const [rowsBefore, outboxBefore] = [await interviewRows(), await outboxRows()];
    const slot = { scheduledAt: SLOT, interviewerUserId: LINA };
    expect(await as(ZAID, w1, (ctx) => interviews.checkSchedule(ctx, { jobId: seniorAi }, slot))).toEqual({
      clashes: [{ interviewerUserId: LINA, clashAt: new Date('2026-12-08T06:30:00.000Z') }],
    });
    expect(await as(ZAID, w1, (ctx) => interviews.checkSchedule(ctx, { interviewId }, slot))).toEqual({
      clashes: [{ interviewerUserId: LINA, clashAt: new Date('2026-12-08T06:30:00.000Z') }],
    });
    expect(await interviewsOf('Rana Khoury')).toEqual([expect.objectContaining({ status: 'to_schedule' })]);
    const later = { scheduledAt: new Date('2026-12-08T10:00:00.000Z'), interviewerUserId: LINA };
    expect(await as(ZAID, w1, (ctx) => interviews.checkSchedule(ctx, { jobId: seniorAi }, later))).toEqual({
      clashes: [],
    });
    await expect(
      as(ZAID, w1, (ctx) =>
        interviews.checkSchedule(ctx, { jobId: seniorAi }, { scheduledAt: NOW, interviewerUserId: LINA }),
      ),
    ).rejects.toMatchObject({ code: 'time_in_past' });
    // Authorised first: a hiring owner granted the job may not schedule (403).
    await expect(
      as(FAISAL, w1, (ctx) => interviews.checkSchedule(ctx, { jobId: seniorAi }, slot)),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect([await interviewRows(), await outboxRows()]).toEqual([rowsBefore, outboxBefore]);
  });

  // SAFETY: mutation check: auditStageChanged dropped `connector` -> this test failed (no via on the entry)
  // SAFETY: mutation check: chooseForInterview ran alongside after its audit entries -> this test failed (not last)
  it('the choice is audited via the connector, last, after its interview is scheduled alongside', async () => {
    const at = new Date('2026-12-08T10:00:00.000Z');
    const { chosen } = await as(ZAID, w1, (ctx) =>
      intake.chooseForInterview(
        ctx,
        { jobId: seniorAi, applicationIds: [idOf('Karim Nasser')], reason: REASON },
        {
          connector: CONNECTOR,
          alongside: async ([made]) => {
            const result = await interviews.scheduleInterview(ctx, {
              interviewId: made?.interviewId ?? '',
              scheduledAt: at,
              interviewerUserId: LINA,
            });
            expect(result).toEqual({ status: 'scheduled' });
            // A write of the caller's own, as the tools' entries are: it must land before the stage entry.
            await createAudit(app, () => NOW).record(
              { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
              { action: 'connector.tool_called', subject: { type: 'interview', id: made?.interviewId ?? '' } },
            );
          },
        },
      ),
    );
    expect(await stageOf('Karim Nasser')).toBe('interview');
    expect(await interviewsOf('Karim Nasser')).toEqual([
      expect.objectContaining({ id: chosen[0]?.interviewId, status: 'scheduled', interviewer: LINA }),
    ]);
    const [entry] = await auditsOf('Karim Nasser');
    expect(entry).toMatchObject({
      actor: ZAID,
      // The person's own reason, then how it was confirmed (AIV-P1-548).
      note: `${REASON} · Confirmed in Credalent, prepared in Claude`,
      after: { stage: 'interview', via: 'connector', client: 'Claude', tool: 'choose_for_interview' },
    });
    // The stage entry is the transaction's last audit statement (AGENTS.md 3.6).
    const [last] = await admin.execute<{ action: string }>(
      sql`select action from audit.entry where workspace_id = ${w1} order by seq desc limit 1`,
    );
    expect(last?.action).toBe('application.stage_changed');
  });

  // SAFETY: mutation check: chooseForInterview swallowed what alongside threw -> this test failed (the choice stayed)
  it('a clash met alongside rolls the whole choice back: no stage, no interview, no entry', async () => {
    const outboxBefore = await outboxRows();
    await expect(
      as(ZAID, w1, (ctx) =>
        intake.chooseForInterview(
          ctx,
          { jobId: seniorAi, applicationIds: [idOf('Anjali Iyer')], reason: REASON },
          {
            connector: CONNECTOR,
            alongside: async ([made]) => {
              const result = await interviews.scheduleInterview(ctx, {
                interviewId: made?.interviewId ?? '',
                scheduledAt: SLOT,
                interviewerUserId: LINA,
              });
              if (result.status === 'clash') throw new Error('clash');
            },
          },
        ),
      ),
    ).rejects.toThrow('clash');
    expect(await stageOf('Anjali Iyer')).not.toBe('interview');
    expect(await interviewsOf('Anjali Iyer')).toEqual([]);
    expect(await auditsOf('Anjali Iyer')).toEqual([]);
    expect(await outboxRows()).toBe(outboxBefore);
  });
});

// AIV-P1-465: Remove from job and Restore, with the real intake, workspaces and audit modules. The pack and evidence
// request reads are ports here (apps/web/src/server/intake.ts wires the decisions and evidence contracts; their own
// suites cover listPacks and closeRequest), so this shows the stored removal, the check, the rollback and the refusals.
const removalOf = (name: string) =>
  admin.execute<{ stage: string; from: string | null; by: string | null; reason: string | null; note: string | null }>(
    sql`select stage, removed_from_stage as from, removed_by as by, removal_reason as reason, removal_note as note
      from intake.application where id = ${idOf(name)}`,
  );
describe('Remove from job and Restore (AIV-P1-465)', () => {
  const closed: string[] = [];
  let failClose = false;
  let remover: IntakeContract;
  const remove = (userId: string, names: string[], reason: 'wrong_cv' | 'not_suitable' | 'other', note?: string) =>
    as(userId, w1, (ctx) =>
      remover.removeFromJob(ctx, { applicationIds: names.map(idOf), reason, ...(note !== undefined && { note }) }),
    );
  const restore = (userId: string, names: string[]) =>
    as(userId, w1, (ctx) => remover.restoreToJob(ctx, { applicationIds: names.map(idOf) }));

  beforeAll(async () => {
    for (const name of ['Hala Saleh', 'Noura Al Ketbi', 'Imran Qureshi', 'Lukas Schmidt']) await applicant(name);
    const imran = (
      await admin.execute<{ person: string }>(
        sql`select person_id as person from intake.application where id = ${idOf('Imran Qureshi')}`,
      )
    )[0]?.person;
    remover = createIntake(
      workspaces,
      createCandidates(workspaces, () => NOW),
      jobs,
      displayNamesInWorkspace,
      createAudit(app, () => NOW),
      () => NOW,
      undefined,
      {
        packedCandidates: async () => new Set(imran ? [imran] : []),
        closeOpenRequest: async (_ctx, candidateId) => {
          if (failClose) throw new Error('close failed');
          closed.push(candidateId);
          return true;
        },
      },
    );
  });

  // SAFETY: mutation check: queued ApplicationReceived.v1 from removeFromJob -> this test failed (outbox rows 1 more)
  it('removes with its reason and the stage left, closes the request, audits last, and contacts nobody; Restore returns it', async () => {
    const outboxBefore = await outboxRows();
    expect(await remove(ZAID, ['Hala Saleh'], 'not_suitable')).toEqual({
      removed: [idOf('Hala Saleh')],
      requestsClosed: 1,
      skipped: [],
    });
    expect(await removalOf('Hala Saleh')).toEqual([
      { stage: 'removed', from: 'new', by: ZAID, reason: 'not_suitable', note: null },
    ]);
    expect(closed).toHaveLength(1);
    expect(await auditsOf('Hala Saleh')).toMatchObject([
      {
        actor: ZAID,
        note: 'not_suitable',
        before: { stage: 'new' },
        after: { stage: 'removed', jobId: seniorAi, removalReason: 'not_suitable' },
      },
    ]);
    expect(await outboxRows()).toBe(outboxBefore);

    expect(await restore(ZAID, ['Hala Saleh'])).toEqual({ restored: [idOf('Hala Saleh')], skipped: [] });
    expect(await removalOf('Hala Saleh')).toEqual([{ stage: 'new', from: null, by: null, reason: null, note: null }]);
    expect((await auditsOf('Hala Saleh'))[1]).toMatchObject({
      note: 'restored',
      before: { stage: 'removed' },
      after: { stage: 'new' },
    });
    expect(closed).toHaveLength(1);
  });

  it('"Other" stores its text; anyone in a decision pack or chosen for interview stays on the job', async () => {
    await choose(ZAID, w1, seniorAi, ['Lukas Schmidt']);
    expect(
      await remove(
        ZAID,
        ['Noura Al Ketbi', 'Imran Qureshi', 'Lukas Schmidt'],
        'other',
        'Uploaded to the wrong job by me',
      ),
    ).toEqual({
      removed: [idOf('Noura Al Ketbi')],
      requestsClosed: 1,
      skipped: [
        { applicationId: idOf('Imran Qureshi'), reason: 'pack' },
        { applicationId: idOf('Lukas Schmidt'), reason: 'chosen' },
      ],
    });
    expect(await removalOf('Noura Al Ketbi')).toMatchObject([
      { stage: 'removed', reason: 'other', note: 'Uploaded to the wrong job by me' },
    ]);
    expect(await stageOf('Imran Qureshi')).toBe('new');
    expect(await stageOf('Lukas Schmidt')).toBe('interview');
  });

  // SAFETY: mutation check: left application_removal_check out of migration 0015 -> this test failed (the update succeeded)
  it('the database refuses a removed application that does not say where it came from and why', async () => {
    await expect(
      withWorkspace(app, w1, (tx) =>
        tx.execute(sql`update intake.application set stage = 'removed' where id = ${idOf('Imran Qureshi')}`),
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'application_removal_check' });
  });

  it('a failure closing the request rolls the whole removal back: no stage, no entry', async () => {
    failClose = true;
    await expect(remove(ZAID, ['Hala Saleh'], 'wrong_cv')).rejects.toThrow('close failed');
    failClose = false;
    expect(await stageOf('Hala Saleh')).toBe('new');
    expect(await auditsOf('Hala Saleh')).toHaveLength(2);
  });

  it('Scenario Outline: only admins and recruiters on the job remove or restore; another workspace is not found', async () => {
    for (const userId of [FAISAL, LINA]) {
      await expect(remove(userId, ['Hala Saleh'], 'wrong_cv')).rejects.toThrow(ForbiddenError);
      await expect(restore(userId, ['Noura Al Ketbi'])).rejects.toThrow(ForbiddenError);
    }
    await expect(remove(ZAID, ['Huda in W2'], 'wrong_cv')).rejects.toMatchObject({ code: 'application_not_found' });
    expect(await stageOf('Hala Saleh')).toBe('new');
    expect(await stageOf('Noura Al Ketbi')).toBe('removed');
    expect(await stageOf('Huda in W2')).not.toBe('removed');
  });

  // As apps/web/src/server/intake.ts wires it: the real evidence module's open request, closed in the removal's
  // transaction and audited there, before the stage entry.
  it("with the real evidence module, Layla Haddad's open request closes with her removal, audited, in one transaction", async () => {
    const evidence = createEvidence(
      workspaces,
      createAudit(app, () => NOW),
      () => NOW,
      createCandidateJobResolver(jobs),
    );
    const real = createIntake(
      workspaces,
      createCandidates(workspaces, () => NOW),
      jobs,
      displayNamesInWorkspace,
      createAudit(app, () => NOW),
      () => NOW,
      undefined,
      {
        packedCandidates: async () => new Set(),
        closeOpenRequest: async (ctx, candidateId, jobId) => {
          const request = await evidence.getOpenRequest(ctx, candidateId, jobId);
          if (request) await evidence.closeRequest(ctx, request.id);
          return request !== null;
        },
      },
    );
    await applicant('Layla Haddad');
    const person =
      (
        await admin.execute<{ person: string }>(
          sql`select person_id as person from intake.application where id = ${idOf('Layla Haddad')}`,
        )
      )[0]?.person ?? '';
    const requestId = await as(ZAID, w1, async (ctx) => {
      await evidence.recordEvidence(ctx, {
        candidateId: person,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: NOW,
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: 'raised answer accuracy from 71% to 88%',
            excerptSpan: null,
            provenance: 'claim',
            strength: 'supporting',
            limit: 'A claim until a second source supports it.',
            competencies: [{ jobId: seniorAi, competencyId: retrieval, level: 4 }],
          },
        ],
        synthetic: true,
      });
      return (await evidence.createDraftRequest(ctx, { candidateId: person, jobId: seniorAi })).id;
    });
    expect(
      await as(ZAID, w1, (ctx) =>
        real.removeFromJob(ctx, { applicationIds: [idOf('Layla Haddad')], reason: 'wrong_cv' }),
      ),
    ).toMatchObject({ removed: [idOf('Layla Haddad')], requestsClosed: 1 });
    const [request] = await admin.execute<{ status: string }>(
      sql`select status from evidence.request where id = ${requestId}`,
    );
    expect(request?.status).toBe('closed');
    const actions = await admin.execute<{ action: string }>(sql`select action from audit.entry
      where workspace_id = ${w1} and (subject_id = ${requestId} or subject_id = ${idOf('Layla Haddad')}) order by seq`);
    // The stage entry is the last.
    expect(actions.map((a) => a.action).slice(-2)).toEqual(['evidence_request.closed', 'application.stage_changed']);
  });

  // The raw update carries no workspace filter: only row-level security stops it.
  // SAFETY: mutation check: disabled row level security on intake.application -> this test failed (1 row updated)
  it("RLS alone blocks writing another workspace's application, with no repository filter", async () => {
    const updated = await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update intake.application set stage = 'assessing' where id = ${idOf('Huda in W2')} returning id`),
    );
    expect(updated).toHaveLength(0);
  });
});

// AIV-P2-213: a choice with a time books the member first and then its interviewer (the assistant's choose_for_interview).
// Two members choosing each other, or a removal at the same moment, must not wait on each other.
describe('Scenario: A choice with a time holds everyone it books in one order', () => {
  let other: Db;
  beforeAll(() => {
    other = createDb(urlFor('aivera_app'), { max: 1 });
  });
  afterAll(() => other.$client.end());

  // SAFETY: mutation check: removed `...interviewerUserIds` from chooseForInterview's holdForBooking -> this test failed
  // (Zaid was held while the choice waited for Lina, whose holder could then wait for him: a deadlock)
  it('while Lina is held, Zaid’s choice waits holding nobody; then it books her', async () => {
    const { applicationId } = await as(AYESHA, w1, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId: seniorAi,
        person: {
          displayName: 'Layla Hassan',
          identifiers: [{ type: 'email', value: 'layla.hassan@example.com' }],
          synthetic: true,
        },
        source: 'careers_page',
      }),
    );
    let zaidFree: boolean | undefined;
    const late = await whileHeld(
      { admin, db: other, workspaceId: w1 },
      (tx) => holdInterviewer(tx, w1, LINA),
      () =>
        as(ZAID, w1, (ctx) =>
          intake.chooseForInterview(
            ctx,
            { jobId: seniorAi, applicationIds: [applicationId], reason: REASON },
            {
              interviewerUserIds: [LINA],
              alongside: async ([chosen]) => {
                await interviews.scheduleInterview(ctx, {
                  interviewId: chosen?.interviewId ?? '',
                  scheduledAt: new Date(NOW.getTime() + 86_400_000),
                  interviewerUserId: LINA,
                });
              },
            },
          ),
        ),
      async (tx) => {
        const key = `interviews.interviewer:${w1}:${ZAID}`;
        const [row] = await tx.execute<{ free: boolean }>(
          sql`select pg_try_advisory_xact_lock(hashtextextended(${key}, 0)) as free`,
        );
        zaidFree = row?.free;
      },
    );
    expect(zaidFree).toBe(true);
    expect(late).toMatchObject({ chosen: [{ applicationId }] });
    const booked = await admin.execute(
      sql`select interviewer_user_id as by, status from interviews.interview where application_id = ${applicationId}`,
    );
    expect([...booked]).toEqual([{ by: LINA, status: 'scheduled' }]);
  });
});
