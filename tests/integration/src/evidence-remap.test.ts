import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createAiClient, fakeProvider, MAP_TO_COMPETENCY_VERSION, memoryTokenBudget } from '@credalent/ai';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment, createAssessmentHandlers } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb, uuidv7, withWorkspace, type Db, type Envelope, type Tx } from '@credalent/db';
import { createConsumer, limiter, type Delivery, type Handler } from '@credalent/db/consumer';
import { newEnvelope } from '@credalent/db/outbox';
import { createRelay } from '@credalent/db/relay';
import { EvidenceMappedV1, EvidenceMappingRequestedV1, type EvidenceContract } from '@credalent/evidence';
import {
  createEvidence,
  createEvidenceMappingHandlers,
  createMappingRemapSweep,
  readEvidenceForJobAsSystem,
  readInspectedItemIdsAsSystem,
} from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  createApplicationReads,
  createIntake,
  readApplicationsInPlayAsSystem,
  readApplicationStageAsSystem,
} from '@credalent/intake/composition';
import type { JobsContract, SkillRequirement } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { log } from '@credalent/observability';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { MockLanguageModelV4 } from 'ai/test';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-744 against real PostgreSQL (as aivera_app): after the mapping method changes, the worker's start-up sweep maps
// everyone in play again. Real jobs, intake, evidence and assessment; the model is a fake that records what it is sent.
// Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const START = Date.parse('2026-12-25T09:00:00.000Z');
const COMMITS = 'authored 412 of 460 commits';
const CV_LINE = 'cut cost per request by 40%';
const DELAY_MS = 10 * 60_000;
const REFUSAL = JSON.stringify({
  error: { code: 'content_filter', innererror: { content_filter_result: { jailbreak: { filtered: true } } } },
});

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let candidates: CandidatesContract;
let evidence: EvidenceContract;
let assessment: AssessmentContract;
let mappingHandlers: Handler<unknown>[];
let consumers: Record<string, ReturnType<typeof createConsumer>>;
let minutes = 0;
const clock = () => new Date(START + minutes * 60_000);
/** Which competency each quote backs, set by `approvedJob`. */
let competencyOf: Record<string, string> = {};
/** The source blocks of each mapping request. */
let sent: string[] = [];
let budgetSpent = false;
let failures: number[] = [];
let refused = false;
let scheduled: { type: string; at: Date }[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: ALEX }, workspaceId, fn);
const rows = async (query: SQL) => [...(await admin.execute<Record<string, unknown>>(query))];

const newWorkspace = async (name: string) =>
  (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX }))
    .id;

const newJob = async (w: string) =>
  (
    await as(w, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Synthetic.',
        synthetic: true,
      }),
    )
  ).id;

const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: 'A repository or a document',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
});

/** A job whose rubric is approved: Retrieval, backed by the repository, and Cost, backed by the CV. */
const approvedJob = async (w: string, skills: SkillRequirement[] = []) => {
  const jobId = await newJob(w);
  const saved = await as(w, (ctx) =>
    jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships.',
      competencies: [competency('Retrieval', 60), competency('Cost', 40)],
      skills,
    }),
  );
  const submitted = await as(w, (ctx) => jobs.submitRubric(ctx, saved.id));
  await as(w, (ctx) =>
    jobs.approveRubric(ctx, submitted.id, 'Synthetic: approved for the test.', { revision: submitted.revision }),
  );
  const [retrieval, cost] = await rows(
    sql`select id from jobs.competency where rubric_version_id = ${submitted.id} order by position`,
  );
  competencyOf = { [COMMITS]: String(retrieval?.['id']), [CV_LINE]: String(cost?.['id']) };
  return jobId;
};

const person = (name: string) => ({
  displayName: name,
  identifiers: [{ type: 'email' as const, value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
  synthetic: true,
});

const apply = (w: string, jobId: string, name: string) =>
  as(w, (ctx) => intake.receiveApplication(ctx, { jobId, person: person(name), source: 'recruiter' }));

/** Tells one person's sources from another's: the model sees names redacted. */
const tagOf = (name: string) => `ref ${[...name].reduce((n, c) => n + c.charCodeAt(0), 0)}`;

/** An applicant with a repository (when asked for) and a CV line recorded. */
const applicant = async (w: string, jobId: string, name: string, sources: ('repository' | 'cv')[] = ['cv']) => {
  const { personId } = await apply(w, jobId, name);
  for (const kind of sources)
    await as(w, (ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind,
          label: kind === 'cv' ? 'CV' : 'llm-eval-harness',
          url: kind === 'cv' ? null : 'https://code.credalent.example/llm-eval-harness',
          blobFileId: null,
          capturedAt: clock(),
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: `${kind === 'cv' ? CV_LINE : COMMITS}, ${tagOf(name)}`,
            excerptSpan: null,
            provenance: kind === 'cv' ? 'claim' : 'submitted',
            strength: 'supporting',
            limit: 'Synthetic.',
          },
        ],
        synthetic: true,
      }),
    );
  return personId;
};

const deliver = async (envelope: Envelope, deliveryCount = 1) => {
  const settled: string[] = [];
  const delivery: Delivery = {
    body: envelope,
    deliveryCount,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  const queue = envelope.type === EvidenceMappedV1.type ? 'assessment' : 'evidence';
  await consumers[queue]?.handle(delivery);
  return settled;
};

/** What the relay sends now, of the two events these scenarios consume. */
async function relay(): Promise<Envelope[]> {
  const out: Envelope[] = [];
  await createRelay({
    db: relayDb,
    schemas: ['evidence'],
    queueFor: () => 'evidence',
    send: async (_queue, envelope) => void out.push(envelope),
    now: clock,
  })();
  const consumed: string[] = [EvidenceMappingRequestedV1.type, EvidenceMappedV1.type];
  return out.filter((e) => consumed.includes(e.type));
}

const drain = async () => {
  for (let batch = await relay(); batch.length; batch = await relay()) for (const e of batch) await deliver(e);
};

/** Marks everything queued so far as sent, so only what a scenario queues is delivered. */
const seal = () =>
  Promise.all(
    ['jobs', 'intake', 'evidence', 'candidates'].map((schema) =>
      admin.execute(sql.raw(`update ${schema}.outbox set sent_at = now() where sent_at is null`)),
    ),
  );

/** A first mapping and assessment by the current method, as before the release. */
const assessed = async (w: string, candidateId: string, jobId: string) => {
  await seal();
  await deliver(
    newEnvelope(EvidenceMappingRequestedV1, {
      workspaceId: w,
      payload: { candidateId, jobId },
      occurredAt: clock(),
    }),
  );
  await drain();
};

/** Makes the candidate's runs look made by an earlier method: its repository link a claim, no source reusable. */
const byAnEarlierMethod = async (candidateId: string) => {
  await admin.execute(sql`update evidence.item set provenance = 'claim', strength = 'supporting' where candidate_id = ${candidateId}
    and mapping_id is not null`);
  await admin.execute(sql`update evidence.mapping set digest = 'old', sources =
    (select coalesce(jsonb_agg(s || '{"fingerprint":"old"}'), '[]') from jsonb_array_elements(sources) s)
    where candidate_id = ${candidateId}`);
  // Scored from what that method stored.
  await rescored(candidateId);
};

/** Scores the candidate from what is stored now, as their newest run's event does. */
const rescored = async (candidateId: string) => {
  await deliver(
    newEnvelope(EvidenceMappedV1, {
      workspaceId: String(
        (await rows(sql`select workspace_id as w from evidence.mapping where candidate_id = ${candidateId}`))[0]?.['w'],
      ),
      payload: (
        await rows(sql`select jsonb_build_object('candidateId', candidate_id, 'jobId', job_id, 'rubricVersionId',
          rubric_version_id, 'mappingId', id) as p from evidence.mapping where candidate_id = ${candidateId}
          order by created_at desc limit 1`)
      )[0]?.['p'] as never,
      occurredAt: clock(),
    }),
  );
};

/** The workspaces the next sweep goes through. */
let swept: string[] = [];
/** What the sweep's read of applications returned, per workspace it ran in. */
let read: Record<string, string[]> = {};
const sweep = (
  applicationsInPlay: (tx: Tx, workspaceId: string) => Promise<{ candidateId: string; jobId: string }[]> = (tx, w) =>
    readApplicationsInPlayAsSystem(tx, w),
) =>
  createMappingRemapSweep({
    db: app,
    workspaceIds: async () => swept,
    applicationsInPlay,
    jobOf: readJobAsSystem,
    approvedRubric: createApprovedRubricReads().approvedRubric,
    now: clock,
  })();

const requests = async (w: string) =>
  (
    await rows(sql`select payload->>'candidateId' as c from evidence.outbox where workspace_id = ${w}
      and dedupe_key like 'mapping:method:%' order by payload->>'candidateId'`)
  ).map((r) => String(r['c']));
const runs = (candidateId: string) =>
  rows(sql`select prompt_version from evidence.mapping where candidate_id = ${candidateId} order by created_at, id`);
const scoreEntries = async (w: string, candidateId: string) =>
  (await audit.listFor(w, { type: 'candidate', id: candidateId })).filter((e) => e.action === 'score.changed');
const failureOf = async (candidateId: string) =>
  (await rows(sql`select reason from evidence.mapping_failure where candidate_id = ${candidateId}`))[0]?.['reason'];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  audit = createAudit(app, clock);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, clock);
  candidates = createCandidates(workspaces, clock);
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, clock);
  evidence = createEvidence(workspaces, audit, clock, async (_ctx, _candidateId, jobId) => ({ jobId }));
  assessment = createAssessment(workspaces, audit, jobs, clock);
  const fake = fakeProvider();
  mappingHandlers = createEvidenceMappingHandlers({
    jobOpen: async () => true,
    ai: createAiClient({
      provider: {
        ...fake,
        languageModel: (d) => {
          const model = fake.languageModel(d) as MockLanguageModelV4;
          return Object.assign(model, {
            doGenerate: async (options: Parameters<typeof model.doGenerate>[0]) => {
              const asked = JSON.stringify(options.prompt);
              const sources = asked.slice(asked.lastIndexOf('Sources:\\n'));
              if (asked.includes("You map a job candidate's evidence")) sent.push(sources);
              const links = [COMMITS, CV_LINE].flatMap((quote) =>
                sources.includes(quote)
                  ? [
                      {
                        competencyId: competencyOf[quote],
                        strength: 'medium',
                        label: quote === CV_LINE ? 'claim' : 'submitted',
                        level: 3,
                        limit: 'Synthetic.',
                        citations: [{ sourceId: 'S1', quote }],
                      },
                    ]
                  : [],
              );
              const scripted = fakeProvider({
                completion: JSON.stringify({ links, changes: [] }),
                failures,
                ...(refused && { fixtures: [{ when: 'S1', status: 400, body: REFUSAL }] }),
              }).languageModel(d) as MockLanguageModelV4;
              return scripted.doGenerate(options);
            },
          });
        },
      },
      budget: {
        spentToday: async () => ({ spent: budgetSpent ? 10_000_000 : 0, limit: 10_000_000 }),
        add: async () => {},
      },
      sleep: async () => {},
    }),
    ...createApprovedRubricReads(),
    applications: createApplicationReads(),
    applicationOf: readApplicationStageAsSystem,
    readPerson: readPersonAsSystem,
    scheduler: {
      schedule: async (_queue, envelope, at) => (scheduled.push({ type: envelope.type, at }), '1'),
      cancel: async () => undefined,
    },
    now: clock,
  });
  const consumer = (queue: string, handlers: Handler<unknown>[]) =>
    createConsumer({ db: app, queue, handlers, now: clock, slots: limiter(3) });
  consumers = {
    evidence: consumer('evidence', mappingHandlers),
    assessment: consumer(
      'assessment',
      createAssessmentHandlers({
        jobOpen: async () => true,
        audit,
        ...createApprovedRubricReads(),
        evidenceForJob: readEvidenceForJobAsSystem,
        applications: createApplicationReads(),
        identifiersOf: async () => null,
        now: clock,
      }),
    ),
  };
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await relayDb?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  await seal();
  minutes += 60;
  sent = [];
  scheduled = [];
  swept = [];
  read = {};
  failures = [];
  budgetSpent = false;
  refused = false;
});

describe('Feature: every candidate is graded by the current mapping method (AIV-P1-744)', () => {
  // SAFETY: mutation check: REMAP_DELAY_MS set to 0 -> this test failed (the request was delivered at once)
  it('Scenario: a candidate mapped under an old method is mapped again with no one pressing anything, and only after the previous worker is gone', async () => {
    const w = await newWorkspace('Meridian Talent');
    const job = await approvedJob(w);
    const daniel = await applicant(w, job, 'Daniel Novak', ['repository', 'cv']);
    const priya = await applicant(w, job, 'Priya Nair');
    await assessed(w, daniel, job);
    await assessed(w, priya, job);
    await byAnEarlierMethod(daniel);
    await seal();
    const before = await as(w, (ctx) => assessment.getLatestAssessment(ctx, daniel, job));
    expect(before?.backedScore).toBe(0);
    const priyaBefore = { runs: (await runs(priya)).length, scores: (await scoreEntries(w, priya)).length };
    const untouched = () =>
      rows(sql`select (select jsonb_agg(stage order by id) from intake.application where workspace_id = ${w}) as stages,
        (select count(*) from evidence.request where workspace_id = ${w}) as evidence_requests,
        (select count(*) from notifications.outbox where workspace_id = ${w}) as emails,
        (select count(*) from decisions.outbox where workspace_id = ${w}) as decisions`);
    const stateBefore = await untouched();

    minutes += 60;
    sent = [];
    swept = [w];
    expect(await sweep()).toEqual({ workspaces: 1, requested: 2, failed: 0 });
    // The previous release's worker is still consuming: nothing is delivered to it.
    minutes += 1;
    expect(await relay()).toEqual([]);
    // It maps her once more the old way; that run must not serve the request.
    await deliver(
      newEnvelope(EvidenceMappingRequestedV1, {
        workspaceId: w,
        payload: { candidateId: daniel, jobId: job },
        occurredAt: clock(),
      }),
    );
    await seal();
    await admin.execute(sql`update evidence.outbox set sent_at = null where dedupe_key like 'mapping:method:%'
      and workspace_id = ${w}`);
    await byAnEarlierMethod(daniel);
    const scoresBefore = (await scoreEntries(w, daniel)).length;
    minutes += DELAY_MS / 60_000;
    sent = [];
    await drain();

    // Each of his sources in its own request; none of hers.
    expect(sent).toHaveLength(2);
    expect(sent.filter((s) => s.includes(`${COMMITS}, ${tagOf('Daniel Novak')}`) && !s.includes(CV_LINE))).toHaveLength(
      1,
    );
    expect(sent.filter((s) => s.includes(`${CV_LINE}, ${tagOf('Daniel Novak')}`) && !s.includes(COMMITS))).toHaveLength(
      1,
    );
    expect((await runs(daniel)).at(-1)).toEqual({ prompt_version: MAP_TO_COMPETENCY_VERSION });
    const after = await as(w, (ctx) => assessment.getLatestAssessment(ctx, daniel, job));
    expect(after?.backedScore).toBeGreaterThan(0);
    const ranking = await as(w, (ctx) => assessment.listRanking(ctx, job));
    expect(ranking.status === 'ranked' && ranking.rows.map((r) => [r.candidateId, r.backedScore])).toEqual([
      [daniel, after?.backedScore],
      [priya, 0],
    ]);

    // Scenario: already mapped under the current method: nothing sent (above), stored or audited.
    expect({ runs: (await runs(priya)).length, scores: (await scoreEntries(w, priya)).length }).toEqual(priyaBefore);
    // Scenario: decides nothing and is audited like any automatic assessment.
    const added = (await scoreEntries(w, daniel)).slice(scoresBefore);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ actor: { type: 'system' }, occurredAt: clock() });
    expect(added[0]?.before).toBeTruthy();
    expect(added[0]?.after).toBeTruthy();
    expect(await untouched()).toEqual(stateBefore);
  });

  // SAFETY: mutation check: `requested` counted attempts (not rows written) -> this test failed; gave the key's method part a random value -> this test failed (six requests)
  it('Scenario: restarts and two worker instances request the re-map once per pair; the next method requests it again', async () => {
    const w = await newWorkspace('Meridian Talent');
    const job = await approvedJob(w);
    const daniel = await applicant(w, job, 'Daniel Novak');
    const priya = await applicant(w, job, 'Priya Nair');
    swept = [w];
    const both = await Promise.all([sweep(), sweep()]);
    expect(both[0].requested + both[1].requested).toBe(2);
    expect(await requests(w)).toEqual([daniel, priya].toSorted());

    // Someone who applies afterwards is mapped as they arrive; the next start asks once, and that run is a no-op.
    const omar = await applicant(w, job, 'Omar Al Suwaidi');
    await assessed(w, omar, job);
    const before = { runs: await runs(omar), scores: await scoreEntries(w, omar) };
    minutes += 60;
    expect(await sweep()).toEqual({ workspaces: 1, requested: 1, failed: 0 });
    minutes += DELAY_MS / 60_000;
    sent = [];
    await drain();
    expect(sent).toEqual([]);
    expect({ runs: await runs(omar), scores: await scoreEntries(w, omar) }).toEqual(before);
    expect(await sweep()).toEqual({ workspaces: 1, requested: 0, failed: 0 });
    expect(await requests(w)).toHaveLength(3);

    // What an earlier method's sweep left (as before a MAP_TO_COMPETENCY_VERSION bump) does not stop this one.
    await admin.execute(sql`update evidence.outbox set dedupe_key = replace(dedupe_key, ${MAP_TO_COMPETENCY_VERSION},
      'evidence.mapToCompetency@0') where workspace_id = ${w}`);
    expect(await sweep()).toEqual({ workspaces: 1, requested: 3, failed: 0 });
    expect(await requests(w)).toHaveLength(6);
  });

  // SAFETY: mutation check: put back the workspace-wide "this method is already in the outbox" early return -> this test failed (the reopened job's candidate was never requested)
  it('Scenario: a job closed during the first sweep has its candidates requested at the next one after it reopens', async () => {
    const w = await newWorkspace('Meridian Talent');
    const open = await approvedJob(w);
    const daniel = await applicant(w, open, 'Daniel Novak');
    const closed = await approvedJob(w);
    const priya = await applicant(w, closed, 'Priya Nair');
    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${closed}`);
    swept = [w];
    expect(await sweep()).toEqual({ workspaces: 1, requested: 1, failed: 0 });
    expect(await requests(w)).toEqual([daniel]);

    await as(w, (ctx) => jobs.reopenJob(ctx, closed, 'Synthetic: reopened.'));
    expect(await sweep()).toEqual({ workspaces: 1, requested: 1, failed: 0 });
    expect(await requests(w)).toEqual([daniel, priya].toSorted());
  });

  // SAFETY: mutation check: ran the sweep on the superuser connection (row-level security bypassed) -> this test failed (each workspace's read returned both)
  it('Scenario: every active workspace is reached and none sees another candidates, with the workspace filter removed', async () => {
    const meridian = await newWorkspace('Meridian Talent');
    const daniel = await applicant(meridian, await approvedJob(meridian), 'Daniel Novak');
    const gulf = await newWorkspace('Gulf Talent Partners');
    const arjun = await applicant(gulf, await approvedJob(gulf), 'Arjun Menon');
    await seal();
    swept = [meridian, gulf];
    const unfiltered = async (tx: Tx, workspaceId: string) => {
      const found = [
        ...(await tx.execute<{ candidateId: string; jobId: string }>(
          sql`select person_id as "candidateId", job_id as "jobId" from intake.application`,
        )),
      ];
      read[workspaceId] = found.map((a) => a.candidateId);
      return found;
    };
    expect(await sweep(unfiltered)).toEqual({ workspaces: 2, requested: 2, failed: 0 });
    expect(read).toEqual({ [meridian]: [daniel], [gulf]: [arjun] });
    expect(await requests(meridian)).toEqual([daniel]);
    expect(await requests(gulf)).toEqual([arjun]);
    minutes += DELAY_MS / 60_000;
    await drain();
    expect(await runs(daniel)).toHaveLength(1);
    expect(await runs(arjun)).toHaveLength(1);
  });

  // SAFETY: mutation check: dropped, in turn, the held filter, the ended-stage filter and the closed-job check -> this test failed each time
  // SAFETY: mutation check: narrowed `readApplicationsInPlayAsSystem` to the stage 'new' only -> this test failed
  it('Scenario: only applications in play on open jobs with an approved rubric are mapped', async () => {
    const w = await newWorkspace('Meridian Talent');
    const job = await approvedJob(w);
    const daniel = await applicant(w, job, 'Daniel Novak');
    const inPlay = [daniel];
    for (const [name, stage] of [
      ['Priya Nair', 'in_pool'],
      ['Huda Al Mansoori', 'round2_shortlist'],
      ['Imran Qureshi', 'interview'],
    ] as const) {
      const { applicationId, personId } = await apply(w, job, name);
      await admin.execute(sql`update intake.application set stage = ${stage} where id = ${applicationId}`);
      inPlay.push(personId);
    }
    const held = await apply(w, job, 'Omar Al Suwaidi');
    await admin.execute(sql`update intake.application set held = true where id = ${held.applicationId}`);
    for (const [name, stage] of [
      ['Hana Saleh', 'withdrawn'],
      ['Arjun Menon', 'not_advanced'],
    ] as const) {
      const { applicationId } = await apply(w, job, name);
      await admin.execute(sql`update intake.application set stage = ${stage} where id = ${applicationId}`);
    }
    const removed = await apply(w, job, 'Rana Haddad');
    await admin.execute(sql`update intake.application set stage = 'removed', removed_from_stage = 'new',
      removed_by = ${ALEX}, removed_at = now(), removal_reason = 'wrong_cv' where id = ${removed.applicationId}`);
    await apply(w, await newJob(w), 'Maria Santos');
    const closed = await approvedJob(w);
    await apply(w, closed, 'Lina Haddad');
    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${closed}`);
    // Sara is in the workspace with no application.
    await as(w, (ctx) => candidates.findOrCreatePerson(ctx, person('Sara Al Qahtani')));

    swept = [w];
    expect(await sweep()).toEqual({ workspaces: 1, requested: 4, failed: 0 });
    expect(await requests(w)).toEqual(inPlay.toSorted());
  });

  it('one workspace failing to sweep does not stop the others, and is reported so the worker sweeps again', async () => {
    const meridian = await newWorkspace('Meridian Talent');
    await applicant(meridian, await approvedJob(meridian), 'Daniel Novak');
    const gulf = await newWorkspace('Gulf Talent Partners');
    const arjun = await applicant(gulf, await approvedJob(gulf), 'Arjun Menon');
    swept = [meridian, gulf];
    const result = await sweep(async (tx, w) => {
      if (w === meridian) throw new Error('synthetic failure');
      return readApplicationsInPlayAsSystem(tx, w);
    });
    expect(result).toEqual({ workspaces: 2, requested: 1, failed: 1 });
    expect(await requests(meridian)).toEqual([]);
    expect(await requests(gulf)).toEqual([arjun]);
  });

  it.each([
    'a spent daily token budget, with an older run',
    'a spent daily token budget, never mapped',
    'a failure on every delivery to the last',
    'a refusal by the content filter',
  ])('Scenario Outline: one candidate meeting %s does not stop the others', async (failure) => {
    const w = await newWorkspace('Meridian Talent');
    const job = await approvedJob(w);
    const daniel = await applicant(w, job, 'Daniel Novak');
    const priya = await applicant(w, job, 'Priya Nair');
    const older = failure.includes('older run');
    if (older) {
      await assessed(w, daniel, job);
      await byAnEarlierMethod(daniel);
      await seal();
    }
    const score = await as(w, (ctx) => assessment.getLatestAssessment(ctx, daniel, job));
    const storedRuns = (await runs(daniel)).length;
    swept = [w];
    await sweep();
    minutes += DELAY_MS / 60_000;
    scheduled = [];
    const batch = await relay();
    expect(batch).toHaveLength(2);
    for (const envelope of batch) {
      const his = (envelope.payload as { candidateId: string }).candidateId === daniel;
      budgetSpent = his && failure.includes('budget');
      failures = his && failure.includes('last') ? [503, 503, 503] : [];
      refused = his && failure.includes('filter');
      await deliver(envelope, his && failure.includes('last') ? 10 : 1);
    }
    budgetSpent = refused = false;
    failures = [];
    await drain();

    expect(await failureOf(daniel)).toBe(
      older ? undefined : failure.includes('budget') ? 'budget' : failure.includes('filter') ? 'refused' : 'failed',
    );
    expect(await runs(daniel)).toHaveLength(storedRuns);
    expect(await as(w, (ctx) => assessment.getLatestAssessment(ctx, daniel, job))).toEqual(score);
    expect(scheduled).toEqual(
      failure.includes('budget')
        ? [{ type: EvidenceMappingRequestedV1.type, at: new Date('2026-12-26T00:05:00.000Z') }]
        : [],
    );
    expect(await runs(priya)).toHaveLength(1);
  });
});

const LINES = 'read from tests/e2e/checkout.spec.ts lines 1–2';
/** A reading as stored before AIV-P1-790, at the level the model gave whatever its findings show, and scored. */
const storedReading = async (w: string, candidateId: string, jobId: string, level: number, anchorLevel: number) => {
  const itemId = uuidv7();
  const [source] = await rows(
    sql`select id from evidence.source where candidate_id = ${candidateId} and kind = 'repository'`,
  );
  const finding = {
    anchorLevel,
    observation: 'Synthetic observation.',
    path: 'tests/e2e/checkout.spec.ts',
    startLine: 1,
    endLine: 2,
    excerpt: 'synthetic-code-marker',
  };
  await admin.execute(sql`insert into evidence.item
    (id, workspace_id, source_id, candidate_id, excerpt, excerpt_span, provenance, strength, limit_statement, synthetic, created_at)
    values (${itemId}, ${w}, ${source?.['id']}, ${candidateId}, ${`Level ${level} of 5 on Cost, ${LINES}`},
      'AI reading of code', 'submitted', 'medium', 'One file read.', true, ${clock().toISOString()})`);
  await admin.execute(sql`insert into evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
    values (${w}, ${itemId}, ${jobId}, ${competencyOf[CV_LINE]}, ${Math.min(level, 4)})`);
  await admin.execute(sql`insert into evidence.code_reading
    (workspace_id, candidate_id, job_id, competency_id, source_id, status, commit_sha, level, findings, files_read,
      files_eligible, item_id, updated_at)
    values (${w}, ${candidateId}, ${jobId}, ${competencyOf[CV_LINE]}, ${source?.['id']}, 'read', 'c0de796', ${level},
      ${JSON.stringify([finding])}::jsonb, 1, 1, ${itemId}, ${clock().toISOString()})`);
  await rescored(candidateId);
  return itemId;
};
/** The reading, its item and every link the reading's items hold, as stored. */
const readingOf = async (candidateId: string) => {
  const [reading] =
    await rows(sql`select r.level, r.item_id, i.excerpt, i.strength, i.provenance, i.limit_statement as "limit"
    from evidence.code_reading r join evidence.item i on i.id = r.item_id where r.candidate_id = ${candidateId}`);
  const links = await rows(sql`select l.item_id, l.level from evidence.competency_link l join evidence.item i
    on i.id = l.item_id where i.candidate_id = ${candidateId} and i.excerpt_span = 'AI reading of code'`);
  return { ...reading, itemId: String(reading?.['item_id']), links };
};
const hessaWith = async (level: number, anchorLevel: number) => {
  const w = await newWorkspace('Meridian Talent');
  const job = await approvedJob(w);
  const hessa = await applicant(w, job, 'Hessa Al Mazrouei', ['repository', 'cv']);
  await assessed(w, hessa, job);
  const itemId = await storedReading(w, hessa, job, level, anchorLevel);
  await seal();
  minutes += 60;
  sent = [];
  return { w, job, hessa, itemId };
};
/** The worker's start after the release, and what it asks for, delivered. */
const start = async (w: string) => {
  swept = [w];
  const { requested } = await sweep();
  minutes += DELAY_MS / 60_000;
  await drain();
  return requested;
};

describe('Feature: a code reading stored before the anchor rule counts by the same rule (AIV-P1-796)', () => {
  // SAFETY: mutation check: the holdReadings call removed from mapEvidence -> both rows failed (the stored level stayed)
  // SAFETY: mutation check: `heldReadings` left out of the published event -> both rows failed (the default reason)
  it.each([
    { was: 4, anchor: 1, level: 2 },
    { was: 5, anchor: 3, level: 4 },
  ])(
    'Scenario Outline: a level $was reading on level $anchor findings counts $level, with no model call, audited once',
    async ({ was, anchor, level }) => {
      const { w, job, hessa, itemId } = await hessaWith(was, anchor);
      const before = await as(w, (ctx) => assessment.getLatestAssessment(ctx, hessa, job));
      const entries = (await scoreEntries(w, hessa)).length;
      const stageOf = () => rows(sql`select stage from intake.application where person_id = ${hessa}`);
      const stage = await stageOf();
      const runsBefore = (await runs(hessa)).length;
      const logged = [vi.spyOn(log, 'info'), vi.spyOn(log, 'warn'), vi.spyOn(log, 'error')];
      try {
        expect(await start(w)).toBe(1);
        const lines = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
        for (const leaked of ['Hessa', 'synthetic-code-marker', 'checkout.spec', 'Level ', 'score'])
          expect(lines).not.toContain(leaked);
      } finally {
        for (const spy of logged) spy.mockRestore();
      }
      expect(sent).toEqual([]);
      const held = await readingOf(hessa);
      expect(held).toMatchObject({
        level,
        excerpt: `Level ${level} of 5 on Cost, ${LINES}`,
        strength: 'medium',
        provenance: 'submitted',
        limit: 'One file read.',
        links: [{ item_id: held.itemId, level }],
      });

      // Scenario: The change is audited and the evidence stays citable.
      const added = (await scoreEntries(w, hessa)).slice(entries);
      expect(added).toHaveLength(1);
      expect(added[0]).toMatchObject({
        actor: { type: 'system' },
        occurredAt: clock(),
        note: 'Code reading level held to what its cited findings show',
      });
      const after = await as(w, (ctx) => assessment.getLatestAssessment(ctx, hessa, job));
      expect(JSON.stringify(after?.competencies)).toContain(held.itemId);
      expect(JSON.stringify(after?.competencies)).not.toContain(itemId);
      // Level 2 is under the level needed (3); level 4 is above it, so only what is cited moves.
      if (level < 3) expect(after?.backedScore).toBeLessThan(before?.backedScore ?? 0);
      else expect(after?.backedScore).toBe(before?.backedScore);
      expect(JSON.stringify(before?.competencies)).toContain(itemId);
      expect(await rows(sql`select excerpt from evidence.item where id = ${itemId}`)).toEqual([
        { excerpt: `Level ${was} of 5 on Cost, ${LINES}` },
      ]);
      // The read a decision pack makes of the items its stored summary cites.
      expect(await withWorkspace(app, w, (tx) => readInspectedItemIdsAsSystem(tx, w, [itemId]))).toEqual(
        new Set([itemId]),
      );
      expect(await stageOf()).toEqual(stage);
      const ranking = await as(w, (ctx) => assessment.listRanking(ctx, job));
      expect(ranking.status === 'ranked' && ranking.rows.map((r) => r.candidateId)).toEqual([hessa]);

      // Scenario: Applied once: a second start asks for nothing, and a further run changes and audits nothing.
      expect(await start(w)).toBe(0);
      await assessed(w, hessa, job);
      expect(await readingOf(hessa)).toEqual(held);
      expect(await scoreEntries(w, hessa)).toHaveLength(entries + 1);
      expect(await runs(hessa)).toHaveLength(runsBefore);
    },
  );

  // SAFETY: mutation check: the unchanged-level skip removed from holdReadings -> this test failed (its item was replaced)
  it('Scenarios: a supported reading, a job with no reading and another workspace are left alone', async () => {
    const { w, hessa } = await hessaWith(4, 5);
    const otherJob = await approvedJob(w);
    const omar = await applicant(w, otherJob, 'Omar Al Suwaidi', ['repository', 'cv']);
    await assessed(w, omar, otherJob);
    const gulf = await hessaWith(5, 1);
    const state = async () => ({
      hessa: [await readingOf(hessa), await scoreEntries(w, hessa)],
      omar: [await runs(omar), await scoreEntries(w, omar)],
      gulf: [await readingOf(gulf.hessa), await scoreEntries(gulf.w, gulf.hessa)],
    });
    const before = await state();
    expect(await start(w)).toBe(2);
    expect(sent).toEqual([]);
    expect(await state()).toEqual(before);
    // Row-level security alone, with no workspace filter: each workspace's connection reaches its own reading only.
    for (const [workspaceId, candidateId] of [
      [w, hessa],
      [gulf.w, gulf.hessa],
    ] as const)
      expect(
        await withWorkspace(app, workspaceId, async (tx) => [
          ...(await tx.execute(sql`update evidence.code_reading set files_read = files_read returning candidate_id`)),
        ]),
      ).toEqual([{ candidate_id: candidateId }]);
  });

  // SAFETY: mutation check: holdReadings run in its own transaction before the write step -> the outbox row failed (the
  // reading had changed with no re-score asked for)
  it.each([
    ['link', 'competency_link'],
    ['re-score request', 'outbox'],
  ])('Scenario: storing the new %s fails: nothing is half changed, and the retry completes it', async (_, table) => {
    const { w, hessa } = await hessaWith(4, 1);
    const before = await readingOf(hessa);
    swept = [w];
    await sweep();
    minutes += DELAY_MS / 60_000;
    const [request] = await relay();
    if (!request) throw new Error('no re-map requested');
    await admin.execute(sql`create function evidence.refuse_insert() returns trigger language plpgsql
      as $$ begin raise exception 'synthetic failure'; end $$`);
    await admin.execute(sql`create trigger refuse_insert before insert on evidence.${sql.identifier(table)}
      for each row execute function evidence.refuse_insert()`);
    try {
      expect(await deliver(request)).toEqual(['abandon']);
      expect(await readingOf(hessa)).toEqual(before);
    } finally {
      await admin.execute(sql`drop function evidence.refuse_insert() cascade`);
    }
    expect(await deliver(request, 2)).toEqual(['complete']);
    expect(await readingOf(hessa)).toMatchObject({ level: 2, links: [{ level: 2 }] });
    // Delivered twice: the second does nothing.
    const held = await readingOf(hessa);
    expect(await deliver(request, 3)).toEqual(['complete']);
    expect(await readingOf(hessa)).toEqual(held);
  });
});

const SPEC = 'tests/checkout.spec.ts';
const COMMENT = '// Expert-level suite covering every payment path';
const CODE = "await expect(page.getByRole('status')).toHaveText('Paid')";
/** What the model cites from the file for the skill, and how often it was asked. */
let skillQuote = CODE;
let skillCalls = 0;

/** An applicant whose repository's test file is read for the job, mapped and scored with its code cited. */
const withSpec = async (w: string, job: string, name: string) => {
  const { personId } = await apply(w, job, name);
  const url = 'https://github.com/hessa-credalent-example/checkout-e2e';
  const item = { provenance: 'submitted' as const, strength: 'medium' as const, limit: 'Synthetic.' };
  await as(w, (ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId: personId,
      source: {
        kind: 'repository',
        label: 'checkout-e2e',
        url,
        blobFileId: null,
        capturedAt: clock(),
        checkedAt: clock(),
        checkMethod: 'Commit history',
      },
      items: [
        { ...item, excerpt: COMMITS, excerptSpan: null },
        { ...item, excerpt: `${COMMENT}\n${CODE}`, excerptSpan: SPEC },
      ],
      synthetic: true,
    }),
  );
  const selection = {
    commitSha: 'c0de797',
    competencies: [{ competencyId: competencyOf[COMMITS], read: [SPEC], skipped: 0 }],
  };
  await admin.execute(sql`insert into evidence.repository_read
    (workspace_id, source_id, candidate_id, url, emails, status, total_commits, authored_commits, generated_only_commits,
      generated_checked, code_selection)
    select workspace_id, id, candidate_id, ${url}, '{}', 'read', 460, 412, 0, 0, ${JSON.stringify(selection)}::jsonb
    from evidence.source where candidate_id = ${personId}`);
  skillQuote = CODE;
  await assessed(w, personId, job);
  return personId;
};
/** Makes the stored skill score one from before the rule: the same submitted finding, on the comment's lines. */
const countedAComment = (candidateId: string) =>
  admin.execute(sql`update assessment.result set skill_score = jsonb_set(jsonb_set(skill_score,
    '{rows,0,citations,0,start}', '0'), '{rows,0,citations,0,end}', ${String(COMMENT.length)}::jsonb)
    where candidate_id = ${candidateId}`);
const skillOf = async (w: string, candidateId: string, job: string) =>
  (await as(w, (ctx) => assessment.getLatestAssessment(ctx, candidateId, job)))?.skillScore;

/** A job as `approvedJob`, whose guide also asks for Playwright. */
const skilledJob = (w: string) =>
  approvedJob(w, [
    {
      source: 'platform',
      skillKey: 'playwright',
      type: 'mandatory',
      levelNeeded: 4,
      weightPercent: 100,
      competencies: ['Retrieval'],
    },
  ]);

describe('Feature: a quoted comment is a claim for people whose skills are already scored (AIV-P1-797)', () => {
  beforeAll(() => {
    const fake = fakeProvider();
    consumers['assessment'] = createConsumer({
      db: app,
      queue: 'assessment',
      now: clock,
      slots: limiter(3),
      handlers: createAssessmentHandlers({
        jobOpen: async () => true,
        audit,
        ...createApprovedRubricReads(),
        evidenceForJob: readEvidenceForJobAsSystem,
        applications: createApplicationReads(),
        identifiersOf: async () => ({ names: ['Hessa Al Mazrouei'], emails: [], phones: [] }),
        now: clock,
        ai: createAiClient({
          budget: memoryTokenBudget(),
          sleep: async () => {},
          provider: {
            ...fake,
            languageModel: (d) => {
              const model = fake.languageModel(d) as MockLanguageModelV4;
              return Object.assign(model, {
                doGenerate: async (options: Parameters<typeof model.doGenerate>[0]) => {
                  const forSkills = JSON.stringify(options.prompt).includes('Assess each skill independently');
                  if (forSkills) skillCalls++;
                  const link = {
                    skillId: 'platform:playwright',
                    level: 4,
                    confidence: 0.9,
                    citations: [{ sourceId: 'S1', quote: skillQuote }],
                  };
                  // The first pass asks too; it is stored without its line when the answer does not fit.
                  const completion = JSON.stringify(forSkills ? { links: [link] } : {});
                  return (fakeProvider({ completion }).languageModel(d) as MockLanguageModelV4).doGenerate(options);
                },
              });
            },
          },
        }),
      }),
    });
  });

  // SAFETY: mutation check: GUARDS put back to 'guards 3' with that sweep's requests already made, as on a released
  // environment -> this test failed (nobody was asked for)
  // SAFETY: mutation check: `!countsComment(...)` removed from the reuse check in skills.ts -> this test failed (the stored score was kept)
  it('Scenario: People already scored are brought to the same rule, once, and only where a comment had counted', async () => {
    const w = await newWorkspace('Meridian Talent');
    const job = await skilledJob(w);
    const hessa = await withSpec(w, job, 'Hessa Al Mazrouei');
    const omar = await withSpec(w, job, 'Omar Al Suwaidi');
    const gulf = await newWorkspace('Gulf Talent Partners');
    const gulfJob = await skilledJob(gulf);
    const arjun = await withSpec(gulf, gulfJob, 'Arjun Menon');
    for (const candidateId of [hessa, arjun]) await countedAComment(candidateId);
    expect(await skillOf(w, hessa, job)).toMatchObject({
      backedScore: 100,
      rows: [{ level: 4, citations: [{ start: 0, end: COMMENT.length, provenance: 'submitted' }] }],
    });
    // The previous release's own sweep, already asked and answered.
    for (const candidateId of [hessa, omar])
      await admin.execute(sql`insert into evidence.outbox (id, workspace_id, type, payload, dedupe_key, occurred_at, next_attempt_at, sent_at)
          values (${uuidv7()}, ${w}, ${EvidenceMappingRequestedV1.type}, '{}',
            ${`mapping:method:${MAP_TO_COMPETENCY_VERSION}, one source a request, guards 3:${candidateId}:${job}`}, now(), now(), now())`);
    const entries = (await scoreEntries(w, hessa)).length;
    const untouched = async () => ({
      stages: await rows(sql`select person_id, stage from intake.application where workspace_id = ${w} order by id`),
      decisions: await rows(sql`select id from decisions.outbox where workspace_id = ${w}`),
      emails: await rows(sql`select id from notifications.outbox where workspace_id = ${w}`),
      omar: [await skillOf(w, omar, job), await scoreEntries(w, omar)],
      arjun: [await skillOf(gulf, arjun, gulfJob), await scoreEntries(gulf, arjun)],
    });
    const before = await untouched();

    minutes += 60;
    sent = [];
    skillCalls = 0;
    skillQuote = COMMENT;
    const logged = [vi.spyOn(log, 'info'), vi.spyOn(log, 'warn'), vi.spyOn(log, 'error')];
    try {
      expect(await start(w)).toBe(2);
      const lines = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
      for (const leaked of ['Hessa', 'Expert-level', 'toHaveText', 'checkout.spec', 'score'])
        expect(lines).not.toContain(leaked);
    } finally {
      for (const spy of logged) spy.mockRestore();
    }
    // No mapping call, and one skill call: only for the score a comment had counted in.
    expect(sent).toEqual([]);
    expect(skillCalls).toBe(1);
    const after = await skillOf(w, hessa, job);
    expect(after).toMatchObject({
      backedScore: 0,
      upperBound: 100,
      rows: [{ level: null, claimed: 4, citations: [{ start: 0, end: COMMENT.length, provenance: 'claim' }] }],
    });
    const added = (await scoreEntries(w, hessa)).slice(entries);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      actor: { type: 'system' },
      note: 'A quoted code comment no longer counts as work for a skill',
    });
    // Unchanged people, the other workspace, stages, decisions and messages.
    expect(await untouched()).toEqual(before);

    // A second start and a second run store, ask and audit nothing more.
    expect(await start(w)).toBe(0);
    await assessed(w, hessa, job);
    expect(skillCalls).toBe(1);
    expect(await skillOf(w, hessa, job)).toEqual(after);
    expect(await scoreEntries(w, hessa)).toHaveLength(entries + 1);
    // Row-level security alone, with no workspace filter.
    expect(
      await withWorkspace(app, gulf, async (tx) => [
        ...(await tx.execute(sql`select distinct candidate_id from assessment.result`)),
      ]),
    ).toEqual([{ candidate_id: arjun }]);
  });
});
