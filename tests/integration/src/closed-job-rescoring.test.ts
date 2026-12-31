import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { AssessmentContract } from '@credalent/assessment';
import {
  createAssessment,
  createAssessmentHandlers,
  createCappedRescoreJob,
  createCvLineRescoreJob,
  createVerifiedBackfillJob,
} from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import {
  createCandidates,
  createContactRecorder,
  displayNamesInWorkspace,
  nameUnnamedPerson,
  readPersonAsSystem,
} from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, limiter, type Handler } from '@credalent/db/consumer';
import { createRelay } from '@credalent/db/relay';
import type { EvidenceContract } from '@credalent/evidence';
import {
  createCodeReadingHandlers,
  createEvidence,
  createEvidenceMappingHandlers,
  createEvidenceRecords,
  createFileReadHandlers,
  createLinkReadHandler,
  readEvidenceForJobAsSystem,
} from '@credalent/evidence/composition';
import type { FilesContract } from '@credalent/files';
import {
  createCleanFileReader,
  createFiles,
  createStepsCleanFileReader,
  type BlobStore,
} from '@credalent/files/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  createApplicationReads,
  createCandidateJobResolver,
  createIntake,
  readApplicationStageAsSystem,
  readPersonHeldAsSystem,
} from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql, type SQL } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { failUnmocked } from './unmocked.ts';

// AIV-P1-747 against real PostgreSQL (as aivera_app), through the outboxes and the worker's real consumers: a closed
// job's scores stay as they were, and reopening it maps what it missed. The model, Document Intelligence and the page
// fetch are fakes. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const layout = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', 'fixtures', 'document-intelligence', 'maria-santos-hidden-text.json'),
    'utf8',
  ),
) as { analyzeResult: { content: string } };

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin, creator of each workspace
const HASSAN = '0190d4a2-0000-7000-8000-0000000ba55a'; // hiring owner of the closed job
const DI = 'https://docintel.credalent.example';
const COMMITS = 'authored 412 of 460 commits';
const CV_LINE = 'cut cost per request by 40%';
const CV_FILE_LINE = 'Built a document question-answering assistant for an insurance claims team';
const COST_WORK = 'cost dashboard with weekly reports';
/** What each quote backs, and how. */
const BACKS: Record<string, { competency: string; label: string }> = {
  [COMMITS]: { competency: 'Retrieval', label: 'submitted' },
  [CV_LINE]: { competency: 'Cost', label: 'claim' },
  [CV_FILE_LINE]: { competency: 'Cost', label: 'claim' },
  [COST_WORK]: { competency: 'Cost', label: 'submitted' },
};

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
let files: FilesContract;
let consumers: Record<'evidence' | 'assessment', ReturnType<typeof createConsumer>>;
let handled: Record<'evidence' | 'assessment', Set<string>>;
let minutes = 0;
const clock = () => new Date(Date.parse('2026-12-27T09:00:00.000Z') + minutes * 60_000);
/** As the worker routes with evidence mapping on; off, the assessment queue takes the evidence queue's fan-outs. */
let mappingOn = true;
let cvReadFails = false;
/** Whether a person marked the jobs for the code reading (AIV-P1-194). */
let codeReadingOn = false;
let cvText = layout.analyzeResult.content;

const docintel = setupServer(
  http.post(
    `${DI}/documentintelligence/documentModels/prebuilt-layout:analyze`,
    () =>
      new HttpResponse(null, {
        status: 202,
        headers: { 'operation-location': `${DI}/documentintelligence/analyzeResults/1` },
      }),
  ),
  http.get(`${DI}/documentintelligence/analyzeResults/1`, () =>
    HttpResponse.json({ ...layout, analyzeResult: { ...layout.analyzeResult, content: cvText } }),
  ),
);
const stored = new Map<string, { data: Buffer; contentType: string }>();
const blobs: BlobStore = {
  uploadUrl: async (path) => `https://blob.credalent.example/${path}`,
  readUrl: async (path) => `https://blob.credalent.example/${path}`,
  read: async (path) => {
    const blob = stored.get(path);
    return blob ? { size: blob.data.length, contentType: blob.contentType, data: blob.data } : null;
  },
  write: async (path, data, contentType) => void stored.set(path, { data, contentType }),
  delete: async (path) => void stored.delete(path),
};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>, userId = ALEX) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const rows = async (query: SQL) => [...(await admin.execute<Record<string, unknown>>(query))];

async function relay(): Promise<[queue: 'evidence' | 'assessment', envelope: Envelope][]> {
  const sent: [string, Envelope][] = [];
  await createRelay({
    db: relayDb,
    schemas: ['jobs', 'intake', 'evidence', 'candidates', 'files'],
    queueFor: (type) => (mappingOn && handled.evidence.has(type) ? 'evidence' : 'assessment'),
    send: async (queue, envelope) => void sent.push([queue, envelope]),
    now: clock,
  })();
  return sent.filter((s): s is ['evidence' | 'assessment', Envelope] =>
    handled[s[0] as 'evidence' | 'assessment'].has(s[1].type),
  );
}

const deliver = (queue: 'evidence' | 'assessment', body: Envelope, deliveryCount = 1) =>
  consumers[queue].handle({
    body,
    deliveryCount,
    complete: async () => {},
    abandon: async () => {},
    deadLetter: async () => {},
  });

/** The worker, until nothing is left to send; every message `times` over. */
async function work({ times = 1, deliveryCount = 1 } = {}): Promise<Envelope[]> {
  const all: Envelope[] = [];
  for (let batch = await relay(); batch.length; batch = await relay())
    for (const [queue, body] of batch) {
      all.push(body);
      for (let i = 0; i < times; i++) await deliver(queue, body, deliveryCount);
    }
  return all;
}
/** The people the worker was asked to map for the job. */
const mappedFor = (sent: Envelope[], jobId: string) =>
  sent
    .filter((e) => e.type === 'EvidenceMappingRequested.v1')
    .map((e) => e.payload as { candidateId: string; jobId: string })
    .filter((p) => p.jobId === jobId)
    .map((p) => p.candidateId)
    .toSorted();

const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: 'A repository or a document',
  weightPercent,
  levelNeeded: 3 as const,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
});

const approvedJob = async (w: string, title: string) => {
  const { id } = await as(w, (ctx) =>
    jobs.createJob(ctx, { title, jobType: 'ai_llm_engineering', description: 'Synthetic.', synthetic: true }),
  );
  await as(w, async (ctx) => {
    const version = await jobs.saveRubric(ctx, id, {
      successStatement: 'Ships.',
      competencies: [competency('Retrieval', 75), competency('Cost', 25)],
    });
    await jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { revision: version.revision });
  });
  return id;
};

const apply = async (w: string, name: string, ...jobIds: string[]) => {
  let personId = '';
  for (const jobId of jobIds)
    ({ personId } = await as(w, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: {
          displayName: name,
          identifiers: [{ type: 'email', value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
          synthetic: true,
        },
        source: 'recruiter',
      }),
    ));
  return personId;
};

const record = (
  w: string,
  candidateId: string,
  kind: 'repository' | 'cv',
  excerpt: string,
  competencies: { jobId: string; competencyId: string; level: number }[] = [],
) =>
  as(w, (ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: {
        kind,
        label: kind,
        url: kind === 'repository' ? `https://code.credalent.example/${randomUUID()}` : null,
        blobFileId: null,
        capturedAt: clock(),
        checkedAt: null,
        checkMethod: null,
      },
      items: [
        {
          excerpt: `${excerpt}, ref ${candidateId.slice(-6)}`,
          excerptSpan: null,
          provenance: kind === 'cv' ? 'claim' : 'submitted',
          strength: competencies.length ? 'medium' : 'supporting',
          limit: 'Synthetic.',
          competencies,
        },
      ],
      synthetic: true,
    }),
  );

const uploadCv = async (w: string, candidateId: string) => {
  const data = Buffer.from(`%PDF-1.7 ${randomUUID()} synthetic`);
  const { fileId } = await as(w, (ctx) =>
    files.requestUpload(ctx, { purpose: 'cv', fileName: 'cv.pdf', contentType: 'application/pdf', size: data.length }),
  );
  stored.set(`uploads-quarantine/w/${w}/${fileId}`, { data, contentType: 'application/pdf' });
  await as(w, (ctx) => files.markCleanWithoutScan(ctx, fileId));
  return (await as(w, (ctx) => evidence.requestCvParse(ctx, { candidateId, fileId, synthetic: true }))).sourceId;
};

const close = (w: string, jobId: string) => as(w, (ctx) => jobs.closeJob(ctx, jobId, 'Position filled.'));
const reopen = (w: string, jobId: string) => as(w, (ctx) => jobs.reopenJob(ctx, jobId, 'One more place.'));

/** The job's audit trail, its score changes included, as its export reads it. */
const trail = (w: string, jobId: string) =>
  as(w, async (ctx) => audit.listForJob(w, { jobId, resultIds: await assessment.resultIdsForJob(ctx, jobId) }, ctx));
/** Everything a job's scores rest on, as stored, with its audit trail. */
const scoresOf = async (w: string, jobId: string) => ({
  results: await rows(sql`select * from assessment.result where job_id = ${jobId} order by assessed_at, id`),
  runs: await rows(sql`select * from evidence.mapping where job_id = ${jobId} order by created_at, id`),
  links: await rows(sql`select l.*, i.excerpt from evidence.competency_link l join evidence.item i on i.id = l.item_id
    where l.job_id = ${jobId} order by l.item_id, l.competency_id`),
  gaps: await rows(sql`select g.* from evidence.evidence_gap g join evidence.mapping m on m.id = g.mapping_id
    where m.job_id = ${jobId} order by g.id`),
  requests: await rows(sql`select id from evidence.outbox where type = 'EvidenceMappingRequested.v1'
    and payload->>'jobId' = ${jobId} order by id`),
  audit: await trail(w, jobId),
  ranking: await as(w, (ctx) => assessment.listRanking(ctx, jobId)),
});
const latest = (w: string, candidateId: string, jobId: string) =>
  as(w, (ctx) => assessment.getLatestAssessment(ctx, candidateId, jobId));
const counts = async (jobId: string) =>
  (
    await rows(sql`select (select count(*)::int from evidence.mapping where job_id = ${jobId}) as runs,
      (select count(*)::int from assessment.result where job_id = ${jobId}) as results`)
  )[0] as { runs: number; results: number };

/** What a re-score never touches: stages, holds, decisions and emails. */
const movedOrContacted = (w: string) =>
  rows(sql`select (select jsonb_agg(jsonb_build_array(id, stage, held) order by id) from intake.application
      where workspace_id = ${w}) as applications,
    (select count(*) from notifications.message where workspace_id = ${w}) as emails,
    (select count(*) from notifications.outbox where workspace_id = ${w}) as queued,
    (select count(*) from decisions.outbox where workspace_id = ${w}) as decisions`);

/** Sara on "Senior AI Engineer" and "Staff Backend Engineer", scored on both. */
const scene = async (beforeClose: (w: string, sara: string) => Promise<unknown> = async () => {}) => {
  const w = (
    await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  const senior = await approvedJob(w, 'Senior AI Engineer');
  const staff = await approvedJob(w, 'Staff Backend Engineer');
  const sara = await apply(w, 'Sara Al Qahtani', senior, staff);
  await record(w, sara, 'repository', COMMITS);
  await record(w, sara, 'cv', CV_LINE);
  await beforeClose(w, sara);
  await work();
  minutes += 10;
  for (const jobId of [senior, staff])
    expect(await latest(w, sara, jobId)).toMatchObject({ backedScore: 75, upperBound: 100 });
  return { w, senior, staff, sara };
};

// As apps/backend/worker/src/main.ts reads it.
const jobOpen = async (tx: Parameters<typeof readJobAsSystem>[0], workspaceId: string, jobId: string) =>
  (await readJobAsSystem(tx, workspaceId, jobId))?.stage !== 'closed';
const quoted = (source: { id: string; text: string }, quote: string) => {
  const start = source.text.indexOf(quote);
  return [{ sourceId: source.id, quote, start, end: start + quote.length }];
};
const types = (handlers: Handler<unknown>[]) => new Set(handlers.map((h) => h.event.type));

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
  candidates = createCandidates(workspaces, clock, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(clock),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, clock);
  const applied = createCandidateJobResolver(jobs);
  evidence = createEvidence(workspaces, audit, clock, applied);
  assessment = createAssessment(workspaces, audit, jobs, clock, applied, createApplicationReads().candidatesForJobs);
  files = createFiles({ db: app, workspaces, audit, blobs, malwareScanning: false, now: clock });
  const rubrics = createApprovedRubricReads();
  const scheduler = { schedule: async () => '1', cancel: async () => undefined };
  type Request = { workspaceId: string; jobId: string; sources: { id: string; text: string }[] };
  const ai = {
    generateStructured: (async ({ workspaceId, jobId, sources: [source] }: Request) => {
      const rubric = await withWorkspace(app, workspaceId, (tx) => rubrics.approvedRubric(tx, workspaceId, jobId));
      return {
        links: Object.entries(BACKS).flatMap(([quote, { competency: name, label }]) =>
          source?.text.includes(quote)
            ? [
                {
                  competencyId: rubric?.competencies.find((c) => c.name === name)?.id ?? '',
                  // A CV is asked for neither (AIV-P1-792).
                  ...(label !== 'claim' && { strength: 'medium', label }),
                  level: 3,
                  limit: 'Synthetic.',
                  citations: quoted(source, quote),
                },
              ]
            : [],
        ),
        changes: [],
      };
    }) as never,
  } as never;
  const evidenceHandlers = [
    ...createFileReadHandlers({
      personHeld: readPersonHeldAsSystem,
      documentIntelligence: { endpoint: DI, token: async () => 'synthetic-entra-token', wait: async () => undefined },
      ai: {
        generateStructured: (async ({ sources: [source] }: Request) => {
          if (cvReadFails || !source) throw new Error('synthetic outage');
          return {
            contact: { emails: [], phones: [] },
            workHistory: [],
            skills: [],
            statements: [{ text: CV_FILE_LINE, citations: quoted(source, CV_FILE_LINE) }],
          };
        }) as never,
      },
      readCleanFile: createCleanFileReader(blobs),
      fetchCleanFile: createStepsCleanFileReader(blobs),
      recordContact: createContactRecorder(),
      readPerson: readPersonAsSystem,
      namePerson: nameUnnamedPerson,
      audit,
      scheduler,
      now: clock,
    }),
    createLinkReadHandler({
      fetchPage: async () => ({
        ok: true,
        html: `<html><head><title>Work</title></head><body><p>A ${COST_WORK}.</p></body></html>`,
      }),
      now: clock,
    }) as Handler<unknown>,
    ...createEvidenceMappingHandlers({
      ai,
      ...rubrics,
      applications: createApplicationReads(),
      jobOpen,
      applicationOf: readApplicationStageAsSystem,
      readPerson: readPersonAsSystem,
      scheduler,
      now: clock,
    }),
    // Its fan-outs only: what is asked for, never the reading.
    ...createCodeReadingHandlers({
      ai,
      github: { appId: '1', privateKey: 'synthetic', installationId: '1' },
      ...rubrics,
      applications: createApplicationReads(),
      jobOpen,
      readingOn: async () => codeReadingOn,
      readPerson: readPersonAsSystem,
      scheduler,
      now: clock,
    }).filter((h) => h.consumer !== 'evidence.code-reading'),
  ];
  const assessmentHandlers = createAssessmentHandlers({
    audit,
    ...rubrics,
    evidenceForJob: readEvidenceForJobAsSystem,
    applications: createApplicationReads(),
    jobOpen,
    identifiersOf: async () => null,
    now: clock,
  });
  const consumer = (queue: string, handlers: Handler<unknown>[]) =>
    createConsumer({ db: app, queue, handlers, now: clock, slots: limiter(3) });
  consumers = {
    evidence: consumer('evidence', evidenceHandlers),
    assessment: consumer('assessment', assessmentHandlers),
  };
  handled = { evidence: types(evidenceHandlers), assessment: types(assessmentHandlers) };
  docintel.listen({ onUnhandledFrame: failUnmocked(DI) });
}, 180_000);

afterAll(async () => {
  docintel.close();
  await app?.$client.end();
  await relayDb?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(() => {
  minutes += 60;
  mappingOn = true;
  cvReadFails = false;
  codeReadingOn = false;
  cvText = layout.analyzeResult.content;
});

type Scene = Awaited<ReturnType<typeof scene>>;

const mergeDuplicate = async ({ w, staff, sara }: Scene) => {
  const duplicate = await apply(w, 'Sara Alqahtani', staff);
  await record(w, duplicate, 'repository', COST_WORK);
  await work();
  minutes += 10;
  return (await as(w, (ctx) => candidates.mergePeople(ctx, sara, duplicate, 'Same person, two records'))).mergeId;
};

const costOf = async (jobId: string) => ({
  jobId,
  competencyId: String(
    (
      await rows(sql`select c.id from jobs.competency c join jobs.rubric_version v on v.id = c.rubric_version_id
        where v.job_id = ${jobId} and c.name = 'Cost'`)
    )[0]?.['id'],
  ),
  level: 3,
});

describe('Feature: The worker leaves a closed job’s scores alone until the job is reopened (AIV-P1-747)', () => {
  // SAFETY: mutation check: removed `jobOpen` from evidence.mapping.recorded -> all five rows failed (a mapping was requested for the closed job)
  it.each<{
    change: string;
    beforeClose?: (w: string, sara: string) => Promise<unknown>;
    whileClosed?: (s: Scene) => Promise<unknown>;
    act: (s: Scene, before: unknown) => Promise<unknown>;
  }>([
    {
      change: '"Re-read CV and links" finds a new work link',
      beforeClose: uploadCv,
      act: async ({ w, staff, sara }) => {
        cvText += '\nhttps://sara.credalent.example/cost-dashboard\n';
        // Parsed by an older reader: links today's reader has read already are not asked for again (AIV-P1-703).
        await as(w, (ctx) =>
          ctx.tx.execute(sql`update evidence.cv_parse set links_version = null where candidate_id = ${sara}`),
        );
        expect(await as(w, (ctx) => evidence.rereadCv(ctx, { candidateId: sara, jobId: staff }))).not.toBeNull();
      },
    },
    {
      change: '"Try again" reads the CV whose last read failed',
      whileClosed: async ({ w, sara }) => {
        cvReadFails = true;
        const sourceId = await uploadCv(w, sara);
        await work({ deliveryCount: 10 });
        cvReadFails = false;
        return sourceId;
      },
      act: ({ w, staff }, sourceId) => as(w, (ctx) => evidence.retryCvParse(ctx, String(sourceId), staff)),
    },
    {
      change: 'a reference call is recorded on the open job',
      act: async ({ w, staff, sara }) => {
        const items = await as(w, (ctx) => evidence.listEvidenceForCandidate(ctx, sara, staff));
        const claim = items.find((i) => i.source.kind === 'repository' && i.competencies.length);
        await as(w, (ctx) =>
          evidence.recordReferenceCall(ctx, {
            candidateId: sara,
            jobId: staff,
            calledOn: '2026-12-20',
            calledRole: 'manager',
            origin: 'nominated',
            relativeLevel: 'more_senior',
            overlapFrom: '2023-03',
            overlapTo: '2025-06',
            claims: [{ itemId: claim?.id ?? '', answer: 'confirmed', notes: 'She wrote the retrieval service.' }],
          }),
        );
      },
    },
    { change: 'a duplicate record is merged into hers', act: mergeDuplicate },
    {
      change: 'that merge is undone',
      whileClosed: async (s) => {
        const mergeId = await mergeDuplicate(s);
        await work();
        return mergeId;
      },
      act: ({ w }, mergeId) => as(w, (ctx) => candidates.unmergePeople(ctx, String(mergeId), 'Two different people')),
    },
  ])('Scenario: $change: only the open job is mapped and scored again', async ({ beforeClose, whileClosed, act }) => {
    const s = await scene(beforeClose);
    await close(s.w, s.senior);
    const given = await whileClosed?.(s);
    minutes += 10;
    const closed = await scoresOf(s.w, s.senior);
    expect(closed.audit.some((e) => e.action === 'score.changed')).toBe(true);
    const open = await counts(s.staff);

    await act(s, given);
    const sent = await work();

    expect(mappedFor(sent, s.staff)).toContain(s.sara);
    expect(mappedFor(sent, s.senior)).toEqual([]);
    expect(await scoresOf(s.w, s.senior)).toEqual(closed);
    const after = await counts(s.staff);
    expect(after.runs).toBeGreaterThan(open.runs);
    expect(after.results).toBeGreaterThan(open.results);
  });

  // SAFETY: mutation check: removed publishReopened from reopenJob -> this test failed (nothing was requested)
  it('Scenario: Evidence added while the job was closed is mapped after reopening, once, and moves and contacts nobody', async () => {
    const { w, senior, staff, sara } = await scene();
    const arjun = await apply(w, 'Arjun Menon', senior);
    await admin.execute(sql`update intake.application set held = true where person_id = ${arjun}`);
    await record(w, arjun, 'cv', CV_LINE);
    await work();
    await close(w, senior);
    minutes += 10;
    await record(w, sara, 'repository', COST_WORK);
    await record(w, sara, 'cv', CV_FILE_LINE);
    await work();
    expect(await latest(w, sara, senior)).toMatchObject({ backedScore: 75 });
    const before = await movedOrContacted(w);
    const staffBefore = await counts(staff);
    const seniorBefore = await counts(senior);
    minutes += 10;

    await reopen(w, senior);
    const sent = await work({ times: 2 });

    // One request for her, none for the held one; delivered twice, she is mapped once.
    expect(mappedFor(sent, senior)).toEqual([sara]);
    expect(mappedFor(sent, staff)).toEqual([]);
    expect(await counts(senior)).toEqual({ runs: seniorBefore.runs + 1, results: seniorBefore.results + 1 });
    expect(await counts(staff)).toEqual(staffBefore);
    const result = await latest(w, sara, senior);
    // The work backs Cost now; the second claim adds nothing to the backed score.
    expect(result).toMatchObject({ backedScore: 100, upperBound: 100 });
    const cited = await rows(sql`select i.excerpt from evidence.item i
      where i.id = any(${sql`array(select jsonb_path_query(competencies, '$[*].proven.itemIds[*]') #>> '{}'
        from assessment.result where id = ${result?.id ?? ''})::uuid[]`})`);
    expect(cited.some((i) => String(i['excerpt']).includes(COST_WORK))).toBe(true);
    expect(cited.some((i) => String(i['excerpt']).includes(CV_FILE_LINE))).toBe(false);
    expect((await trail(w, senior)).slice(-2)).toMatchObject([
      { action: 'job.reopened', actor: { type: 'user', id: ALEX }, note: 'One more place.', occurredAt: clock() },
      { action: 'score.changed', actor: { type: 'system' } },
    ]);
    expect(await movedOrContacted(w)).toEqual(before);
  });

  it('Scenario: A reopening that fails before it commits leaves the job closed and requests nothing', async () => {
    const { w, senior, sara } = await scene();
    await close(w, senior);
    await record(w, sara, 'repository', COST_WORK);
    await work();
    await expect(
      as(w, async (ctx) => {
        await jobs.reopenJob(ctx, senior, 'One more place.');
        throw new Error('synthetic failure');
      }),
    ).rejects.toThrow('synthetic failure');
    expect((await as(w, (ctx) => jobs.getJob(ctx, senior)))?.stage).toBe('closed');
    expect(await work()).toEqual([]);
  });

  // SAFETY: mutation check: removed `jobOpen` from evidence.mapping.job-reopened -> this test failed (the closed job was mapped)
  it('Scenario: Reopening is still in the queue when the job is closed again: nothing is mapped until the next one', async () => {
    const { w, senior, sara } = await scene();
    await close(w, senior);
    await record(w, sara, 'repository', COST_WORK);
    await work();
    minutes += 10;
    await reopen(w, senior);
    minutes += 10;
    await close(w, senior);
    expect(mappedFor(await work(), senior)).toEqual([]);
    minutes += 10;
    await reopen(w, senior);
    expect(mappedFor(await work(), senior)).toEqual([sara]);
  });

  // SAFETY: mutation check: removed `jobOpen` from evidence.mapping -> this test failed (the closed job was scored again)
  it('Scenario: A mapping still waiting when the job closes changes nothing there, and is asked again on reopening', async () => {
    const { w, senior, sara } = await scene();
    minutes += 10;
    await as(w, (ctx) => evidence.reassess(ctx, sara, senior));
    const waiting = (await relay()).map(([, envelope]) => envelope);
    expect(mappedFor(waiting, senior)).toEqual([sara]);
    await close(w, senior);
    await record(w, sara, 'repository', COST_WORK);
    await work();
    const closed = await scoresOf(w, senior);

    // A day later, as after a spent budget.
    minutes += 24 * 60;
    for (const envelope of waiting) await deliver('evidence', envelope);
    await work();
    expect(await scoresOf(w, senior)).toEqual(closed);

    await reopen(w, senior);
    await work();
    expect(await latest(w, sara, senior)).toMatchObject({ backedScore: 100 });
  });

  it('Scenario: Reopening a job that missed nothing changes no score', async () => {
    const { w, senior } = await scene();
    await close(w, senior);
    const { results, ranking, runs } = await scoresOf(w, senior);
    minutes += 10;
    await reopen(w, senior);
    await work();
    const after = await scoresOf(w, senior);
    expect({ results: after.results, ranking: after.ranking, runs: after.runs }).toEqual({ results, ranking, runs });
    expect(after.audit.at(-1)).toMatchObject({ action: 'job.reopened' });
  });

  it('Scenario: Open jobs work as before: both are mapped and scored again', async () => {
    const { w, senior, staff, sara } = await scene();
    await record(w, sara, 'repository', COST_WORK);
    const sent = await work();
    for (const jobId of [senior, staff]) {
      expect(mappedFor(sent, jobId)).toEqual([sara]);
      expect(await latest(w, sara, jobId)).toMatchObject({ backedScore: 100 });
    }
  });

  it('Scenario: Reopening stays inside its workspace and role', async () => {
    const mine = await scene();
    const theirs = await scene();
    for (const { w, senior, sara } of [mine, theirs]) {
      await close(w, senior);
      await record(w, sara, 'repository', COST_WORK);
    }
    await work();
    await withWorkspace(app, mine.w, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${mine.w}, ${HASSAN}, 'hiring_owner', 'active')`),
    );
    await as(mine.w, (ctx) => workspaces.grantJobAccess(ctx, { userId: HASSAN, jobId: mine.senior }));
    await expect(as(mine.w, (ctx) => jobs.reopenJob(ctx, mine.senior, 'One more place.'), HASSAN)).rejects.toThrow(
      ForbiddenError,
    );
    expect(await work()).toEqual([]);

    const untouched = await scoresOf(theirs.w, theirs.senior);
    minutes += 10;
    await reopen(mine.w, mine.senior);
    const sent = await work();
    expect(mappedFor(sent, mine.senior)).toEqual([mine.sara]);
    expect(sent.filter((e) => e.workspaceId !== mine.w)).toEqual([]);
    expect(await scoresOf(theirs.w, theirs.senior)).toEqual(untouched);
  });

  // A finished reading asks for a mapping, so it would re-score a closed job too.
  // SAFETY: mutation check: removed `jobOpen` from evidence.code-reading.job-reopened -> this test failed (asked for the closed job)
  // SAFETY: mutation check: removed `jobOpen` from evidence.code-reading.recorded -> this test failed (asked for the closed job)
  it('Scenario: The code reading is asked for the open job only, and for the closed one once it is reopened', async () => {
    const { w, senior, staff, sara } = await scene();
    await close(w, senior);
    codeReadingOn = true;
    const asked = async () =>
      (
        await rows(sql`select payload->>'jobId' as job, payload->>'candidateId' as candidate from evidence.outbox
          where workspace_id = ${w} and type = 'EvidenceCodeReadingRequested.v1' order by occurred_at, id`)
      ).map((r) => [r['job'], r['candidate']]);
    await record(w, sara, 'repository', COST_WORK);
    await work();
    expect(await asked()).toEqual([[staff, sara]]);
    minutes += 10;
    // Closed again before the reopening is delivered.
    await reopen(w, senior);
    await close(w, senior);
    await work();
    expect(await asked()).toEqual([[staff, sara]]);
    minutes += 10;
    await reopen(w, senior);
    await work();
    expect(await asked()).toEqual([
      [staff, sara],
      [senior, sara],
    ]);
  });

  // SAFETY: mutation check: removed `jobOpen` from assessment.job-reopened -> this test failed (the closed job was scored again)
  // SAFETY: mutation check: removed `jobOpen` from assessment.evidence-recorded -> this test failed (the closed job was scored again)
  it('Scenario: With evidence mapping off, new evidence scores the open job only, and reopening scores what was missed', async () => {
    const { w, senior, staff, sara } = await scene();
    await close(w, senior);
    mappingOn = false;
    const before = await scoresOf(w, senior);
    await record(w, sara, 'repository', COST_WORK, [await costOf(senior), await costOf(staff)]);
    await work();
    const { links: _before, ...asClosed } = before;
    const { links: _after, ...now } = await scoresOf(w, senior);
    expect(now).toEqual(asClosed);
    expect(await latest(w, sara, staff)).toMatchObject({ backedScore: 100 });
    minutes += 10;
    // Closed again before the reopening is delivered.
    await reopen(w, senior);
    await close(w, senior);
    await work();
    expect((await scoresOf(w, senior)).results).toEqual(before.results);
    minutes += 10;
    await reopen(w, senior);
    await work();
    expect(await latest(w, sara, senior)).toMatchObject({ backedScore: 100 });
  });
});

/** As apps/backend/worker/src/reassess.ts wires it, with no model. */
const rescore = (w: string, create: typeof createCappedRescoreJob) =>
  create({
    db: app,
    workspaceIds: async () => [w],
    audit,
    ...createApprovedRubricReads(),
    evidenceForJob: readEvidenceForJobAsSystem,
    applications: createApplicationReads(),
    jobOpen,
    identifiersOf: async () => null,
    now: clock,
  })();
/** Results as an earlier formula stored them: a score today's formula does not give, and no verified levels. */
const storedEarlier = (w: string) =>
  admin.execute(sql`update assessment.result set backed_score = backed_score - 1, competencies =
    (select jsonb_agg(c - 'verifiedLevel') from jsonb_array_elements(competencies) c) where workspace_id = ${w}`);

describe('Feature: A one-off re-score leaves closed jobs alone, and reopening one catches it up (AIV-P1-766)', () => {
  // SAFETY: mutation check: removed `jobOpen` from reassessJob -> all three rows failed (the closed job was re-scored too)
  it.each([
    { job: 'backfill-verified', create: createVerifiedBackfillJob },
    { job: 'rescore-capped', create: createCappedRescoreJob },
    { job: 'rescore-cv-lines', create: createCvLineRescoreJob },
  ])('Scenario: $job re-scores and audits the open job only', async ({ create }) => {
    const { w, senior, staff, sara } = await scene();
    await close(w, senior);
    await storedEarlier(w);
    const closed = await scoresOf(w, senior);
    minutes += 10;

    expect(await rescore(w, create)).toEqual({ workspaces: 1, jobsChecked: 1 });

    expect(await scoresOf(w, senior)).toEqual(closed);
    expect(await latest(w, sara, staff)).toMatchObject({ backedScore: 75, upperBound: 100 });
    expect((await trail(w, staff)).at(-1)).toMatchObject({
      action: 'score.changed',
      actor: { type: 'system' },
      occurredAt: clock(),
      after: { cause: 'rubric', causeId: staff },
    });
  });

  it.each([{ mapping: 'on' }, { mapping: 'off' }])(
    'Scenario: A job rescore-capped skipped catches up when reopened, with evidence mapping $mapping',
    async ({ mapping }) => {
      const { w, senior, sara } = await scene();
      mappingOn = mapping === 'on';
      await close(w, senior);
      await storedEarlier(w);
      await rescore(w, createCappedRescoreJob);
      expect(await latest(w, sara, senior)).toMatchObject({ backedScore: 74 });
      const before = await movedOrContacted(w);
      minutes += 10;

      await reopen(w, senior);
      await work();

      const result = await latest(w, sara, senior);
      // The Cost claim still counts zero: it only widens the range.
      expect(result).toMatchObject({ backedScore: 75, upperBound: 100 });
      const cited = result?.competencies.flatMap((c) => c.proven.itemIds) ?? [];
      expect(
        await rows(sql`select s.kind from evidence.item i join evidence.source s on s.id = i.source_id
          where i.id = any(${sql`array[${sql.join(cited, sql`, `)}]::uuid[]`})`),
      ).toEqual([{ kind: 'repository' }]);
      expect((await trail(w, senior)).slice(-2)).toMatchObject([
        { action: 'job.reopened' },
        { action: 'score.changed', actor: { type: 'system' }, occurredAt: clock() },
      ]);
      expect(await movedOrContacted(w)).toEqual(before);
    },
  );
});
