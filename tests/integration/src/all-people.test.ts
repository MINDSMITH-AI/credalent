import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { IntakeContract } from '@credalent/intake';
import { createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-139: "All people" against real PostgreSQL, connected as the non-owner aivera_app role. The page is
// candidates' `searchPeople` (people, paged) plus intake's `listApplicationsOfPeople` (their applications, one read).
// Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a1e1';
const HASSAN = '0190d4a2-0000-7000-8000-0000000000a5';
const RAMI = '0190d4a2-0000-7000-8000-0000000000a6';
const OMAR = '0190d4a2-0000-7000-8000-0000000000a7';
const START = Date.parse('2026-11-01T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let candidates: CandidatesContract;
let intake: IntakeContract;
let w1: string;
let w2: string;
let clock = START;
const ids = {} as Record<'imran' | 'hala' | 'fatima' | 'sara' | 'tarek' | 'tarekOld', string>;
const jobIds = {} as Record<'ai' | 'qa' | 'old' | 'be', string>;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
/** One minute passes per person, so "newest first" is a real order. */
const now = () => new Date((clock += 60_000));

const newWorkspace = async (name: string) =>
  (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: AYESHA }))
    .id;
const newJob = (workspaceId: string, title: string) =>
  as(
    AYESHA,
    workspaceId,
    async (ctx) =>
      (
        await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic.`,
          synthetic: true,
        })
      ).id,
  );
const person = (workspaceId: string, displayName: string, email: string) =>
  as(
    AYESHA,
    workspaceId,
    async (ctx) =>
      (
        await candidates.findOrCreatePerson(ctx, {
          displayName,
          identifiers: [{ type: 'email', value: email }],
          synthetic: true,
        })
      ).personId,
  );
/** Files an application under the person holding the email (created, named, if new). */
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
const applicationsCount = async (workspaceId: string) =>
  Number(
    (
      await withWorkspace(app, workspaceId, (tx) =>
        tx.execute<{ n: string }>(sql`select count(*) as n from intake.application`),
      )
    )[0]?.n,
  );
const sql1 = (statement: ReturnType<typeof sql>) => withWorkspace(app, w1, (tx) => tx.execute(statement));
const search = (query = '', offset = 0, limit = 50) =>
  as(AYESHA, w1, (ctx) => candidates.searchPeople(ctx, { query, offset, limit }));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, now);
  candidates = createCandidates(workspaces, now);
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, now);
  w1 = await newWorkspace('Meridian Talent');
  w2 = await newWorkspace('Gulf Talent Partners');
  for (const [title, key] of [
    ['Senior AI Engineer', 'ai'],
    ['QA Automation Engineer', 'qa'],
    ['Data Engineer, Marketplace', 'old'],
    ['Staff Backend Engineer', 'be'],
  ] as const)
    jobIds[key] = await newJob(w1, title);
  // The cast, oldest first: Imran (closed job), Hala (pool), Fatima (Inbox), Sara (interview), Tarek (two jobs and a
  // merged earlier record), then 143 more with no job, so 148 people are the survivors.
  ids.imran = (await apply(w1, 'Imran Qureshi', 'imran.qureshi@example.com', jobIds.old)).personId;
  const hala = await apply(w1, 'Hala Saleh', 'hala.saleh@example.com', jobIds.ai);
  ids.hala = hala.personId;
  ids.fatima = (await apply(w1, 'Fatima Al Hammadi', 'fatima.hammadi@example.com', jobIds.qa)).personId;
  const sara = await apply(w1, 'Sara Al Qahtani', 'sara.alqahtani@example.com', jobIds.ai);
  ids.sara = sara.personId;
  ids.tarekOld = await person(w1, 'Tarek Mansour', 'tarek.old@example.com');
  ids.tarek = (await apply(w1, 'Tarek Mansour', 'tarek.mansour@example.com', jobIds.ai)).personId;
  await apply(w1, 'Tarek Mansour', 'tarek.mansour@example.com', jobIds.be);
  for (let i = 0; i < 143; i++)
    await person(w1, `Filler Person ${String(i).padStart(3, '0')}`, `filler${i}@example.com`);
  await sql1(sql`update intake.application set stage = 'in_pool' where id = ${hala.applicationId}`);
  await sql1(sql`update intake.application set stage = 'interview' where id = ${sara.applicationId}`);
  await sql1(sql`update jobs.job set stage = 'closed' where id = ${jobIds.old}`);
  await sql1(sql`update candidates.person set merged_into_id = ${ids.tarek} where id = ${ids.tarekOld}`);

  // W2 has its own Hala and Sara, and a job.
  const w2Job = await newJob(w2, 'Senior AI Engineer');
  await apply(w2, 'Hala Saleh', 'hala.saleh@example.com', w2Job);
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${HASSAN}, 'hiring_owner', 'active'), (${w1}, ${RAMI}, 'interviewer', 'active')`),
  );
  await withWorkspace(app, w2, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w2}, ${OMAR}, 'admin', 'active')`,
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

const applicationsOf = (personIds: string[]) =>
  as(AYESHA, w1, (ctx) => intake.listApplicationsOfPeople(ctx, personIds));

describe('Scenario: Everyone, once, with where they are', () => {
  it('lists each person once, whatever their stage, newest first, without the merged record', async () => {
    const all = await search('', 0, 100);
    expect(all.total).toBe(148);
    expect(all.people).toHaveLength(100);
    expect(all.people.map((p) => p.id)).not.toContain(ids.tarekOld);
    const times = all.people.map((p) => p.createdAt.getTime());
    expect(times).toEqual(times.toSorted((a, b) => b - a));
    for (const name of ['Sara Al Qahtani', 'Fatima Al Hammadi', 'Hala Saleh', 'Imran Qureshi'])
      expect((await search(name)).people.filter((p) => p.displayName === name)).toHaveLength(1);
  });

  it('gives every application of the page in one read: stage and job, pool, closed job and two jobs', async () => {
    const rows = await applicationsOf([ids.sara, ids.fatima, ids.hala, ids.imran, ids.tarek, ids.tarekOld]);
    const stages = (personId: string) =>
      rows.filter((r) => r.personId === personId).map((r) => [r.jobId, r.stage] as const);
    expect(stages(ids.sara)).toEqual([[jobIds.ai, 'interview']]);
    expect(stages(ids.fatima)).toEqual([[jobIds.qa, 'new']]);
    expect(stages(ids.hala)).toEqual([[jobIds.ai, 'in_pool']]);
    expect(stages(ids.imran)).toEqual([[jobIds.old, 'new']]);
    // Newest first; the merged earlier record has no application of its own.
    expect(stages(ids.tarek)).toEqual([
      [jobIds.be, 'new'],
      [jobIds.ai, 'new'],
    ]);
    expect(stages(ids.tarekOld)).toEqual([]);
  });
});

describe('Scenario: Search and pages', () => {
  it('pages of 50 over the 148 have no repeats and no gaps', async () => {
    const pages = [await search('', 0), await search('', 50), await search('', 100)];
    expect(pages.map((p) => p.people.length)).toEqual([50, 50, 48]);
    const seen = pages.flatMap((p) => p.people.map((x) => x.id));
    expect(new Set(seen).size).toBe(148);
    expect(pages.every((p) => p.total === 148)).toBe(true);
  });

  it('finds by a fragment of the name or of an email, ignoring case, and treats wildcards literally', async () => {
    expect((await search('hala')).people.map((p) => p.displayName)).toEqual(['Hala Saleh']);
    expect((await search('TAREK.MANSOUR@')).people.map((p) => p.id)).toEqual([ids.tarek]);
    // An address on a record merged into Tarek still finds him, not the merged record.
    expect((await search('tarek.old@')).people.map((p) => p.id)).toEqual([ids.tarek]);
    expect((await search('no one by this name')).total).toBe(0);
    expect((await search('%')).total).toBe(0);
    expect((await search('_')).total).toBe(0);
  });
});

const filtered = (personIds: readonly string[], query = '') =>
  as(AYESHA, w1, (ctx) => candidates.searchPeople(ctx, { query, offset: 0, limit: 50, ids: personIds }));
const idsOf = (which: 'saved' | 'applied', userId = AYESHA) =>
  as(userId, w1, (ctx) => intake.listPersonIds(ctx, which));
const setSource = (personId: string, set: ReturnType<typeof sql>) =>
  sql1(sql`update intake.application_source s set ${set} from intake.application a
    where a.id = s.application_id and a.person_id = ${personId}`);

describe('Scenario Outline: Filters are derived from records (AIV-P2-154)', () => {
  it('Saved for later is an application at in_pool', async () => {
    expect(await idsOf('saved')).toEqual([ids.hala]);
    const page = await filtered(await idsOf('saved'));
    expect([page.total, page.people.map((p) => p.displayName)]).toEqual([1, ['Hala Saleh']]);
    expect((await filtered([ids.hala], 'sara')).total).toBe(0);
  });

  // SAFETY: mutation check: derived "applied" from source = 'careers_page' -> this test failed (Sara listed, not Imran)
  it('Applied directly is the consent mark, never the source label', async () => {
    await setSource(ids.sara, sql`source = 'careers_page'`);
    await setSource(ids.imran, sql`applicant_consented = true`);
    expect(await idsOf('applied')).toEqual([ids.imran]);
  });

  it('a merged record finds its survivor up the whole chain, and nobody narrows to nobody', async () => {
    expect((await filtered([ids.tarekOld])).people.map((p) => p.id)).toEqual([ids.tarek]);
    // A record merged into the merged one: two levels below Tarek.
    const [oldest] = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ id: string }>(sql`select id from candidates.person where display_name = 'Filler Person 000'`),
    );
    await sql1(sql`update candidates.person set merged_into_id = ${ids.tarekOld} where id = ${oldest?.id}`);
    expect((await filtered([oldest?.id ?? ''])).people.map((p) => p.id)).toEqual([ids.tarek]);
    await sql1(sql`update candidates.person set merged_into_id = null where id = ${oldest?.id}`);
    expect((await filtered([])).total).toBe(0);
  });

  it('an application whose sources a merge moved away counts for nobody', async () => {
    const left = await apply(w1, 'Rana Malik', 'rana.malik@example.com', jobIds.be);
    await sql1(sql`update intake.application set stage = 'in_pool' where id = ${left.applicationId}`);
    await sql1(sql`delete from intake.application_source where application_id = ${left.applicationId}`);
    expect(await idsOf('saved')).toEqual([ids.hala]);
  });

  // SAFETY: mutation check: removed authorize from listPersonIds -> this test failed
  it('refuses a hiring owner', async () => {
    await expect(idsOf('saved', HASSAN)).rejects.toThrow(ForbiddenError);
  });
});

describe('Scenario: Admins and recruiters only', () => {
  // SAFETY: mutation check: removed authorize(ctx, 'candidate.view') from searchPeople and listApplicationsOfPeople -> both tests here failed (a job-granted hiring owner and interviewer read people)
  it.each([
    ['a hiring owner', HASSAN],
    ['an interviewer', RAMI],
  ])('%s, even granted a job, is refused the people and their applications', async (_who, userId) => {
    await expect(
      as(userId, w1, (ctx) => candidates.searchPeople(ctx, { query: '', offset: 0, limit: 50 })),
    ).rejects.toThrow(ForbiddenError);
    await expect(as(userId, w1, (ctx) => intake.listApplicationsOfPeople(ctx, [ids.sara]))).rejects.toThrow(
      ForbiddenError,
    );
  });
});

describe("Scenario: Another workspace's people never appear", () => {
  it("W2 sees only its own Hala; W1's list has no W2 person", async () => {
    const w2People = await as(OMAR, w2, (ctx) => candidates.searchPeople(ctx, { query: 'hala', offset: 0, limit: 50 }));
    expect(w2People.total).toBe(1);
    expect(w2People.people[0]?.id).not.toBe(ids.hala);
    expect((await search('', 0, 100)).people.map((p) => p.id)).not.toContain(w2People.people[0]?.id);
    // W2 asking for W1's people by id gets no application.
    expect(await as(OMAR, w2, (ctx) => intake.listApplicationsOfPeople(ctx, [ids.sara, ids.hala]))).toEqual([]);
  });

  // RLS alone: no WHERE clause, in W2's scope, sees none of W1s people or their applications.
  // The repository filter alone: the same contracts on the superuser connection, which row-level security skips.
  // SAFETY: mutation check: disabled row level security on candidates.person -> the first test below failed (150 people, not 1)
  // SAFETY: mutation check: removed eq(person.workspaceId, workspaceId) from searchPeople -> the second test below failed (the superuser saw W2's Hala too)
  it('with no filter, row-level security leaves W2 only its own rows', async () => {
    const [counts] = await withWorkspace(app, w2, (tx) =>
      tx.execute<{ people: string; applications: string }>(sql`select
        (select count(*) from candidates.person) as people, (select count(*) from intake.application) as applications`),
    );
    expect(counts).toEqual({ people: '1', applications: '1' });
  });

  it('with row-level security out of the way, the repository filter alone returns only the workspace asked for', async () => {
    const onAdmin = createCandidates(createWorkspaces(admin, createAudit(admin, now)), now);
    const w = createWorkspaces(admin, createAudit(admin, now));
    const found = await w.withWorkspace({ userId: AYESHA }, w1, (ctx) =>
      onAdmin.searchPeople(ctx, { query: 'hala', offset: 0, limit: 50 }),
    );
    expect(found.people.map((p) => p.id)).toEqual([ids.hala]);
  });
});

/** The SQL statements the all-people page's three reads send (as the search action calls them). */
const statementsForPage = async (workspaceId: string) => {
  const seen: string[] = [];
  // postgres.js reads `options.debug` on every statement.
  const options = app.$client.options as { debug?: unknown };
  const before = options.debug;
  options.debug = (_connection: number, query: string) => seen.push(query);
  try {
    await as(AYESHA, workspaceId, async (ctx) => {
      const { people } = await candidates.searchPeople(ctx, { query: '', offset: 0, limit: 50 });
      await intake.listApplicationsOfPeople(
        ctx,
        people.map((p) => p.id),
      );
      await jobs.listJobs(ctx);
    });
  } finally {
    options.debug = before;
  }
  return seen.length;
};

describe('Scenario: A page costs a fixed number of queries, however many jobs there are', () => {
  // SAFETY: mutation check: made listApplicationsOfPeople read once per application in a loop -> this test failed (40 statements for 30 jobs, not 11)
  it('is the same number of statements for a person on 1 job and a person on 30 jobs', async () => {
    const one = await newWorkspace('One Job Co');
    const many = await newWorkspace('Thirty Jobs Co');
    await apply(one, 'Sara Al Qahtani', 'sara.alqahtani@example.com', await newJob(one, 'Job 0'));
    for (let i = 0; i < 30; i++)
      await apply(many, 'Sara Al Qahtani', 'sara.alqahtani@example.com', await newJob(many, `Job ${i}`));
    expect(await applicationsCount(many)).toBe(30);
    const small = await statementsForPage(one);
    expect(small).toBeGreaterThan(0);
    expect(await statementsForPage(many)).toBe(small);
  }, 120_000);
});
