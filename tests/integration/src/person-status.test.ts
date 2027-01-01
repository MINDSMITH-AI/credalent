import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, migrateModules, MODULES, type Db } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createIdentity } from '@credalent/identity/composition';
import { seedDemo, SEED_ISSUER } from '@credalent/seed';
import { sql } from 'drizzle-orm';
import type { CandidatesContract } from '@credalent/candidates';
import type { DecisionsContract } from '@credalent/decisions';
import type { InterviewsContract } from '@credalent/interviews';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P1-799: one truth about a person. Every recruiter page's own loader runs on one job of the demo seed, on real
// PostgreSQL as the non-owner aivera_app role, and must say the same of the same person. Synthetic cast only.
const web = vi.hoisted(() => ({ userId: '', db: undefined as unknown }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://credalent.example',
    CV_PARSE_STUCK_MINUTES: 30,
    ADMIN_SECOND_FACTOR: 'off',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({
  getDb: () => web.db,
  getSideDb: () => web.db,
  getProbeDb: () => web.db,
}));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getSessionUserId: async () => web.userId,
  sessionProof: async () => null,
  getIdentity: () => createIdentity(web.db as Db, { trustedIssuer: SEED_ISSUER }),
}));
vi.mock('../../../apps/web/src/server/rateLimit.ts', () => ({ windowLimiter: () => () => true }));
vi.mock('../../../apps/web/node_modules/next/server.js', () => ({ after: () => {} }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const src = join(import.meta.dirname, '../../../apps/web/src');
/** An export of the app. A variable path: the app's own tsconfig checks the file, not this suite's. */
const from = async <T>(path: string, name: string) => ((await import(join(src, path))) as Record<string, T>)[name] as T;
type Loader = (...args: unknown[]) => Promise<never>;
const load = async <T>(path: string, name: string, ...args: unknown[]): Promise<T> =>
  (await from<Loader>(path, name))(...args);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let gulf: string;
let jobId: string;
const personId = async (name: string) =>
  (
    await admin.execute<{ id: string }>(
      sql`select a.person_id as id from intake.application a join candidates.person p on p.id = a.person_id
        where a.job_id = ${jobId} and p.display_name = ${name}`,
    )
  )[0]?.id ?? '';

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const urlFor = (role: string) =>
    `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  web.db = app;
  gulf = await seedDemo(app, { appEnv: 'local' });
  const [owner] = await admin.execute<{ id: string }>(
    sql`select user_id as id from workspaces.member where workspace_id = ${gulf} and role in ('owner', 'admin') limit 1`,
  );
  web.userId = owner?.id ?? '';
  const [job] = await admin.execute<{ id: string }>(
    sql`select id from jobs.job where workspace_id = ${gulf} and title = 'Senior AI Engineer'`,
  );
  jobId = job?.id ?? '';
}, 300_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const inWorkspace = async <T>(fn: (ctx: WorkspaceContext) => Promise<T>): Promise<T> => {
  const run = await from<(f: typeof fn) => Promise<{ value: T }>>('server/workspace.ts', 'inActiveWorkspace');
  return (await run(fn)).value;
};
const contract = async <T>(file: string, name: string) => (await from<() => T>(`server/${file}.ts`, name))();

type Row = { personId: string; hired?: true; request?: string; stage: string };
type Evidence = { rows: { personId: string; request?: { status: string } }[] };

/** What each page says of the person on the job, in one vocabulary. A page that does not list them says 'not listed'. */
async function everyPage(id: string, packId?: string) {
  const nextOf = await from<(row: Row) => { kind: string } | null>(
    'features/ranking/domain/nextAction.ts',
    'nextAction',
  );
  const hiredOr = (row: Row | undefined) =>
    !row ? 'not listed' : row.hired && nextOf(row) === null ? 'hired' : `in process: ${nextOf(row)?.kind ?? 'no step'}`;

  const people = await load<{ people: { personId: string; job: { jobId: string; row: Row } }[] }>(
    'features/people/services/loadPeople.ts',
    'loadPeople',
  );
  const onCandidates = people.people.find((p) => p.personId === id);
  const groupOf = await from<(row: unknown) => string | null>('features/people/domain/people.ts', 'stageGroup');

  const inbox = await load<{ rows: { personId: string }[] }>('features/inbox/services/loadInbox.ts', 'loadInbox', {
    needsLook: true,
  });
  const interviews = await load<{ completed: { applicationId: string; nextRound: unknown }[] }>(
    'features/interviews/services/loadInterviews.ts',
    'loadInterviews',
  );
  // By application: an interview keeps the id of the person it was held with, a merged one's too.
  const [application] = await admin.execute<{ id: string }>(
    sql`select id from intake.application where job_id = ${jobId} and person_id = ${id}`,
  );
  const held = interviews.completed.filter((i) => i.applicationId === application?.id);

  const evidence = await load<Evidence>('features/job-evidence/services/loadJobEvidence.ts', 'loadJobEvidence', jobId);
  const groupOfRequest = await from<(row: unknown) => string | null>(
    'features/job-evidence/domain/jobEvidence.ts',
    'requestGroup',
  );
  const onEvidence = evidence.rows.find((r) => r.personId === id);

  const ranking = await load<{ rows: Row[] }>('features/ranking/services/loadRanking.ts', 'loadRanking', jobId);
  const profile = await load<{ hired?: true }>(
    'features/evidence-profile/services/loadProfile.ts',
    'loadProfile',
    id,
    jobId,
  );
  const desk = await load<{ jobs: { jobId: string; stages: { hired: number } }[] }>(
    'features/desk/services/loadDesk.ts',
    'loadDesk',
  );
  const value = await load<{ metrics: { thin: { candidates: { candidateId: string }[] }[] } }>(
    'features/insights/services/loadValue.ts',
    'loadValue',
    new Date(),
  );
  const pack = packId
    ? await load<{ others: number; members: { name: string | null; decision: string | null }[] }>(
        'features/decision-pack/services/loadPack.ts',
        'loadPack',
        jobId,
        packId,
      )
    : null;
  return {
    pack: pack?.members.map((m) => `${m.name}: ${m.decision}`),
    others: pack?.others,
    candidates: hiredOr(onCandidates?.job.row),
    pipeline: onCandidates ? groupOf(onCandidates) : 'not listed',
    inbox: inbox.rows.some((r) => r.personId === id) ? 'in process: new' : 'not listed',
    interviews: held.some((i) => i.nextRound) ? 'in process: next round' : 'no next round',
    evidence: onEvidence ? groupOfRequest(onEvidence) : 'not listed',
    ranking: hiredOr(ranking.rows.find((r) => r.personId === id)),
    profile: profile.hired ? 'hired' : 'in process',
    desk: desk.jobs.find((j) => j.jobId === jobId)?.stages.hired,
    value: value.metrics.thin.some((c) => c.candidates.some((p) => p.candidateId === id)) ? 'ask them' : 'not asked',
  };
}
const HIRED = {
  pack: ['Priya Nair: hire'],
  others: 9,
  candidates: 'hired',
  pipeline: 'hired',
  inbox: 'not listed',
  interviews: 'no next round',
  evidence: null,
  ranking: 'hired',
  profile: 'hired',
  desk: 1,
  value: 'not asked',
};

const ask = async (who: string, status: 'draft' | 'sent' | 'answered') => {
  await admin.execute(sql`delete from evidence.request where candidate_id = ${who} and job_id = ${jobId}`);
  await admin.execute(sql`insert into evidence.request
    (id, workspace_id, candidate_id, job_id, requested_by, status, sent_at, created_at)
    values (gen_random_uuid(), ${gulf}, ${who}, ${jobId}, ${web.userId}, ${status},
      ${status === 'draft' ? null : '2026-11-20T09:00:00Z'}, '2026-11-20T08:00:00Z')`);
};
const merge = async (survivor: string, merged: string) => {
  const candidates = await contract<CandidatesContract>('people', 'getCandidates');
  return inWorkspace((ctx) => candidates.mergePeople(ctx, survivor, merged, 'Synthetic: the same person'));
};

const holdRound = (who: string, round: number) =>
  admin.execute(sql`insert into interviews.interview
    (id, workspace_id, application_id, job_id, candidate_id, round, interviewer_user_id, status, rubric_version_id,
     competency_ids, created_by, created_at, scheduled_at)
    select gen_random_uuid(), ${gulf}, a.id, ${jobId}, ${who}, ${round}, ${web.userId}, 'completed',
      (select id from jobs.rubric_version where job_id = ${jobId} limit 1), '{}'::uuid[], ${web.userId},
      '2026-11-20T09:00:00Z', '2026-11-20T09:00:00Z'
    from intake.application a where a.job_id = ${jobId} and a.person_id = ${who}`);

describe('Scenario: People on hold and advanced read the same', () => {
  // A hold keeps its stage (intake's consumer moves none), so its person still waits on a decision everywhere.
  it.each([
    ['on hold after Round 1', 'Daniel Novak', 'hold', 'interview', 'in process: recordDecision'],
    ['advanced after Round 1', 'Rana Malik', 'advance', 'round2_shortlist', 'in process: schedule'],
  ] as const)('%s', async (_case, name, decision, stage, step) => {
    const who = await personId(name);
    await admin.execute(sql`delete from interviews.interview where candidate_id = ${who}`);
    await holdRound(who, 1);
    const decisions = await contract<DecisionsContract>('decisions', 'getDecisions');
    const note = 'Synthetic: decided for the test';
    const { packId } = await inWorkspace((ctx) =>
      decisions.createPack(ctx, { jobId, name: `For ${decision}`, reason: note, members: [{ candidateId: who }] }),
    );
    await inWorkspace((ctx) =>
      decisions.recordDecisions(ctx, { packId, decisions: [{ candidateId: who, decision, note }] }),
    );
    await admin.execute(
      sql`update intake.application set stage = ${stage} where job_id = ${jobId} and person_id = ${who}`,
    );
    expect(await everyPage(who, packId)).toMatchObject({
      pack: [`${name}: ${decision}`],
      candidates: step,
      ranking: step,
      pipeline: 'interview',
      interviews: 'in process: next round',
      profile: 'in process',
      inbox: 'not listed',
      desk: 0,
    });
  });
});

// R7; the person read and not assessed is in loadJobEvidence.test.ts.
it('Scenario: R7 Evidence lists everyone on the job once', async () => {
  const evidence = await load<Evidence & { waiting: { personId: string }[] }>(
    'features/job-evidence/services/loadJobEvidence.ts',
    'loadJobEvidence',
    jobId,
  );
  const listed = [...evidence.rows, ...evidence.waiting].map((p) => p.personId);
  expect(listed).toHaveLength(10);
  expect(new Set(listed).size).toBe(10);
});

const planned = (name: string) => ({ name, format: 'video_call' as const, competencyIds: [] });

describe('Scenario: R1 A hired person is not in process anywhere', () => {
  let priya: string;
  let packId: string;
  beforeAll(async () => {
    priya = await personId('Priya Nair');
    // Rounds 1 and 2 held, on a plan of three: what "Plan Round 3" was offered on.
    await admin.execute(sql`delete from interviews.interview where candidate_id = ${priya}`);
    for (const round of [1, 2]) await holdRound(priya, round);
    const interviews = await contract<InterviewsContract>('interviews', 'getInterviews');
    await inWorkspace((ctx) =>
      interviews.saveRoundPlan(ctx, jobId, [planned('Round 1'), planned('Round 2'), planned('Round 3')]),
    );
    const decisions = await contract<DecisionsContract>('decisions', 'getDecisions');
    const reason = 'Synthetic: strongest on the two heaviest competencies';
    ({ packId } = await inWorkspace((ctx) =>
      decisions.createPack(ctx, { jobId, name: 'Final shortlist', reason, members: [{ candidateId: priya }] }),
    ));
    await inWorkspace((ctx) =>
      decisions.recordDecisions(ctx, { packId, decisions: [{ candidateId: priya, decision: 'hire', note: reason }] }),
    );
    // What intake's DecisionsRecorded.v1 consumer does in the worker (record-decisions.test.ts proves it).
    await admin.execute(
      sql`update intake.application set stage = 'round2_shortlist' where job_id = ${jobId} and person_id = ${priya}`,
    );
  });

  it('every page reads the hire', async () => {
    expect(await everyPage(priya, packId)).toEqual(HIRED);
  });

  it('and still does once her record is merged into an earlier one', async () => {
    const survivor = crypto.randomUUID();
    await admin.execute(sql`insert into candidates.person
      (id, workspace_id, display_name, emails, phones, synthetic, created_at)
      values (${survivor}, ${gulf}, 'Priya Nair', '{}', '{}', true, '2026-01-01T00:00:00Z')`);
    await merge(survivor, priya);
    // What the worker's new assessment of the merged person leaves: her result under the record that stays.
    await admin.execute(sql`update assessment.result set candidate_id = ${survivor} where candidate_id = ${priya}`);
    expect(await everyPage(survivor, packId)).toEqual(HIRED);
  });
});

const pages = async (id: string) => {
  const evidence = await load<Evidence>('features/job-evidence/services/loadJobEvidence.ts', 'loadJobEvidence', jobId);
  const ranking = await load<{ rows: Row[] }>('features/ranking/services/loadRanking.ts', 'loadRanking', jobId);
  const people = await load<{ people: { personId: string; job: { row: Row } }[] }>(
    'features/people/services/loadPeople.ts',
    'loadPeople',
  );
  const profile = await load<{ state: string | null }>(
    'features/evidence-requests/services/loadRequestStatus.ts',
    'loadRequestStatus',
    id,
    jobId,
  );
  return {
    evidence: evidence.rows.find((r) => r.personId === id)?.request?.status,
    ranking: ranking.rows.find((r) => r.personId === id)?.request,
    candidates: people.people.find((p) => p.personId === id)?.job.row.request,
    profile: profile.state,
  };
};

const statusOf = async (who: string) =>
  (
    await admin.execute<{ status: string }>(
      sql`select status from evidence.request where candidate_id = ${who} and job_id = ${jobId}`,
    )
  )[0]?.status;

describe("Scenario: R2 A merged person's answered request", () => {
  const answered = { evidence: 'answered', ranking: 'answered', candidates: 'answered', profile: 'answered' };

  it('moves with them when the record that stays was never asked', async () => {
    const [maria, omar] = [await personId('Maria Santos'), await personId('Omar Al Suwaidi')];
    await admin.execute(sql`delete from evidence.request where candidate_id = ${maria}`);
    await ask(omar, 'answered');
    await merge(maria, omar);
    expect(await pages(maria)).toEqual(answered);
    const decisions = await contract<DecisionsContract>('decisions', 'getDecisions');
    const { packId } = await inWorkspace((ctx) =>
      decisions.createPack(ctx, {
        jobId,
        name: 'For Maria',
        reason: 'Synthetic: for the test',
        members: [{ candidateId: maria }],
      }),
    );
    // And through every page: her answer is the next thing to review, and nobody asks her again.
    expect(await everyPage(maria, packId)).toMatchObject({
      pack: ['Maria Santos: null'],
      // In a pack waiting for its decision, that is the next step on every list.
      candidates: 'in process: openPack',
      ranking: 'in process: openPack',
      pipeline: 'decision',
      inbox: 'in process: new',
      evidence: 'replied',
      interviews: 'no next round',
      profile: 'in process',
      // The one hire on the job is Priya's; whom to ask lists those with a gap, and she is not hired.
      desk: 1,
      value: 'ask them',
    });
  });

  it.each(['draft', 'sent'] as const)(
    'wins over a request still %s on the record that stays, and undo gives each back',
    async (status) => {
      const [fatima, daniel] = [await personId('Fatima Al Hammadi'), await personId('Daniel Novak')];
      await ask(fatima, status);
      await ask(daniel, 'answered');
      const { mergeId } = await merge(fatima, daniel);
      expect(await pages(fatima)).toEqual(answered);
      const candidates = await contract<CandidatesContract>('people', 'getCandidates');
      await inWorkspace((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: two people after all'));
      expect((await pages(fatima)).evidence).toBe(status);
      expect((await pages(daniel)).evidence).toBe('answered');
    },
  );

  it('goes home on undo when the person who stayed was asked again since', async () => {
    const [fatima, daniel] = [await personId('Fatima Al Hammadi'), await personId('Daniel Novak')];
    await ask(fatima, 'sent');
    await ask(daniel, 'answered');
    const own = async (who: string) => [
      ...(await admin.execute<{ id: string; status: string }>(
        sql`select id, status from evidence.request where candidate_id = ${who} and job_id = ${jobId} order by created_at`,
      )),
    ];
    const [[first], [theirs]] = [await own(fatima), await own(daniel)];
    const { mergeId } = await merge(fatima, daniel);
    // Each proves a GitHub account through their own request while the two are one person: a proof is kept under the
    // person its request is on at the time.
    for (const [request, on, login] of [
      [theirs?.id ?? '', fatima, 'daniel-novak'],
      [first?.id ?? '', daniel, 'fatima-hammadi'],
    ]) {
      await admin.execute(sql`insert into evidence.github_proof_state (workspace_id, request_id, state_hash, expires_at, used_at)
        values (${gulf}, ${request}, ${crypto.randomUUID().replaceAll('-', '').repeat(2)}, '2026-11-22T09:00:00Z', '2026-11-22T09:00:00Z')`);
      await admin.execute(sql`insert into evidence.github_proof (workspace_id, candidate_id, request_id, account_id, login, proven_at)
        values (${gulf}, ${on}, ${request}, 4242, ${login}, '2026-11-22T09:00:00Z')`);
    }
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${theirs?.id ?? ''}`);
    await admin.execute(sql`insert into evidence.request
      (id, workspace_id, candidate_id, job_id, requested_by, status, sent_at, created_at)
      values (gen_random_uuid(), ${gulf}, ${fatima}, ${jobId}, ${web.userId}, 'sent', '2026-11-22T09:00:00Z', '2026-11-22T08:00:00Z')`);
    const candidates = await contract<CandidatesContract>('people', 'getCandidates');
    await inWorkspace((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: two people after all'));
    expect(await own(daniel)).toEqual([{ id: theirs?.id, status: 'closed' }]);
    const proofs = await admin.execute<{ candidate_id: string; login: string }>(
      sql`select candidate_id, login from evidence.github_proof where login in ('daniel-novak', 'fatima-hammadi') order by login`,
    );
    expect([...proofs]).toEqual([
      { candidate_id: daniel, login: 'daniel-novak' },
      { candidate_id: fatima, login: 'fatima-hammadi' },
    ]);
    expect(await own(fatima)).toEqual([
      { id: first?.id, status: 'closed' },
      { id: expect.any(String), status: 'sent' },
    ]);
  });

  it('with two records merged into one person, is undone newest first', async () => {
    const [fatima, daniel, rana] = [
      await personId('Fatima Al Hammadi'),
      await personId('Daniel Novak'),
      await personId('Rana Malik'),
    ];
    await ask(fatima, 'draft');
    await ask(daniel, 'sent');
    await ask(rana, 'answered');
    const older = await merge(fatima, daniel);
    const newer = await merge(fatima, rana);
    const candidates = await contract<CandidatesContract>('people', 'getCandidates');
    const undo = (mergeId: string) =>
      inWorkspace((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: different people after all'));
    await expect(undo(older.mergeId)).rejects.toMatchObject({ code: 'undo_blocked' });
    await undo(newer.mergeId);
    await undo(older.mergeId);
    expect([await statusOf(fatima), await statusOf(daniel), await statusOf(rana)]).toEqual([
      'draft',
      'sent',
      'answered',
    ]);
  });
});
