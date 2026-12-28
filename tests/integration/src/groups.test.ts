import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, DbQueryError, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { PackError, type DecisionsContract } from '@credalent/decisions';
import { createDecisions } from '@credalent/decisions/composition';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, createEvidenceRecords } from '@credalent/evidence/composition';
import { IntakeError, type IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  applicationStages,
  createCandidateJobResolver,
  createIntake,
  findApplication,
} from '@credalent/intake/composition';
import type { InterviewsContract } from '@credalent/interviews';
import { createInterviews } from '@credalent/interviews/composition';
import { assertJobOpen, JobError, type JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import {
  ForbiddenError,
  SecondFactorRequiredError,
  WorkspaceError,
  type AssignableRole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { canSeeJobAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { receiveConfirmed } from './confirmedBatch.ts';
import { untilLockWait } from './lockWait.ts';

// AIV-P2-214 and AIV-P2-215 (ADR-029 point 11) against real PostgreSQL, connected as the non-owner aivera_app role:
// groups of people, clients and jobs, and a recruiter in a group reaching only that group's jobs, in the repository
// filter and in row-level security. Synthetic cast only (personas.md).
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [OMAR, LAYLA, RANA, HUDA, LINA, YARA, AYESHA] = [user(1), user(2), user(3), user(4), user(5), user(6), user(7)];
const NOW = new Date('2026-12-27T10:00:00Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let interviews: InterviewsContract;
let decisions: DecisionsContract;
let evidence: EvidenceContract;

/** Gulf Talent Partners, an agency with no owner yet: Omar its admin, two clients, four jobs. */
let gulf: string;
let falcon: string;
let dune: string;
let f1: string;
let f2: string;
let d1: string;
let own: string;
/** "Falcon Pay desk", led by Layla. */
let desk: string;
/** One interview and one decision pack on a Falcon Pay job and on the Dune Logistics job, as stored. */
let falconInterview: string;
let duneInterview: string;
let falconPack: string;
let dunePack: string;
/** The applicant on each of those jobs, and their open evidence request, as stored. */
let falconPerson: string;
let dunePerson: string;
let falconRequest: string;
let duneRequest: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>, secondFactor = true) =>
  workspaces.withWorkspace({ userId, secondFactor }, workspaceId, fn);
const addMember = (workspaceId: string, userId: string, role: AssignableRole) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );
/** A workspace still without an owner (ADR-029 point 10: one made before the owner role): its creator is an admin. */
const created = async (name: string, creatorUserId = OMAR) => {
  const { id } = await workspaces.createWorkspace({
    name,
    company: name,
    hiringFocus: 'several',
    synthetic: true,
    creatorUserId,
  });
  await admin.execute(sql`update workspaces.member set role = 'admin' where workspace_id = ${id} and role = 'owner'`);
  return id;
};
const newJob = (workspaceId: string, userId: string, title: string, clientId?: string) =>
  as(userId, workspaceId, (ctx) =>
    jobs.createJob(ctx, {
      title,
      jobType: 'ai_llm_engineering',
      description: `${title}, a synthetic job.`,
      synthetic: true,
      ...(clientId && { clientId }),
    }),
  ).then((job) => job.id);
const titles = (userId: string, workspaceId = gulf) =>
  as(userId, workspaceId, async (ctx) => (await jobs.listJobs(ctx)).map((j) => j.title).toSorted());
const audited = async (workspaceId: string, like: string) =>
  [
    ...(await admin.execute<{ action: string; actor: string; subject: string; after: unknown }>(
      sql`select action, actor_id as actor, subject_id as subject, after from audit.entry
        where workspace_id = ${workspaceId} and action like ${like} order by seq`,
    )),
  ].map((e) => ({ ...e }));
const count = async (table: string, workspaceId: string) =>
  (
    await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from workspaces.${sql.identifier(table)} where workspace_id = ${workspaceId}`,
    )
  )[0]?.n;
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error: unknown) =>
      error instanceof WorkspaceError
        ? error.code
        : error instanceof IntakeError
          ? `intake:${error.code}`
          : error instanceof PackError
            ? `pack:${error.code}`
            : error instanceof JobError
              ? `job:${error.code}`
              : error instanceof ForbiddenError
                ? '403'
                : `threw ${String(error)}`,
  );

/** Omar making a group named `name` in Gulf Talent Partners, as its refusal. */
const create = (name: string) =>
  refusal(as(OMAR, gulf, (ctx) => workspaces.createGroup(ctx, { name, leaderUserId: OMAR })));

const both = (ids: string[]) => ids.toSorted();
/** An evidence request's status as stored. */
const status = async (id: string) =>
  (await admin.execute<{ status: string }>(sql`select status from evidence.request where id = ${id}`))[0]?.status;

/** One synthetic applicant for a job, as "Add applicants" files it. */
const applicant = (jobId: string, name = 'Sami Haddad') => ({
  jobId,
  person: {
    displayName: name,
    identifiers: [{ type: 'email' as const, value: `${name.toLowerCase().replace(' ', '.')}@example.com` }],
    synthetic: true,
  },
  source: 'email' as const,
});

const ALL = ['Dune dispatcher', 'Falcon analyst', 'Falcon engineer', 'Office coordinator'];
const FALCON = ['Falcon analyst', 'Falcon engineer'];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  const audit = createAudit(app, () => NOW);
  // As the web app wires it: the job checks read the jobs module, made just below.
  workspaces = createWorkspaces(
    app,
    audit,
    () => NOW,
    async (ctx, jobId) => assertJobOpen(await jobs.getJob(ctx, jobId)),
    async (ctx) => (await jobs.listJobs(ctx)).map((job) => ({ jobId: job.id, clientId: job.clientId })),
  );
  jobs = createJobs(workspaces, audit, () => NOW);
  const candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
  });
  const assessment = createAssessment(workspaces, audit, jobs, () => NOW);
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW);
  decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  evidence = createEvidence(workspaces, audit, () => NOW, createCandidateJobResolver(jobs));
  interviews = createInterviews(
    workspaces,
    jobs,
    createApprovedRubricReads().approvedRubric,
    findApplication,
    () => NOW,
    { applicationStages },
  );

  gulf = await created('Gulf Talent Partners');
  for (const [userId, role] of [
    [LAYLA, 'recruiter'],
    [RANA, 'recruiter'],
    [HUDA, 'hiring_owner'],
    [LINA, 'interviewer'],
    [YARA, 'admin'],
  ] as const)
    await addMember(gulf, userId, role);
  await as(OMAR, gulf, (ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
  falcon = (await as(OMAR, gulf, (ctx) => workspaces.addClient(ctx, 'Falcon Pay'))).id;
  dune = (await as(OMAR, gulf, (ctx) => workspaces.addClient(ctx, 'Dune Logistics'))).id;
  f1 = await newJob(gulf, OMAR, 'Falcon engineer', falcon);
  f2 = await newJob(gulf, OMAR, 'Falcon analyst', falcon);
  d1 = await newJob(gulf, OMAR, 'Dune dispatcher', dune);
  own = await newJob(gulf, OMAR, 'Office coordinator');
  await as(OMAR, gulf, (ctx) => workspaces.grantJobAccess(ctx, { userId: HUDA, clientId: dune }));
  // A draft scoring guide on a job of each client, for "what waits for approval".
  for (const jobId of [f1, d1])
    await as(OMAR, gulf, (ctx) =>
      jobs.saveRubric(ctx, jobId, {
        successStatement: 'Ships reliable work.',
        competencies: [
          {
            name: 'Evaluation design',
            evidenceExpected: 'A repository or a document',
            weightPercent: 100,
            levelNeeded: 4,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      }),
    );
  // One applicant on a job of each client, then an interview with a picked time and a decision pack as stored.
  const tomorrow = new Date(NOW.getTime() + 86_400_000).toISOString();
  const seeded: string[] = [];
  for (const [jobId, name] of [
    [f1, 'Tarek Mansour'],
    [d1, 'Mariam Saleh'],
  ] as const) {
    const { personId, applicationId } = await as(OMAR, gulf, (ctx) =>
      receiveConfirmed(intake, ctx, {
        jobId,
        person: {
          displayName: name,
          identifiers: [{ type: 'email', value: `${name.toLowerCase().replace(' ', '.')}@example.com` }],
          synthetic: true,
        },
        source: 'email',
      }),
    );
    const [interviewId, packId, requestId] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await admin.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by, status,
        created_at)
      values (${requestId}, ${gulf}, ${personId}, ${jobId}, ${OMAR}, 'draft', ${NOW.toISOString()})`);
    await admin.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id,
        round, interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
      values (${interviewId}, ${gulf}, ${applicationId}, ${jobId}, ${personId}, 1, ${OMAR}, ${tomorrow}, 'scheduled',
        ${crypto.randomUUID()}, '{}', ${OMAR}, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into interviews.time_offers (id, interview_id, workspace_id, interviewer_user_id,
        times, token_hash, channel, offered_by, created_at, expires_at, picked_at)
      values (${crypto.randomUUID()}, ${interviewId}, ${gulf}, ${OMAR}, ${`{${tomorrow}}`}, ${(crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '')},
        'link', ${OMAR}, ${NOW.toISOString()}, ${tomorrow}, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into decisions.pack (id, workspace_id, job_id, rubric_version_id, name, prepared_by,
        prepared_at, status, synthetic)
      values (${packId}, ${gulf}, ${jobId}, ${crypto.randomUUID()}, 'Round 1 shortlist', ${OMAR},
        ${NOW.toISOString()}, 'ready', true)`);
    seeded.push(interviewId, packId, personId, requestId);
  }
  [
    falconInterview = '',
    falconPack = '',
    falconPerson = '',
    falconRequest = '',
    duneInterview = '',
    dunePack = '',
    dunePerson = '',
    duneRequest = '',
  ] = seeded;
}, 240_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Keep groups of people, clients and jobs (AIV-P2-214)', () => {
  it('Scenario: Make a group. The group, its leader and its client are stored and audited, with ids only', async () => {
    const before = { rana: await titles(RANA), huda: await titles(HUDA), omar: await titles(OMAR) };
    const group = await as(OMAR, gulf, (ctx) =>
      workspaces.createGroup(ctx, {
        name: ' Falcon Pay desk ',
        leaderUserId: LAYLA,
        memberUserIds: [OMAR],
        clientIds: [falcon],
      }),
    );
    desk = group.id;
    expect(group).toEqual({
      id: desk,
      name: 'Falcon Pay desk',
      leaderUserId: LAYLA,
      memberUserIds: expect.arrayContaining([LAYLA, OMAR]),
      clientIds: [falcon],
      jobIds: [],
    });
    expect(await as(OMAR, gulf, (ctx) => workspaces.listGroups(ctx))).toEqual([group]);
    expect(await audited(gulf, 'group.%')).toEqual([
      { action: 'group.created', actor: OMAR, subject: desk, after: { leaderUserId: LAYLA } },
      { action: 'group.member_added', actor: OMAR, subject: desk, after: { userId: OMAR } },
      { action: 'group.target_added', actor: OMAR, subject: desk, after: { clientId: falcon } },
    ]);
    // Nobody outside the group changes: the other recruiter, the hiring owner and the admin who is in it.
    expect({ rana: await titles(RANA), huda: await titles(HUDA), omar: await titles(OMAR) }).toEqual(before);
  });

  // SAFETY: mutation check: dropped the primary keys of work_group_client and work_group_job -> this test and the
  // next failed (Falcon Pay was in two groups; both admins' adds of one job were accepted)
  it('Scenario: One group per client and job. A client, or a job, already in a group is refused and stays', async () => {
    const other = await as(OMAR, gulf, (ctx) => workspaces.createGroup(ctx, { name: 'Dune desk', leaderUserId: RANA }));
    const add = (target: { clientId: string } | { jobId: string }) =>
      refusal(as(OMAR, gulf, (ctx) => workspaces.addGroupTarget(ctx, other.id, target)));
    expect(await add({ clientId: falcon })).toBe('group_target_taken');
    // In an agency a job follows its client's group: a job is never put in a group by itself.
    expect(await add({ jobId: f1 })).toBe('group_clients_only');
    const groups = await as(OMAR, gulf, (ctx) => workspaces.listGroups(ctx));
    expect(groups.find((g) => g.id === desk)?.clientIds).toEqual([falcon]);
    expect(groups.find((g) => g.id === other.id)).toMatchObject({ clientIds: [], jobIds: [] });
    await as(OMAR, gulf, (ctx) => workspaces.deleteGroup(ctx, other.id));
  });

  it('an in-house job is in one group at most, also when two admins add it at once', async () => {
    const house = await created('Falcon Pay in-house');
    await addMember(house, YARA, 'admin');
    const job = await newJob(house, OMAR, 'Platform engineer');
    const [a, b] = await Promise.all(
      ['North', 'South'].map((name) =>
        as(OMAR, house, (ctx) => workspaces.createGroup(ctx, { name, leaderUserId: OMAR })),
      ),
    );
    const results = await Promise.all(
      [
        [OMAR, a],
        [YARA, b],
      ].map(([userId, group]) =>
        refusal(
          as(userId as string, house, (ctx) =>
            workspaces.addGroupTarget(ctx, (group as { id: string }).id, { jobId: job }),
          ),
        ),
      ),
    );
    expect(results.toSorted()).toEqual(['done', 'group_target_taken']);
    expect(await count('work_group_job', house)).toBe(1);
    // An in-house group takes no client.
    expect(
      await refusal(as(OMAR, house, (ctx) => workspaces.addGroupTarget(ctx, a?.id ?? '', { clientId: falcon }))),
    ).toBe('not_agency');
  });

  describe('Scenario Outline: Refused', () => {
    // SAFETY: mutation check: `authorize(ctx, 'job.list')` in place of 'group.manage' and 'group.view', with the role
    // re-check after the members lock removed -> this test failed for all three roles (each changed the group)
    it.each([
      ['a recruiter', LAYLA],
      ['an interviewer', LINA],
      ['a hiring owner', HUDA],
    ])('%s cannot create, change or delete a group', async (_who, userId) => {
      const tries: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
        (ctx: WorkspaceContext) => workspaces.createGroup(ctx, { name: 'Mine', leaderUserId: userId }),
        (ctx: WorkspaceContext) => workspaces.renameGroup(ctx, desk, 'Taken over'),
        (ctx: WorkspaceContext) => workspaces.setGroupLeader(ctx, desk, OMAR),
        // Huda: a group's leader, whom Layla is here, adds recruiters and interviewers only (AIV-P2-216).
        (ctx: WorkspaceContext) => workspaces.addGroupMember(ctx, desk, HUDA),
        (ctx: WorkspaceContext) => workspaces.removeGroupMember(ctx, desk, OMAR),
        (ctx: WorkspaceContext) => workspaces.addGroupTarget(ctx, desk, { clientId: dune }),
        (ctx: WorkspaceContext) => workspaces.removeGroupTarget(ctx, desk, { clientId: falcon }),
        (ctx: WorkspaceContext) => workspaces.deleteGroup(ctx, desk),
        (ctx: WorkspaceContext) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: 'work' }),
        (ctx: WorkspaceContext) => workspaces.listJobChoices(ctx, LAYLA),
      ];
      for (const attempt of tries) expect(await refusal(as(userId, gulf, attempt))).toBe('403');
      const [group] = await as(OMAR, gulf, (ctx) => workspaces.listGroups(ctx));
      expect(group).toMatchObject({ name: 'Falcon Pay desk', leaderUserId: LAYLA, clientIds: [falcon] });
      expect(await count('recruiter_job', gulf)).toBe(0);
    });

    it('an admin cannot add a member or a client of another workspace', async () => {
      const elsewhere = await created('Dune Logistics in-house', AYESHA);
      await as(AYESHA, elsewhere, (ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
      const theirs = (await as(AYESHA, elsewhere, (ctx) => workspaces.addClient(ctx, 'Their client'))).id;
      expect(await refusal(as(OMAR, gulf, (ctx) => workspaces.addGroupMember(ctx, desk, AYESHA)))).toBe('not_found');
      expect(await refusal(as(OMAR, gulf, (ctx) => workspaces.addGroupTarget(ctx, desk, { clientId: theirs })))).toBe(
        'client_not_found',
      );
      // The keys refuse it too, with the use case's checks out of the way.
      // SAFETY: mutation check: dropped work_group_member's key to workspaces.member -> this test failed (the first
      // insert was accepted)
      for (const insert of [
        sql`insert into workspaces.work_group_member (workspace_id, group_id, user_id) values (${gulf}, ${desk}, ${AYESHA})`,
        sql`insert into workspaces.work_group_client (workspace_id, group_id, client_id) values (${gulf}, ${desk}, ${theirs})`,
        sql`insert into workspaces.work_group_client (workspace_id, group_id, client_id) values (${elsewhere}, ${desk}, ${theirs})`,
        sql`insert into workspaces.recruiter_job (workspace_id, user_id, job_id, choice, set_by) values (${gulf}, ${AYESHA}, ${d1}, 'work', ${OMAR})`,
      ])
        await expect(admin.execute(insert)).rejects.toBeInstanceOf(DbQueryError);
    });

    it('an admin cannot make a non-member of the group its leader, nor remove the leader', async () => {
      expect(await refusal(as(OMAR, gulf, (ctx) => workspaces.setGroupLeader(ctx, desk, RANA)))).toBe('group_leader');
      expect(await refusal(as(OMAR, gulf, (ctx) => workspaces.removeGroupMember(ctx, desk, LAYLA)))).toBe(
        'group_leader',
      );
      expect((await as(OMAR, gulf, (ctx) => workspaces.listGroups(ctx)))[0]?.leaderUserId).toBe(LAYLA);
    });

    it('a name already used, in any case, or an empty one is refused', async () => {
      expect(await create('falcon pay DESK')).toBe('group_exists');
      expect(await create('  ')).toBe('group_name');
    });

    // SAFETY: mutation check: adminOnly() false for group.manage -> this test failed (the group was renamed)
    it('an admin session without a second factor is refused', async () => {
      await expect(
        as(OMAR, gulf, (ctx) => workspaces.renameGroup(ctx, desk, 'No second factor'), false),
      ).rejects.toBeInstanceOf(SecondFactorRequiredError);
    });
  });

  // The tenancy suite discovers the five tables and proves the same for each of them (tenancy.test.ts).
  // SAFETY: mutation check: each of the five tables' tenant policy replaced by USING (true) -> this test failed
  // (Gulf Talent Partners' groups were returned in the other workspace). `work_group_job` and `recruiter_job` hold no
  // row here: their policies are proven by the tenancy suite, which seeds both.
  it("Scenario: Row-level security alone isolates groups. Another workspace's groups are not returned", async () => {
    const other = await created('Northwind Talent', AYESHA);
    for (const table of ['work_group', 'work_group_member', 'work_group_client', 'recruiter_job', 'work_group_job']) {
      const from = sql`workspaces.${sql.identifier(table)}`;
      expect((await admin.execute(sql`select 1 from ${from} where workspace_id = ${gulf}`)).length, table).toBe(
        table === 'recruiter_job' || table === 'work_group_job' ? 0 : 1 + Number(table === 'work_group_member'),
      );
      // No WHERE clause: the repository's filter is not there, only the policy.
      const seen = await as(AYESHA, other, ({ tx }) => tx.execute(sql`select workspace_id from ${from}`));
      expect([...seen], table).toEqual([]);
    }
  });

  it('removing a person from the workspace takes them out of their groups and drops their choices', async () => {
    await as(OMAR, gulf, (ctx) => workspaces.addGroupMember(ctx, desk, RANA));
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: RANA, jobId: d1, choice: 'look' }));
    await as(OMAR, gulf, (ctx) => workspaces.removeMember(ctx, RANA));
    expect((await as(OMAR, gulf, (ctx) => workspaces.listGroups(ctx)))[0]?.memberUserIds).not.toContain(RANA);
    expect(await count('recruiter_job', gulf)).toBe(0);
    const [last] = (await audited(gulf, '%')).slice(-1);
    expect(last).toMatchObject({ action: 'member.removed', subject: RANA });
    await withWorkspace(app, gulf, (tx) =>
      tx.execute(sql`update workspaces.member set status = 'active' where user_id = ${RANA}`),
    );
  });
});

describe("Feature: A recruiter in a group reaches only that group's jobs (AIV-P2-215)", () => {
  // SAFETY: mutation check: `store.setJobScope(null)` for every member in withWorkspace, with `reach` left off the
  // context -> this test failed (Layla listed all four jobs)
  it('Scenario: Narrowed, and unchanged for others', async () => {
    expect(await titles(LAYLA)).toEqual(FALCON);
    // A recruiter in no group, the admin who is in the group, and the hiring owner with her grant.
    expect(await titles(RANA)).toEqual(ALL);
    expect(await titles(OMAR)).toEqual(ALL);
    expect(await titles(HUDA)).toEqual(['Dune dispatcher']);
    await as(LAYLA, gulf, async (ctx) => {
      expect((await jobs.listJobsForDesk(ctx)).map((j) => j.title).toSorted()).toEqual(FALCON);
      expect((await workspaces.listClients(ctx)).map((c) => c.name)).toEqual(['Falcon Pay']);
      // Interviews, picked times and decision packs across jobs: Falcon Pay's only.
      expect((await interviews.listInterviews(ctx, 'ongoing')).map((i) => i.id)).toEqual([falconInterview]);
      expect((await interviews.listTimeOffers(ctx)).map((o) => o.interviewId)).toEqual([falconInterview]);
      expect((await decisions.listWorkspacePacks(ctx)).map((p) => p.id)).toEqual([falconPack]);
      expect([...(await intake.listApplicationsForJobs(ctx, [f1, d1])).keys()]).toEqual([f1]);
      expect((await jobs.listRubricsToApprove(ctx)).map((r) => r.jobId)).toEqual([f1]);
      expect(await intake.jobChannels(ctx, f1)).toEqual({ on: [], capReached: false });
    });
    await as(RANA, gulf, async (ctx) => {
      expect(both((await interviews.listInterviews(ctx, 'ongoing')).map((i) => i.id))).toEqual(
        both([falconInterview, duneInterview]),
      );
      expect(both((await interviews.listTimeOffers(ctx)).map((o) => o.interviewId))).toEqual(
        both([falconInterview, duneInterview]),
      );
      expect(both((await decisions.listWorkspacePacks(ctx)).map((p) => p.id))).toEqual(both([falconPack, dunePack]));
      expect(both((await jobs.listRubricsToApprove(ctx)).map((r) => r.jobId))).toEqual(both([f1, d1]));
    });
  });

  // SAFETY: mutation check: removed the `ctx.reach` branch from authorize, with the job_scope policy and the
  // repository's jobInScope left in place -> this test failed (a job action naming the Dune job was allowed)
  it('Scenario Outline: Refused by URL and by action. A Dune Logistics job by its id', async () => {
    await as(LAYLA, gulf, async (ctx) => {
      expect(await jobs.getJob(ctx, d1)).toBeNull();
      expect(await jobs.getJobHeader(ctx, d1)).toBeNull();
      expect(await jobs.listRubricVersions(ctx, d1)).toBeNull();
      expect(await jobs.listRubricVersions(ctx, f1)).toHaveLength(1);
      expect(await interviews.getRoundPlan(ctx, d1)).toBeNull();
      // An interview and its scorecard by id.
      expect(await interviews.getInterview(ctx, duneInterview)).toBeNull();
      expect(await interviews.getScorecard(ctx, duneInterview)).toBeNull();
      expect((await interviews.getInterview(ctx, falconInterview))?.id).toBe(falconInterview);
      // A decision pack by id.
      expect(await decisions.getPack(ctx, dunePack)).toBeNull();
      expect((await decisions.getPack(ctx, falconPack))?.id).toBe(falconPack);
      expect([...(await jobs.jobsFor(ctx, 'job.view', [d1, own, f1])).keys()]).toEqual([f1]);
    });
    const details = { title: 'Taken', description: 'x', location: null };
    const tries: [string, (ctx: WorkspaceContext) => Promise<unknown>][] = [
      ['job:not_found', (ctx) => jobs.updateJobDetails(ctx, d1, details)],
      ['job:not_found', (ctx) => jobs.changeStage(ctx, d1, 'collecting_evidence')],
      ['job:not_found', (ctx) => jobs.closeJob(ctx, d1, 'Not ours')],
      ['intake:job_not_found', (ctx) => intake.listApplicationsForJob(ctx, d1)],
      ['intake:job_not_found', (ctx) => intake.jobChannels(ctx, d1)],
      ['pack:job_not_found', (ctx) => decisions.listPacks(ctx, d1)],
      // A job action that names the job outright, as a forged request would.
      ['403', (ctx) => workspaces.authorize(ctx, 'ranking.export', { jobId: d1, clientId: dune })],
      ['403', (ctx) => workspaces.authorize(ctx, 'candidate.create', { jobId: d1, clientId: dune })],
    ];
    for (const [expected, attempt] of tries) {
      const got = await refusal(as(LAYLA, gulf, attempt));
      expect(got.startsWith(expected), `${attempt.toString()} -> ${got}`).toBe(true);
      expect(got).not.toBe('done');
    }
    expect((await as(OMAR, gulf, (ctx) => jobs.getJob(ctx, d1)))?.title).toBe('Dune dispatcher');
  });

  // SAFETY: mutation check: removed the lookJobIds line from authorize -> this test failed (the title was changed)
  it('Scenario: Can look is read only', async () => {
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: 'look' }));
    await as(LAYLA, gulf, async (ctx) => {
      expect((await jobs.getJob(ctx, d1))?.title).toBe('Dune dispatcher');
      expect(await jobs.listRubricsToApprove(ctx)).not.toContainEqual(expect.objectContaining({ jobId: d1 }));
    });
    const details = { title: 'Changed by a looker', description: 'x', location: null };
    expect(await refusal(as(LAYLA, gulf, (ctx) => jobs.updateJobDetails(ctx, d1, details)))).toBe('403');
    expect(await refusal(as(LAYLA, gulf, (ctx) => jobs.closeJob(ctx, d1, 'Not ours')))).toBe('403');
    expect((await as(OMAR, gulf, (ctx) => jobs.getJob(ctx, d1)))?.title).toBe('Dune dispatcher');
    // Writes that reach the job through a workspace action: adding a CV, and turning a channel on.
    expect(await refusal(as(LAYLA, gulf, (ctx) => receiveConfirmed(intake, ctx, applicant(d1))))).toBe('403');
    expect(
      await refusal(
        as(LAYLA, gulf, (ctx) =>
          intake.setChannel(ctx, {
            jobId: d1,
            channel: 'api',
            enabled: true,
            rightToProcessConfirmed: true,
            wordingKey: 'channels.rightToProcess.v1',
          }),
        ),
      ),
    ).toBe('403');
    expect((await as(OMAR, gulf, (ctx) => intake.listApplicationsForJob(ctx, d1))).length).toBe(1);
    expect(await audited(gulf, 'job_access.choice_set')).toContainEqual({
      action: 'job_access.choice_set',
      actor: OMAR,
      subject: LAYLA,
      after: { jobId: d1, choice: 'look' },
    });
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: null }));
    expect(await titles(LAYLA)).toEqual(FALCON);
  });

  // SAFETY: mutation check: dropped `!reach.hiddenJobIds.includes(jobId)` from reachCovers and the hidden-ids clause
  // from the job_scope policy and jobInScope -> this test and "The database refuses too" failed (Layla still read
  // the job through its client)
  it('Scenario: Changes apply at once. "Not on it" hides a job on the next request, even through the client', async () => {
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f2, choice: 'hidden' }));
    expect(await titles(LAYLA)).toEqual(['Falcon engineer']);
    expect(await as(LAYLA, gulf, (ctx) => jobs.getJob(ctx, f2))).toBeNull();
    expect(
      await refusal(as(LAYLA, gulf, (ctx) => workspaces.authorize(ctx, 'job.view', { jobId: f2, clientId: falcon }))),
    ).toBe('403');
    expect(
      await withWorkspace(app, gulf, (tx) => canSeeJobAsSystem(tx, gulf, LAYLA, { jobId: f2, clientId: falcon })),
    ).toBe(false);
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f2, choice: null }));
    expect(await titles(LAYLA)).toEqual(FALCON);
    // A job outside the group, given by an admin.
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: own, choice: 'work' }));
    expect(await titles(LAYLA)).toEqual([...FALCON, 'Office coordinator']);
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: own, choice: null }));
  });

  // SAFETY: mutation check: `reachesJob` returning at once for everyone -> this test failed (Layla listed the Dune
  // job's invitations)
  it("a job's invitations and its interviewers follow the same reach", async () => {
    const invite = { jobId: d1, role: 'hiring_owner' as const, email: 'huda.client@example.com', name: 'Huda Client' };
    const reason = 'Synthetic reason for the invitation';
    expect(await refusal(as(LAYLA, gulf, (ctx) => workspaces.listJobInvitations(ctx, d1)))).toBe('403');
    expect(await refusal(as(LAYLA, gulf, (ctx) => workspaces.inviteToJob(ctx, { ...invite, reason })))).toBe('403');
    expect(
      await refusal(as(LAYLA, gulf, (ctx) => workspaces.listJobInterviewers(ctx, { jobId: d1, clientId: dune }))),
    ).toBe('403');
    expect(await as(LAYLA, gulf, (ctx) => workspaces.listJobInvitations(ctx, f1))).toEqual([]);
    // Who may interview: Layla on her group's job only, and not where she only looks; the others as before.
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: own, choice: 'look' }));
    const may = await as(OMAR, gulf, (ctx) => workspaces.whoMayInterview(ctx));
    const [onFalcon, onDune, onOwn] = [
      { jobId: f1, clientId: falcon },
      { jobId: d1, clientId: dune },
      { jobId: own, clientId: null },
    ];
    expect([may(LAYLA, onFalcon), may(LAYLA, onDune), may(LAYLA, onOwn)]).toEqual([true, false, false]);
    expect([may(RANA, onDune), may(OMAR, onDune), may(HUDA, onDune), may(HUDA, onFalcon)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(may(AYESHA, onFalcon)).toBe(false);
    const { members } = await as(OMAR, gulf, (ctx) => workspaces.listJobInterviewers(ctx, onDune));
    expect(members.map((m) => m.userId)).not.toContain(LAYLA);
    expect(members.map((m) => m.userId)).toEqual(expect.arrayContaining([OMAR, RANA, HUDA, YARA]));
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: own, choice: null }));
  });

  // An action on candidate data names a job she works on, or is refused (ADR-029, "Settled while building groups",
  // point 4): with no job, the candidate could be on a job outside her groups.
  // SAFETY: mutation check: `refused` false for every workspace action in authorize -> this test failed (each action
  // was allowed with no job named)
  it('candidate data with no job named is refused for a recruiter in a group, and unchanged for others', async () => {
    for (const action of ['candidate.create', 'candidate.archive', 'evidence_request.view', 'insights.view'] as const) {
      expect(await refusal(as(LAYLA, gulf, (ctx) => workspaces.authorize(ctx, action))), action).toBe('403');
      expect(await refusal(as(RANA, gulf, (ctx) => workspaces.authorize(ctx, action))), action).toBe('done');
    }
    // On a job she works on she adds a CV; on one she cannot see she does not (AIV-P2-219).
    expect(await refusal(as(LAYLA, gulf, (ctx) => receiveConfirmed(intake, ctx, applicant(f1))))).toBe('done');
    expect(await refusal(as(LAYLA, gulf, (ctx) => receiveConfirmed(intake, ctx, applicant(d1))))).toBe(
      'intake:job_not_found',
    );
    expect(await refusal(as(RANA, gulf, (ctx) => receiveConfirmed(intake, ctx, applicant(d1, 'Noor Aziz'))))).toBe(
      'done',
    );
  });

  // SAFETY: mutation check: `reachOf` returning null for everyone in the evidence requests use cases -> this test
  // failed (Layla was refused her own job's requests, where the bare action is refused for her)
  // SAFETY: mutation check: `seen` left as every job id asked in openRequestsOf, with its per-job check removed, and
  // closeRequest checking any job she sees in place of the stored request's -> this test failed (the Dune job's
  // requests were listed for her)
  // SAFETY: mutation check: the job filter dropped from listUndeliveredRequests -> this test failed (the Dune
  // request's failed email was listed for her)
  // SAFETY: mutation check: `!ctx.reach` dropped from authorizeCandidates (cvParse.ts) -> this test failed (her own
  // job's CV statuses were refused)
  it('evidence requests and CV statuses follow the jobs she sees, so she can close her own job', async () => {
    await as(LAYLA, gulf, async (ctx) => {
      expect([...(await evidence.listOpenRequestsForJobs(ctx, [f1, d1])).keys()]).toEqual([f1]);
      expect((await evidence.listOpenRequests(ctx, f1)).map((r) => r.id)).toEqual([falconRequest]);
      expect(await evidence.listOpenRequests(ctx, d1)).toEqual([]);
      expect(await evidence.listUndeliveredRequests(ctx)).toEqual([]);
      expect((await evidence.getOpenRequest(ctx, falconPerson, f1))?.id).toBe(falconRequest);
      // The id asked in capitals, as an address may spell it.
      expect((await evidence.listOpenRequests(ctx, f1.toUpperCase())).map((r) => r.id)).toEqual([falconRequest]);
      expect(await evidence.listCvStatuses(ctx, f1, [falconPerson])).toHaveLength(1);
    });
    expect(
      [...(await as(RANA, gulf, (ctx) => evidence.listOpenRequestsForJobs(ctx, [f1, d1]))).keys()].toSorted(),
    ).toEqual(both([f1, d1]));
    // Both requests sent, their emails not delivered: she is told of her own job's only, and of none she only looks at.
    await admin.execute(sql`update evidence.request set status = 'sent', sent_at = ${NOW.toISOString()},
        message = 'Synthetic message', delivery_failed_at = ${NOW.toISOString()}, delivery_failure = 'bounced'
      where id in (${falconRequest}, ${duneRequest})`);
    const undelivered = (userId: string) =>
      as(userId, gulf, async (ctx) => (await evidence.listUndeliveredRequests(ctx)).map((r) => r.requestId).toSorted());
    expect(await undelivered(LAYLA)).toEqual([falconRequest]);
    expect(await undelivered(RANA)).toEqual(both([falconRequest, duneRequest]));
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f1, choice: 'look' }));
    expect(await undelivered(LAYLA)).toEqual([]);
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f1, choice: null }));
    const tries: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
      (ctx) => evidence.closeRequest(ctx, duneRequest),
      (ctx) => evidence.closeRequest(ctx, crypto.randomUUID()),
      (ctx) => evidence.getOpenRequest(ctx, dunePerson, d1),
      (ctx) => evidence.listCvStatuses(ctx, d1, [dunePerson]),
      (ctx) => evidence.listCvStatuses(ctx, f1, [dunePerson]),
    ];
    for (const attempt of tries) expect(await refusal(as(LAYLA, gulf, attempt)), attempt.toString()).toBe('403');
    // What closing her own job does to its open requests (the web action's steps), as Layla.
    await as(LAYLA, gulf, async (ctx) => {
      for (const { id } of await evidence.listOpenRequests(ctx, f1)) await evidence.closeRequest(ctx, id);
    });
    expect([await status(falconRequest), await status(duneRequest)]).toEqual(['closed', 'sent']);
  });

  // SAFETY: mutation check: `ofJobs` dropped from listClients -> this test failed (the given job's client was not listed)
  it('lists the client of a job an admin gave her, without making that client hers to add jobs for', async () => {
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: 'work' }));
    expect((await as(LAYLA, gulf, (ctx) => workspaces.listClients(ctx))).map((c) => c.name).toSorted()).toEqual([
      'Dune Logistics',
      'Falcon Pay',
    ]);
    expect(await refusal(newJob(gulf, LAYLA, 'Dune planner', dune))).toBe('403');
    expect(await refusal(as(LAYLA, gulf, (ctx) => workspaces.renameClient(ctx, dune, 'Dune')))).toBe(
      'client_not_found',
    );
    expect(await refusal(as(LAYLA, gulf, (ctx) => workspaces.listJobGrants(ctx)))).toBe('403');
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: null }));
    expect((await as(LAYLA, gulf, (ctx) => workspaces.listClients(ctx))).map((c) => c.name)).toEqual(['Falcon Pay']);
  });

  it('a choice is for an active recruiter only, and does nothing for one in no group', async () => {
    const set = (userId: string) =>
      refusal(as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId, jobId: d1, choice: 'hidden' })));
    expect(await set(HUDA)).toBe('choice_role');
    expect(await set(YARA)).toBe('choice_role');
    expect(await set(AYESHA)).toBe('not_found');
    expect(await set(RANA)).toBe('done');
    expect(await titles(RANA)).toEqual(ALL);
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: RANA, jobId: d1, choice: null }));
  });

  it('Scenario: Owner and admins are never narrowed, with no owner and with one', async () => {
    // Gulf Talent Partners has no owner yet: Omar, an admin in the group, sees every job.
    expect(await titles(OMAR)).toEqual(ALL);
    const owned = await created('Owned agency', AYESHA);
    await admin.execute(sql`update workspaces.member set role = 'owner' where workspace_id = ${owned}`);
    await addMember(owned, LAYLA, 'recruiter');
    const [a, b] = [await newJob(owned, AYESHA, 'Job A'), await newJob(owned, AYESHA, 'Job B')];
    await as(AYESHA, owned, (ctx) =>
      workspaces.createGroup(ctx, { name: 'A team', leaderUserId: AYESHA, memberUserIds: [LAYLA], jobIds: [a] }),
    );
    expect(await titles(AYESHA, owned)).toEqual(['Job A', 'Job B']);
    expect(await titles(LAYLA, owned)).toEqual(['Job A']);
    expect(await as(LAYLA, owned, (ctx) => jobs.getJob(ctx, b))).toBeNull();
  });

  // SAFETY: mutation check: ALTER POLICY job_scope ON jobs.job USING (true) WITH CHECK (true) -> this test failed
  // (the unfiltered read as Layla returned every job)
  it('Scenario: The database refuses too. With no repository filter, a read as Layla returns no Dune Logistics job', async () => {
    const unfiltered = (userId: string) =>
      as(userId, gulf, async ({ tx }) =>
        [...(await tx.execute<{ title: string }>(sql`select title from jobs.job order by title`))].map((r) => r.title),
      );
    expect(await unfiltered(LAYLA)).toEqual(FALCON);
    expect(await unfiltered(RANA)).toEqual(ALL);
    // The rubric tables follow the job's policy.
    const versions = await as(LAYLA, gulf, ({ tx }) =>
      tx.execute(sql`select 1 from jobs.rubric_version where job_id = ${d1}`),
    );
    expect([...versions]).toEqual([]);
    // "Not on it" in the database too.
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f2, choice: 'hidden' }));
    expect(await unfiltered(LAYLA)).toEqual(['Falcon engineer']);
    await as(OMAR, gulf, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: f2, choice: null }));
    // A write outside the scope reaches no row.
    await expect(
      as(LAYLA, gulf, ({ tx }) => tx.execute(sql`update jobs.job set title = 'Taken' where id = ${d1} returning id`)),
    ).resolves.toHaveLength(0);
  });

  // The other layer alone: with the policy opened, the repository's own filter still narrows every jobs read.
  // SAFETY: mutation check: jobInScope made a no-op in the repository's jobWhere (the policy is opened by this test)
  // -> this test failed (Layla listed every job)
  it('with row-level security opened, the repository filter alone still returns no Dune Logistics job', async () => {
    const [policy] = await admin.execute<{ qual: string; check: string }>(
      sql`select qual, with_check as check from pg_policies where schemaname = 'jobs' and tablename = 'job' and policyname = 'job_scope'`,
    );
    if (!policy) throw new Error('jobs.job has no job_scope policy');
    await admin.execute(sql`alter policy job_scope on jobs.job using (true) with check (true)`);
    try {
      expect(await titles(LAYLA)).toEqual(FALCON);
      expect(await as(LAYLA, gulf, (ctx) => jobs.getJob(ctx, d1))).toBeNull();
    } finally {
      await admin.execute(
        sql`alter policy job_scope on jobs.job using (${sql.raw(policy.qual)}) with check (${sql.raw(policy.check)})`,
      );
    }
    expect(await titles(LAYLA)).toEqual(FALCON);
  });

  it('a recruiter in a group who adds a job keeps it; a client outside their groups is refused', async () => {
    const forFalcon = await newJob(gulf, LAYLA, 'Falcon designer', falcon);
    const ownJob = await newJob(gulf, LAYLA, 'Desk assistant');
    expect(await refusal(newJob(gulf, LAYLA, 'Dune planner', dune))).toBe('job:client_not_found');
    expect(await refusal(as(LAYLA, gulf, (ctx) => workspaces.addClient(ctx, 'A new client')))).toBe('403');
    expect(await titles(LAYLA)).toEqual(['Desk assistant', 'Falcon analyst', 'Falcon designer', 'Falcon engineer']);
    // The job with no client is hers by a "Works on it" row she did not need an admin for, audited before the job's entry.
    expect(await as(OMAR, gulf, (ctx) => workspaces.listJobChoices(ctx, LAYLA))).toEqual([
      { jobId: ownJob, choice: 'work' },
    ]);
    const tail = (await audited(gulf, '%')).slice(-2);
    expect(tail.map((e) => e.action)).toEqual(['job_access.choice_set', 'job.created']);
    expect(tail[0]).toMatchObject({ actor: LAYLA, subject: LAYLA, after: { jobId: ownJob, choice: 'work' } });
    for (const id of [forFalcon, ownJob]) await as(OMAR, gulf, (ctx) => jobs.closeJob(ctx, id, 'Synthetic clean-up'));
  });

  it('Scenario: Delete a group. Its people, clients and jobs remain and belong to no group', async () => {
    await as(OMAR, gulf, (ctx) => workspaces.deleteGroup(ctx, desk));
    expect(await as(OMAR, gulf, (ctx) => workspaces.listGroups(ctx))).toEqual([]);
    for (const table of ['work_group_member', 'work_group_client', 'work_group_job'])
      expect(await count(table, gulf), table).toBe(0);
    expect((await as(OMAR, gulf, (ctx) => workspaces.listClients(ctx))).map((c) => c.name).toSorted()).toEqual([
      'Dune Logistics',
      'Falcon Pay',
    ]);
    expect(
      (await as(OMAR, gulf, (ctx) => workspaces.listMembers(ctx))).filter((m) => m.status === 'active'),
    ).toHaveLength(6);
    // In no group again, Layla sees every job, as before the group was made.
    expect(await titles(LAYLA)).toEqual(expect.arrayContaining(ALL));
    // The log names whose access grew: each person and client the group held, then the group.
    expect((await audited(gulf, 'group.%')).slice(-4)).toEqual([
      { action: 'group.member_removed', actor: OMAR, subject: desk, after: { userId: expect.any(String) } },
      { action: 'group.member_removed', actor: OMAR, subject: desk, after: { userId: expect.any(String) } },
      { action: 'group.target_removed', actor: OMAR, subject: desk, after: { clientId: falcon } },
      { action: 'group.deleted', actor: OMAR, subject: desk, after: {} },
    ]);
  });

  it('a workspace with groups is deleted whole, and an in-house team with job groups cannot become an agency', async () => {
    const demo = await created('Demo with groups');
    await addMember(demo, LAYLA, 'recruiter');
    const job = await newJob(demo, OMAR, 'Demo job');
    await as(OMAR, demo, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Demo team', leaderUserId: LAYLA, jobIds: [job] }),
    );
    await as(OMAR, demo, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: job, choice: 'look' }));
    expect(await refusal(as(OMAR, demo, (ctx) => workspaces.setWorkspaceType(ctx, 'agency')))).toBe('has_group_jobs');
    // The demo reset: the jobs module's rows go first, as the seed's purge does, then the workspace with its groups.
    await as(OMAR, demo, (ctx) => jobs.purgeSyntheticJobs(ctx));
    await as(OMAR, demo, (ctx) => workspaces.purgeSyntheticWorkspace(ctx));
    for (const table of ['work_group', 'work_group_member', 'work_group_job', 'recruiter_job', 'member'])
      expect(await count(table, demo), table).toBe(0);
  });
});

const link = (made: { token: string | null }[]) => made[0]?.token ?? '';
const full = () => Promise.reject(new WorkspaceError('forbidden'));

describe('Feature: Let a leader add people to their own group (AIV-P2-216)', () => {
  /** An agency: Omar its admin, Layla leading "Banking" (Falcon Pay), Rana leading "Logistics" (Dune Logistics). */
  let agency: string;
  let bank: string;
  let desert: string;
  let bankJob: string;
  let desertJob: string;
  let banking: string;
  let logistics: string;

  type Send = Partial<Parameters<WorkspacesContract['inviteMembers']>[1]>;
  const send = (userId: string, email: string, input: Send = {}, fresh?: () => Promise<void>) =>
    as(userId, agency, (ctx) =>
      workspaces.inviteMembers(
        ctx,
        {
          emails: [email],
          role: 'recruiter',
          title: null,
          jobIds: [],
          clientIds: [],
          groupId: banking,
          requestKey: crypto.randomUUID(),
          ...input,
        },
        undefined,
        fresh,
      ),
    );
  const group = async (id: string) =>
    (await as(OMAR, agency, (ctx) => workspaces.listGroups(ctx))).find((g) => g.id === id);

  beforeAll(async () => {
    agency = await created('Leaders and groups');
    for (const [userId, role] of [
      [LAYLA, 'recruiter'],
      [RANA, 'recruiter'],
      [YARA, 'recruiter'],
      [HUDA, 'hiring_owner'],
      [LINA, 'interviewer'],
    ] as const)
      await addMember(agency, userId, role);
    await as(OMAR, agency, (ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
    bank = (await as(OMAR, agency, (ctx) => workspaces.addClient(ctx, 'Falcon Pay'))).id;
    desert = (await as(OMAR, agency, (ctx) => workspaces.addClient(ctx, 'Dune Logistics'))).id;
    bankJob = await newJob(agency, OMAR, 'Bank engineer', bank);
    desertJob = await newJob(agency, OMAR, 'Desert dispatcher', desert);
    const make = (name: string, leaderUserId: string, clientId: string) =>
      as(OMAR, agency, (ctx) => workspaces.createGroup(ctx, { name, leaderUserId, clientIds: [clientId] }));
    banking = (await make('Banking', LAYLA, bank)).id;
    logistics = (await make('Logistics', RANA, desert)).id;
  });

  // SAFETY: mutation check: skipped addGroupMember in acceptInvitation -> this test failed (she saw every job)
  it('Scenario: The leader adds to their group. Who accepts joins it and sees its work only', async () => {
    const made = await send(LAYLA, 'ayesha@example.com');
    expect(made[0]?.invitation).toMatchObject({ role: 'recruiter', groupId: banking, invitedBy: LAYLA });
    let seen: string[] = [];
    await workspaces.acceptInvitation(
      { userId: AYESHA, email: 'ayesha@example.com' },
      link(made),
      async (ctx) => void (seen = (await jobs.listJobs(ctx)).map((j) => j.title)),
    );
    expect(seen).toEqual(['Bank engineer']);
    expect(await titles(AYESHA, agency)).toEqual(['Bank engineer']);
    expect((await group(banking))?.memberUserIds.toSorted()).toEqual(both([LAYLA, AYESHA]));
    expect((await audited(agency, 'group.member_added')).at(-1)).toEqual({
      action: 'group.member_added',
      actor: LAYLA,
      subject: banking,
      after: { userId: AYESHA },
    });
  });

  it('a leader reads the group they lead and no other; one who leads nothing is refused', async () => {
    expect((await as(LAYLA, agency, (ctx) => workspaces.listGroups(ctx))).map((g) => g.name)).toEqual(['Banking']);
    for (const userId of [YARA, AYESHA, HUDA, LINA]) {
      expect(await refusal(as(userId, agency, (ctx) => workspaces.listGroups(ctx)))).toBe('403');
      expect(await as(userId, agency, (ctx) => workspaces.ledGroups(ctx))).toEqual([]);
    }
  });

  describe('Scenario Outline: The leader is refused on the server', () => {
    const tries: [string, () => Promise<unknown>][] = [
      // SAFETY: mutation check: dropped the LEADER_ADDS check from assertMayInvite -> the first two failed
      ['invite an admin', () => send(LAYLA, 'x@example.com', { role: 'admin' })],
      ['invite a hiring owner', () => send(LAYLA, 'x@example.com', { role: 'hiring_owner', clientIds: [bank] })],
      ['invite an owner', () => send(LAYLA, 'x@example.com', { role: 'owner' })],
      // SAFETY: mutation check: assertLeads without the leader comparison -> these two failed
      ['invite into another group', () => send(LAYLA, 'x@example.com', { groupId: logistics })],
      [
        'add someone to another group',
        () => as(LAYLA, agency, (ctx) => workspaces.addGroupMember(ctx, logistics, YARA)),
      ],
      ['invite into no group', () => send(LAYLA, 'x@example.com', { groupId: null })],
      ['invite into a group that is not there', () => send(LAYLA, 'x@example.com', { groupId: crypto.randomUUID() })],
      // SAFETY: mutation check: `inGroup` true for every job -> the next one failed
      [
        'give an interviewer a job outside the group',
        () => send(LAYLA, 'x@example.com', { role: 'interviewer', jobIds: [bankJob, desertJob] }),
      ],
      [
        "give an interviewer another group's client",
        () => send(LAYLA, 'x@example.com', { role: 'interviewer', clientIds: [desert] }),
      ],
      // SAFETY: mutation check: dropped the LEADER_ADDS check from addGroupMember -> the next two failed
      ['add a hiring owner', () => as(LAYLA, agency, (ctx) => workspaces.addGroupMember(ctx, banking, HUDA))],
      ['add an admin', () => as(LAYLA, agency, (ctx) => workspaces.addGroupMember(ctx, banking, OMAR))],
      ['remove a person', () => as(LAYLA, agency, (ctx) => workspaces.removeGroupMember(ctx, banking, AYESHA))],
      ['remove them from the workspace', () => as(LAYLA, agency, (ctx) => workspaces.removeMember(ctx, AYESHA))],
      [
        'change the clients',
        () => as(LAYLA, agency, (ctx) => workspaces.addGroupTarget(ctx, banking, { clientId: desert })),
      ],
      ['change the leader', () => as(LAYLA, agency, (ctx) => workspaces.setGroupLeader(ctx, banking, AYESHA))],
      ['rename the group', () => as(LAYLA, agency, (ctx) => workspaces.renameGroup(ctx, banking, 'Mine'))],
      ['delete the group', () => as(LAYLA, agency, (ctx) => workspaces.deleteGroup(ctx, banking))],
      ['invite as someone who leads nothing', () => send(YARA, 'x@example.com')],
    ];
    it.each(tries)('%s', async (_what, attempt) => {
      const before = [await group(banking), await group(logistics), await count('invitation', agency)];
      expect(await refusal(attempt())).toBe('403');
      expect([await group(banking), await group(logistics), await count('invitation', agency)]).toEqual(before);
    });
  });

  it("an interviewer is invited to the group's own job, and a recruiter already here is added", async () => {
    const [made] = await send(LAYLA, 'reem@example.com', { role: 'interviewer', jobIds: [bankJob] });
    expect(made?.invitation).toMatchObject({ role: 'interviewer', jobIds: [bankJob], groupId: banking });
    expect((await titles(YARA, agency)).length).toBe(2);
    await as(LAYLA, agency, (ctx) => workspaces.addGroupMember(ctx, banking, YARA));
    expect(await titles(YARA, agency)).toEqual(['Bank engineer']);
    await as(OMAR, agency, (ctx) => workspaces.removeGroupMember(ctx, banking, YARA));
  });

  it('the places limit refuses the whole send, and nothing is stored', async () => {
    const before = await count('invitation', agency);
    expect(await refusal(send(LAYLA, 'late@example.com', {}, full))).toBe('forbidden');
    expect(await count('invitation', agency)).toBe(before);
  });

  // SAFETY: mutation check: dropped the invitedBy check on a replayed key -> this test failed (the colleague's was shown)
  it('a second send with the key of a colleague answers nothing of theirs', async () => {
    const requestKey = crypto.randomUUID();
    await send(OMAR, 'nadia@example.com', { requestKey });
    expect(await refusal(send(LAYLA, 'nadia@example.com', { requestKey }))).toBe('403');
    // Their own is answered again, with no link.
    const mine = crypto.randomUUID();
    await send(LAYLA, 'nour@example.com', { requestKey: mine });
    expect((await send(LAYLA, 'nour@example.com', { requestKey: mine }))[0]?.token).toBeNull();
  });

  // SAFETY: mutation check: removed the second assertMayInvite after lockMembers -> this test failed (invited)
  it('a leader replaced while they send is refused: the right is asked again under the members lock', async () => {
    await as(OMAR, agency, (ctx) => workspaces.addGroupMember(ctx, banking, YARA));
    const before = await count('invitation', agency);
    let sending: Promise<string> | undefined;
    await as(OMAR, agency, async (ctx) => {
      await workspaces.setGroupLeader(ctx, banking, YARA);
      sending = refusal(send(LAYLA, 'stale@example.com'));
      // Until Layla's send waits for the members this transaction holds.
      await untilLockWait(admin);
    });
    expect(await sending).toBe('403');
    expect(await count('invitation', agency)).toBe(before);
    expect(await refusal(as(LAYLA, agency, (ctx) => workspaces.listGroups(ctx)))).toBe('403');
    await as(OMAR, agency, (ctx) => workspaces.setGroupLeader(ctx, banking, LAYLA));
  });

  it('a hiring owner or interviewer never leads', async () => {
    await as(OMAR, agency, (ctx) => workspaces.addGroupMember(ctx, banking, LINA));
    expect(await refusal(as(OMAR, agency, (ctx) => workspaces.setGroupLeader(ctx, banking, LINA)))).toBe(
      'group_leader',
    );
    expect(
      await refusal(as(OMAR, agency, (ctx) => workspaces.createGroup(ctx, { name: 'Owners', leaderUserId: HUDA }))),
    ).toBe('group_leader');
  });

  // SAFETY: mutation check: dropped the lookJobIds check from assertMayInvite -> this test failed (invited)
  it('a leader gives nobody a job they may only look at, or are kept off', async () => {
    for (const choice of ['look', 'hidden'] as const) {
      await as(OMAR, agency, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: bankJob, choice }));
      expect(await refusal(send(LAYLA, 'x@example.com', { role: 'interviewer', jobIds: [bankJob] })), choice).toBe(
        '403',
      );
    }
    await as(OMAR, agency, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: bankJob, choice: null }));
  });

  // SAFETY: mutation check: removed the lockMembers before the invitation in acceptInvitation -> this test failed (the
  // two deadlocked, or the acceptance went through)
  it('accepting while the group is being deleted waits, and then finds the invitation ended', async () => {
    const spare = await as(OMAR, agency, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Short-lived', leaderUserId: OMAR }),
    );
    const made = await send(OMAR, 'dana@example.com', { groupId: spare.id });
    let accepting: Promise<string> | undefined;
    await as(OMAR, agency, async (ctx) => {
      await workspaces.holdPerson(ctx, LAYLA);
      accepting = refusal(workspaces.acceptInvitation({ userId: user(8), email: 'dana@example.com' }, link(made)));
      await untilLockWait(admin);
      await workspaces.deleteGroup(ctx, spare.id);
    });
    expect(await accepting).toBe('invitation_invalid');
  });

  // SAFETY: mutation check: removed endGroupInvitations from deleteGroup -> this test failed (the link let them in)
  it('deleting a group ends its open invitations, so nobody joins seeing every job', async () => {
    const made = await send(OMAR, 'sami@example.com');
    await as(OMAR, agency, (ctx) => workspaces.deleteGroup(ctx, banking));
    const late = { userId: user(9), email: 'sami@example.com' };
    expect(await refusal(workspaces.acceptInvitation(late, link(made)))).toBe('invitation_invalid');
    expect((await audited(agency, 'invitation.revoked')).map((e) => e.subject)).toContain(made[0]?.invitation.id);
    // The accepted one stays, naming no group: the log is what says where they joined.
    expect(
      (
        await admin.execute(sql`select 1 from workspaces.invitation where workspace_id = ${agency}
      and accepted_at is not null and group_id is null`)
      ).length,
    ).toBe(1);
  });
});
