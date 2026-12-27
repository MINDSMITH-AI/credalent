import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { CandidateError, type CandidatesContract } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import { IntakeError, type IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  createCandidateJobResolver,
  createIntake,
  createPeopleInReach,
} from '@credalent/intake/composition';
import { assertJobOpen, type JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import {
  ForbiddenError,
  type AssignableRole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { receiveConfirmed } from './confirmedBatch.ts';

// AIV-P2-219 (ADR-029 point 11) against real PostgreSQL, connected as the non-owner aivera_app role: a recruiter in a
// group reaches a candidate only through an application on a job they see, one record each, in the use cases, the
// repository filter and row-level security. Synthetic cast only (personas.md).
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [OMAR, LAYLA, RANA] = [user(1), user(2), user(3)];
const NOW = new Date('2026-12-27T10:00:00Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let candidates: CandidatesContract;

/** Gulf Talent Partners, an agency: Layla in "Falcon Pay desk", Rana in no group. */
let gulf: string;
let falcon: string;
let f1: string;
let d1: string;
/** Tarek applied to both clients' jobs, Sami to Falcon Pay's only, Mariam to Dune Logistics' only. */
let tarek: string;
let sami: string;
let mariam: string;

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
const email = (name: string) => `${name.toLowerCase().replace(' ', '.')}@example.com`;
const applicant = (jobId: string, name: string) => ({
  jobId,
  person: { displayName: name, identifiers: [{ type: 'email' as const, value: email(name) }], synthetic: true },
  source: 'email' as const,
});
const apply = (userId: string, jobId: string, name: string) =>
  as(userId, (ctx) => receiveConfirmed(intake, ctx, applicant(jobId, name))).then((a) => a.personId);
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error: unknown) =>
      error instanceof CandidateError
        ? error.code
        : error instanceof IntakeError
          ? `intake:${error.code}`
          : error instanceof ForbiddenError
            ? '403'
            : `threw ${String(error)}`,
  );
const names = (userId: string) =>
  as(userId, async (ctx) =>
    (await candidates.searchPeople(ctx, { query: '', offset: 0, limit: 50 })).people
      .map((p) => p.displayName)
      .toSorted(),
  );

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
    // What archiving reads, as the web app wires it; no interview, pack or request exists in this suite.
    liveProcess: {
      applications: (ctx, personIds) => intake.listApplicationsOfPeople(ctx, personIds),
      jobs: async (ctx) =>
        (await jobs.listJobs(ctx)).map((j) => ({ id: j.id, title: j.title, closed: j.stage === 'closed' })),
      ongoingInterviews: async () => [],
      undecidedInPacks: async () => [],
      openRequests: async () => [],
    },
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW);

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
  falcon = (await as(OMAR, (ctx) => workspaces.addClient(ctx, 'Falcon Pay'))).id;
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
  d1 = await job('Dune dispatcher', dune);
  await as(OMAR, (ctx) =>
    workspaces.createGroup(ctx, { name: 'Falcon Pay desk', leaderUserId: LAYLA, clientIds: [falcon] }),
  );
  tarek = await apply(OMAR, f1, 'Tarek Mansour');
  expect(await apply(OMAR, d1, 'Tarek Mansour')).toBe(tarek);
  sami = await apply(OMAR, f1, 'Sami Haddad');
  mariam = await apply(OMAR, d1, 'Mariam Saleh');
}, 240_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe("Feature: A recruiter in a group sees only that group's candidates (AIV-P2-219)", () => {
  // Each layer is proven alone below: "The database refuses too" and "the repository filter alone".
  it('Scenario: The list holds visible people only, and a recruiter in no group sees everyone', async () => {
    expect(await names(LAYLA)).toEqual(['Sami Haddad', 'Tarek Mansour']);
    expect(await names(RANA)).toEqual(['Mariam Saleh', 'Sami Haddad', 'Tarek Mansour']);
    expect(await names(OMAR)).toEqual(['Mariam Saleh', 'Sami Haddad', 'Tarek Mansour']);
    await as(LAYLA, async (ctx) => {
      expect((await candidates.searchPeople(ctx, { query: '', offset: 0, limit: 50 })).total).toBe(2);
      expect((await candidates.listPeople(ctx)).map((p) => p.id).toSorted()).toEqual([tarek, sami].toSorted());
      expect((await intake.listPersonIds(ctx, 'applied')).toSorted()).toEqual([]);
    });
  });

  it('Scenario: One candidate, one record. The other job is not named, counted or listed on it', async () => {
    await as(LAYLA, async (ctx) => {
      expect((await candidates.getPerson(ctx, tarek))?.displayName).toBe('Tarek Mansour');
      expect((await intake.listApplicationsOfPeople(ctx, [tarek, sami, mariam])).map((a) => a.jobId)).toEqual([f1, f1]);
    });
    const all = await as(RANA, (ctx) => intake.listApplicationsOfPeople(ctx, [tarek]));
    expect(all.map((a) => a.jobId).toSorted()).toEqual([f1, d1].toSorted());
  });

  // SAFETY: mutation check: `onPeople` falling back to anyone she reaches when the person is not hers -> this test
  // failed (she renamed Mariam Saleh)
  it('Scenario Outline: Refused by id. A person who is only on a Dune Logistics job', async () => {
    await as(LAYLA, async (ctx) => {
      expect(await candidates.getPerson(ctx, mariam)).toBeNull();
      expect([...(await candidates.getPeople(ctx, [mariam, sami])).keys()]).toEqual([sami]);
      expect(await candidates.contactEmails(ctx, mariam)).toEqual([]);
    });
    const tries: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
      (ctx) => candidates.correctName(ctx, mariam, { name: 'Renamed', reason: 'Synthetic reason' }),
      (ctx) => candidates.correctEmail(ctx, mariam, 'renamed@example.com'),
      (ctx) => candidates.archivePeople(ctx, { personIds: [mariam], reason: 'Synthetic reason' }),
      (ctx) => candidates.restorePeople(ctx, { personIds: [mariam], reason: 'Synthetic reason' }),
      (ctx) => candidates.previewArchive(ctx, [mariam]),
      (ctx) => candidates.detectDuplicates(ctx, [mariam]),
      (ctx) => receiveConfirmed(intake, ctx, applicant(d1, 'Mariam Saleh')),
    ];
    for (const attempt of tries) {
      const got = await refusal(as(LAYLA, attempt));
      expect(['403', 'intake:job_not_found'], attempt.toString()).toContain(got);
    }
    expect((await as(OMAR, (ctx) => candidates.getPerson(ctx, mariam)))?.displayName).toBe('Mariam Saleh');
  });

  // SAFETY: mutation check: `whole` ignored in onPeople -> this test failed (the merge went through)
  it('Scenario: A merge that reaches a hidden job is refused with "Ask an admin", and names no job', async () => {
    const merge = refusal(as(LAYLA, (ctx) => candidates.mergePeople(ctx, sami, tarek, 'Synthetic reason')));
    expect(await merge).toBe('ask_admin');
    expect(new CandidateError('ask_admin').message).toBe('Ask an admin to do this.');
    expect(
      await refusal(as(LAYLA, (ctx) => candidates.archivePeople(ctx, { personIds: [tarek], reason: 'Synthetic' }))),
    ).toBe('ask_admin');
    expect(await refusal(as(LAYLA, (ctx) => candidates.previewMerge(ctx, sami, tarek)))).toBe('ask_admin');
    expect((await as(OMAR, (ctx) => candidates.getPerson(ctx, tarek)))?.mergedIntoId).toBeNull();
  });

  it('Scenario: On no visible job. She does not find them by list, search or exact email', async () => {
    await as(LAYLA, async (ctx) => {
      const found = await candidates.searchPeople(ctx, { query: 'Mariam', offset: 0, limit: 50 });
      expect(found).toMatchObject({ people: [], total: 0 });
      const job = { jobId: f1, clientId: falcon };
      expect(await candidates.findPerson(ctx, { type: 'email', value: email('Mariam Saleh') }, job)).toBeNull();
      expect((await candidates.findPerson(ctx, { type: 'email', value: email('Sami Haddad') }, job))?.id).toBe(sami);
    });
  });

  // SAFETY: mutation check: the person_job_scope, application_job_scope and person_identifier_job_scope policies
  // altered to USING (true) -> this test failed (the unfiltered reads as Layla returned Mariam Saleh)
  it("The database refuses too: with no repository filter she reads her jobs' people and applications only", async () => {
    const people = (userId: string) =>
      as(userId, async ({ tx }) =>
        [
          ...(await tx.execute<{ name: string }>(sql`select display_name as name from candidates.person order by 1`)),
        ].map((r) => r.name),
      );
    expect(await people(LAYLA)).toEqual(['Sami Haddad', 'Tarek Mansour']);
    expect(await people(RANA)).toEqual(['Mariam Saleh', 'Sami Haddad', 'Tarek Mansour']);
    const applications = await as(LAYLA, ({ tx }) =>
      tx.execute<{ job_id: string }>(sql`select distinct job_id from intake.application`),
    );
    expect([...applications].map((a) => a.job_id)).toEqual([f1]);
    // A person's identifiers follow the person.
    const identifiers = await as(LAYLA, ({ tx }) =>
      tx.execute<{ value: string }>(sql`select value from candidates.person_identifier order by 1`),
    );
    expect([...identifiers].map((i) => i.value)).toEqual([email('Sami Haddad'), email('Tarek Mansour')]);
  });

  // The other layer alone: with both policies opened, the use cases' own filters still narrow.
  // SAFETY: mutation check: the reach ignored in searchPeople and in `viewable`, and `jobIds` dropped from
  // listAnyJobForPeople (the policies are opened by this test) -> this test failed (Layla listed Mariam Saleh)
  it('with row-level security opened, the repository filter alone still returns her people only', async () => {
    const policies = [
      ['person_job_scope', sql`candidates.person`],
      ['application_job_scope', sql`intake.application`],
    ] as const;
    const stored = await admin.execute<{ name: string; qual: string; check: string | null }>(
      sql`select policyname as name, qual, with_check as check from pg_policies
        where policyname in ('person_job_scope', 'application_job_scope')`,
    );
    expect(stored).toHaveLength(2);
    for (const [name, table] of policies)
      await admin.execute(
        name === 'person_job_scope'
          ? sql`alter policy ${sql.identifier(name)} on ${table} using (true)`
          : sql`alter policy ${sql.identifier(name)} on ${table} using (true) with check (true)`,
      );
    try {
      expect(await names(LAYLA)).toEqual(['Sami Haddad', 'Tarek Mansour']);
      await as(LAYLA, async (ctx) => {
        expect(await candidates.getPerson(ctx, mariam)).toBeNull();
        expect((await intake.listApplicationsOfPeople(ctx, [tarek])).map((a) => a.jobId)).toEqual([f1]);
      });
    } finally {
      for (const [name, table] of policies) {
        const was = stored.find((p) => p.name === name);
        if (!was) continue;
        await admin.execute(
          was.check
            ? sql`alter policy ${sql.identifier(name)} on ${table} using (${sql.raw(was.qual)}) with check (${sql.raw(was.check)})`
            : sql`alter policy ${sql.identifier(name)} on ${table} using (${sql.raw(was.qual)})`,
        );
      }
    }
  });

  // SAFETY: mutation check: `asWorkspace` not lifting the scope in findOrCreatePerson -> this test failed (the add
  // could not be filed under the record she cannot see)
  it('Scenario: Same email, new CV. It is filed under the one record, and she sees her application only', async () => {
    // Nothing says the person was known: the lookup before the add reads as nobody (the scenario above).
    expect(await apply(LAYLA, f1, 'Mariam Saleh')).toBe(mariam);
    expect(await names(LAYLA)).toEqual(['Mariam Saleh', 'Sami Haddad', 'Tarek Mansour']);
    // SAFETY: mutation check: `inOrder` ignored by the repository -> this test failed (Tarek or Sami came first)
    // First in her list, as someone added just now, though the workspace first held Mariam months before.
    await admin.execute(sql`update candidates.person set created_at = '2026-10-03T08:00:00Z' where id = ${mariam}`);
    await admin.execute(sql`update intake.application set received_at = '2026-12-28T08:00:00Z'
      where person_id = ${mariam} and job_id = ${f1}`);
    const first = async (userId: string) =>
      as(userId, async (ctx) => (await candidates.searchPeople(ctx, { query: '', offset: 0, limit: 1 })).people[0]?.id);
    expect(await first(LAYLA)).toBe(mariam);
    expect(await first(RANA)).not.toBe(mariam);
    expect((await as(LAYLA, (ctx) => intake.listApplicationsOfPeople(ctx, [mariam]))).map((a) => a.jobId)).toEqual([
      f1,
    ]);
    const [stored] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from candidates.person where workspace_id = ${gulf}`,
    );
    expect(stored?.n).toBe(3);
  });

  // Two person reads started together each lift the scope to learn who she reaches: it must be hers again after both.
  // SAFETY: mutation check: asWholeWorkspace without its depth count (each call lifting and restoring by itself) ->
  // this test failed (the scope was left lifted for the rest of the transaction)
  it('reads started together leave her person scope as it was', async () => {
    const scope = await as(LAYLA, async (ctx) => {
      await Promise.all([candidates.getPerson(ctx, tarek), candidates.getPerson(ctx, sami)]);
      const [row] = await ctx.tx.execute<{ scope: string }>(
        sql`select current_setting('app.person_scope', true) as scope`,
      );
      return row?.scope;
    });
    expect(scope).toBe('jobs');
  });

  it('a job she only looks at gives her its people to read, and nothing to change', async () => {
    await as(OMAR, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: 'look' }));
    const noor = await apply(OMAR, d1, 'Noor Aziz');
    await as(LAYLA, async (ctx) => expect((await candidates.getPerson(ctx, noor))?.displayName).toBe('Noor Aziz'));
    expect(
      await refusal(as(LAYLA, (ctx) => candidates.correctName(ctx, noor, { name: 'Renamed', reason: 'Synthetic' }))),
    ).toBe('403');
    expect(await refusal(as(LAYLA, (ctx) => receiveConfirmed(intake, ctx, applicant(d1, 'Huda Karim'))))).toBe('403');
    await as(OMAR, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice: null }));
    await as(LAYLA, async (ctx) => expect(await candidates.getPerson(ctx, noor)).toBeNull());
  });
});
