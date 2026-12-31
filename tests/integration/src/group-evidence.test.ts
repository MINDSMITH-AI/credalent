import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace, workspaceNamesAsSystem } from '@credalent/candidates/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { EvidenceError, type EvidenceContract } from '@credalent/evidence';
import { createEvidence, createFilesInReach } from '@credalent/evidence/composition';
import { FileError, type FilesContract } from '@credalent/files';
import { createFiles, type BlobStore } from '@credalent/files/composition';
import type { IntakeContract } from '@credalent/intake';
import {
  createCandidateJobResolver,
  createIntake,
  createPeopleInReach,
  readFilesOnJobsAsSystem,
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

// AIV-P2-219 (ADR-029 point 11) against real PostgreSQL, connected as the non-owner aivera_app role: the evidence and
// files modules for a recruiter in a group. Evidence rows carry no job and no row-level security narrows them by
// person, so each use case is the control: a request, an item, a source, a flag or a file of someone only on a job she
// does not see is refused as an unknown id is, and no list names them. Synthetic cast only (personas.md).
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [OMAR, LAYLA, RANA] = [user(1), user(2), user(3)];
const UNKNOWN = user(999);
const COMPETENCY = user(500);
const NOW = new Date('2026-12-27T10:00:00Z');
const PDF = 'application/pdf';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let files: FilesContract;
/** What the fake search index was last asked to redact, and the items it answers with. */
let redacted: readonly string[] = [];
let nearest: string[] = [];

/** Gulf Talent Partners, an agency: Layla in "Falcon Pay desk", Rana in no group, Omar the admin. */
let gulf: string;
let falcon: string;
let f1: string;
let d1: string;
/** Tarek applied to both clients' jobs, Sami to Falcon Pay's only, Mariam to Dune Logistics' only. */
let tarek: string;
let sami: string;
let mariam: string;
/** What each holds: a write-up with its file, a CV being parsed, reads, a draft evidence request and a contradiction. */
type Held = {
  sourceId: string;
  itemId: string;
  fileId: string;
  cvFileId: string;
  cvSourceId: string;
  documentSourceId: string;
  linkSourceId: string;
  repositorySourceId: string;
  requestId: string;
  comparisonId: string;
  answerFileId: string;
};
let ofSami: Held;
let ofMariam: Held;
let tareksItemId: string;
let tareksSourceId: string;
/** "Also submitted by another applicant": Mariam's write-up copies Sami's, and Tarek's copies Sami's second one. */
let hiddenFlagId: string;
let seenFlagId: string;
/** Tarek's answer to the Dune Logistics request: his, and still not Layla's to open. */
let tareksDuneAnswerFileId: string;
/** What entered through the Dune Logistics job alone for Tarek, and a link of his own that no request asked for. */
let tareksDune: { sourceId: string; itemId: string; linkSourceId: string; interviewItemId: string };
let tareksOwnLinkSourceId: string;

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
const apply = (jobId: string, name: string) =>
  as(OMAR, (ctx) =>
    receiveConfirmed(intake, ctx, {
      jobId,
      person: {
        displayName: name,
        identifiers: [{ type: 'email', value: `${name.toLowerCase().replace(' ', '.')}@example.com` }],
        synthetic: true,
      },
      source: 'email',
    }),
  ).then((a) => a.personId);
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error: unknown) =>
      error instanceof ForbiddenError
        ? '403'
        : error instanceof EvidenceError
          ? `evidence:${error.code}`
          : error instanceof FileError
            ? `file:${error.code}`
            : `threw ${String(error)}`,
  );
type Try = (ctx: WorkspaceContext) => Promise<unknown>;
/** Every attempt, each in its own transaction, with what it answered. */
const answers = async (userId: string, tries: Record<string, Try>) => {
  const got: Record<string, string> = {};
  for (const [name, attempt] of Object.entries(tries)) got[name] = await refusal(as(userId, attempt));
  return got;
};
const all403 = (tries: Record<string, Try>) => Object.fromEntries(Object.keys(tries).map((name) => [name, '403']));

/** A write-up long enough to fingerprint; two built from the same `topic` are near-duplicates. */
const writeUp = (topic: string) =>
  Array.from(
    { length: 40 },
    (_, i) => `In week ${i + 1} the ${topic} replayed ${i * 9 + 20} cases and compared the result with release ${i}.`,
  ).join(' ');
const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x20)]);
const store = (purpose: 'evidence' | 'cv' | 'portal', fileName: string) =>
  as(OMAR, (ctx) => files.storeUpload(ctx, { purpose, fileName, contentType: PDF, data: pdf }));
const document = (candidateId: string, text: string, fileId: string | null) => ({
  candidateId,
  source: {
    kind: 'document' as const,
    label: 'Outcome write-up',
    url: null,
    blobFileId: fileId,
    capturedAt: NOW,
    checkedAt: null,
    checkMethod: null,
  },
  items: [
    {
      excerpt: 'Replayed the cases each week.',
      excerptSpan: null,
      provenance: 'submitted' as const,
      strength: 'supporting' as const,
      limit: 'Shows the method, not the outcome.',
    },
    // A skills-list token, as the CV parse stores one (domain/cv.ts CV_SKILL_LIMIT).
    {
      excerpt: 'Forklift',
      excerptSpan: null,
      provenance: 'claim' as const,
      strength: 'claim' as const,
      limit: 'Skill listed on the CV; a mention, not a claim to prove.',
    },
  ],
  synthetic: true,
  text,
});
const sent = { message: 'Hello.', reason: 'Synthetic: asking for proof', followUp: false };
const queueEmail = async () => ({ messageId: crypto.randomUUID() });
const mustHave = { id: COMPETENCY, name: 'Retrieval', evidenceExpected: '', skills: ['python'] };
const resolution = { note: 'Synthetic', limit: 'Synthetic', standingItemId: null };

/** A blob store held in memory: the reach rules under test never read a blob. */
function memoryBlobs(): BlobStore {
  const held = new Map<string, { data: Buffer; contentType: string }>();
  return {
    uploadUrl: async (path) => `https://blobs.credalent.example/${path}?upload`,
    readUrl: async (path) => `https://blobs.credalent.example/${path}?read`,
    read: async (path, maxBytes) => {
      const blob = held.get(path);
      if (!blob) return null;
      return {
        size: blob.data.length,
        contentType: blob.contentType,
        data: blob.data.length <= maxBytes ? blob.data : null,
      };
    },
    write: async (path, data, contentType) => void held.set(path, { data, contentType }),
    delete: async (path) => void held.delete(path),
  };
}

/** A person's evidence, files and request on one job, added by the admin. */
async function hold(candidateId: string, jobId: string, topic: string): Promise<Held> {
  const fileId = await store('evidence', 'write-up.pdf');
  const cvFileId = await store('cv', 'cv.pdf');
  const answerFileId = await store('portal', 'answer.pdf');
  return as(OMAR, async (ctx) => {
    const { sourceId, itemIds } = await evidence.recordEvidence(ctx, document(candidateId, writeUp(topic), fileId));
    const [itemId = '', otherItemId = ''] = itemIds;
    const cv = await evidence.requestCvParse(ctx, { candidateId, fileId: cvFileId, synthetic: true });
    const read = { candidateId, synthetic: true };
    const doc = await evidence.requestDocumentRead(ctx, { ...read, fileId, label: 'Requirements document' });
    const link = await evidence.requestLinkRead(ctx, {
      ...read,
      url: 'https://product.credalent.example/',
      label: 'Shipped product',
    });
    const repository = await evidence.requestRepositoryRead(ctx, {
      ...read,
      url: 'https://github.com/credalent-example/harness',
      githubLogin: null,
      emails: [],
    });
    const request = await evidence.createDraftRequest(ctx, { candidateId, jobId, questionsOnly: true });
    // A contradiction of a mapping run, as the worker stores one.
    const [mappingId, comparisonId] = [crypto.randomUUID(), crypto.randomUUID()];
    await ctx.tx.execute(
      sql`insert into evidence.mapping (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
          values (${mappingId}, ${gulf}, ${candidateId}, ${jobId}, ${user(600)}, 'v1', 'synthetic', '[]', ${NOW.toISOString()})`,
    );
    await ctx.tx.execute(
      sql`insert into evidence.comparison (id, workspace_id, candidate_id, job_id, mapping_id, competency_id, item_id, other_item_id, outcome, created_at)
          values (${comparisonId}, ${gulf}, ${candidateId}, ${jobId}, ${mappingId}, ${COMPETENCY}, ${itemId}, ${otherItemId}, 'contradiction', ${NOW.toISOString()})`,
    );
    return {
      sourceId,
      itemId,
      fileId,
      cvFileId,
      cvSourceId: cv.sourceId,
      documentSourceId: doc.sourceId,
      linkSourceId: link.sourceId,
      repositorySourceId: repository.sourceId,
      requestId: request.id,
      comparisonId,
      answerFileId,
    };
  });
}

/** The candidate answered the request with a file, as the portal stores it, and the worker read the answer. */
const answer = (requestId: string, fileId: string, requestedBy: string) =>
  withWorkspace(app, gulf, async (tx) => {
    await tx.execute(
      sql`insert into evidence.request_item (workspace_id, request_id, competency_id, kind, claim)
          values (${gulf}, ${requestId}, ${COMPETENCY}, 'ask', 'Show the retrieval work.')`,
    );
    await tx.execute(
      sql`insert into evidence.request_answer (workspace_id, request_id, competency_id, file_id, interview, updated_at)
          values (${gulf}, ${requestId}, ${COMPETENCY}, ${fileId}, false, ${NOW.toISOString()})`,
    );
    const [asked] = await tx.execute<{ candidate: string }>(
      sql`update evidence.request set status = 'answered', sent_at = ${NOW.toISOString()}, requested_by = ${requestedBy},
          ingested_at = ${NOW.toISOString()} where id = ${requestId} returning candidate_id as candidate`,
    );
    // The worker's read of the answer (`ingestAnswered`): a source holding the file, its item, and the submission row.
    const [sourceId, itemId] = [crypto.randomUUID(), crypto.randomUUID()];
    await tx.execute(
      sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, blob_file_id, captured_at, synthetic, created_at)
          values (${sourceId}, ${gulf}, ${asked?.candidate}, 'portal_submission', 'Sent for the evidence request', ${fileId}, ${NOW.toISOString()}, true, ${NOW.toISOString()})`,
    );
    await tx.execute(
      sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance, strength, limit_statement, synthetic, created_at)
          values (${itemId}, ${gulf}, ${sourceId}, ${asked?.candidate}, 'Replayed the cases for the request.', 'submitted', 'supporting', 'Her own account.', true, ${NOW.toISOString()})`,
    );
    await tx.execute(
      sql`insert into evidence.portal_submission (workspace_id, request_id, source_id, candidate_id, competency_id)
          values (${gulf}, ${requestId}, ${sourceId}, ${asked?.candidate}, ${COMPETENCY})`,
    );
    return { sourceId, itemId };
  });

const look = (choice: 'look' | null) =>
  as(OMAR, (ctx) => workspaces.setJobChoice(ctx, { userId: LAYLA, jobId: d1, choice }));

/** What reaches a candidate, or one of their records, by an id. Asked as Layla. */
const byId = (of: Held, candidateId: string, jobId: string): Record<string, Try> => ({
  recordEvidence: (ctx) => evidence.recordEvidence(ctx, document(candidateId, writeUp('other'), null)),
  linkToCompetency: (ctx) =>
    evidence.linkToCompetency(ctx, of.itemId, { jobId, competencyId: COMPETENCY, level: 2 }, 'Synthetic reason'),
  resolveContradiction: (ctx) => evidence.resolveContradiction(ctx, of.comparisonId, resolution),
  requestCvParse: (ctx) => evidence.requestCvParse(ctx, { candidateId, fileId: of.cvFileId, synthetic: true }),
  retryCvParse: (ctx) => evidence.retryCvParse(ctx, of.cvSourceId, jobId),
  planReread: (ctx) => evidence.planReread(ctx, { candidateId, jobId }),
  rereadCv: (ctx) => evidence.rereadCv(ctx, { candidateId, jobId }),
  requestDocumentRead: (ctx) =>
    evidence.requestDocumentRead(ctx, { candidateId, fileId: of.fileId, label: 'Document', synthetic: true }),
  requestLinkRead: (ctx) =>
    evidence.requestLinkRead(ctx, {
      candidateId,
      url: 'https://more.credalent.example/',
      label: 'Link',
      synthetic: true,
    }),
  requestRepositoryRead: (ctx) =>
    evidence.requestRepositoryRead(ctx, {
      candidateId,
      url: 'https://github.com/credalent-example/more',
      githubLogin: null,
      emails: [],
      synthetic: true,
    }),
  requestRepositoryRefresh: (ctx) => evidence.requestRepositoryRefresh(ctx, candidateId, jobId),
  draftInvitation: () => evidence.draftInvitation((work) => as(LAYLA, work), { candidateId, jobId }),
  createDraftRequest: (ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId, questionsOnly: true }),
  createDraftRequests: (ctx) =>
    evidence.createDraftRequests(ctx, jobId, [{ candidateId, competencyIds: [], skillIds: [] }]),
  listOriginGroups: (ctx) => evidence.listOriginGroups(ctx, candidateId),
  listDuplicateFlags: (ctx) => evidence.listDuplicateFlags(ctx, candidateId),
  listCandidateCvs: (ctx) => evidence.listCandidateCvs(ctx, candidateId),
  listRepositorySkillGrades: (ctx) => evidence.listRepositorySkillGrades(ctx, candidateId, user(600)),
  listEvidenceForCandidate: (ctx) => evidence.listEvidenceForCandidate(ctx, candidateId, jobId),
  listComparisons: (ctx) => evidence.listComparisons(ctx, candidateId, jobId),
  getRequestAnswers: (ctx) => evidence.getRequestAnswers(ctx, candidateId, jobId),
  listDeclined: (ctx) => evidence.listDeclined(ctx, candidateId, jobId),
  getQuestionAnswers: (ctx) => evidence.getQuestionAnswers(ctx, candidateId, jobId),
  getOpenRequest: (ctx) => evidence.getOpenRequest(ctx, candidateId, jobId),
});

/** The reads of a source by its id, which answer null for no such read: whether each found one, as this member. */
const readsById = (userId: string, of: Held) =>
  as(userId, async (ctx) =>
    [
      await evidence.getCvParse(ctx, of.cvSourceId),
      await evidence.getDocumentRead(ctx, of.documentSourceId),
      await evidence.getLinkRead(ctx, of.linkSourceId),
      await evidence.getRepositoryRead(ctx, of.repositorySourceId),
    ].map((read) => read !== null),
  );

/** What changes an evidence request by its id, and what reads it. Asked as Layla. */
const requestWrites = (requestId: string): Record<string, Try> => ({
  sendRequest: (ctx) => evidence.sendRequest(ctx, requestId, sent, queueEmail),
  sendRequests: (ctx) => evidence.sendRequests(ctx, [{ requestId, ...sent, channel: 'link' }]),
  prepareLink: (ctx) => evidence.prepareLink(ctx, requestId),
  reissuePortalLink: (ctx) => evidence.reissuePortalLink(ctx, requestId),
  resendRequest: (ctx) => evidence.resendRequest(ctx, requestId, queueEmail),
  saveRequestMessage: (ctx) => evidence.saveRequestMessage(ctx, requestId, 'Hello again.'),
  draftRequestMessage: () => evidence.draftRequestMessage((work) => as(LAYLA, work), requestId),
  saveRequestQuestions: (ctx) => evidence.saveRequestQuestions(ctx, requestId, []),
  saveRequestFacts: (ctx) => evidence.saveRequestFacts(ctx, requestId, ['salary']),
  saveRequestItemWording: (ctx) => evidence.saveRequestItemWording(ctx, requestId, COMPETENCY, 'Reworded.'),
  saveRequestItemAsk: (ctx) => evidence.saveRequestItemAsk(ctx, requestId, COMPETENCY, null),
  closeRequest: (ctx) => evidence.closeRequest(ctx, requestId),
});
const byRequest = (requestId: string): Record<string, Try> => ({
  ...requestWrites(requestId),
  getRequest: (ctx) => evidence.getRequest(ctx, requestId),
  listRequestQuestions: (ctx) => evidence.listRequestQuestions(ctx, requestId),
});

/** A clean file that arrived with the person's application to the job, as intake links it. */
const arrived = async (personId: string, jobId: string) => {
  const fileId = crypto.randomUUID();
  await admin.execute(
    sql`insert into files.file (id, workspace_id, purpose, content_type, size_bytes, status, blob_path, uploaded_by, created_at)
        values (${fileId}, ${gulf}, 'cv', ${PDF}, 10, 'clean', ${`uploads/${fileId}`}, ${OMAR}, ${NOW.toISOString()})`,
  );
  const updated = await admin.execute(
    sql`update intake.application_source s set file_ids = array[${fileId}]::uuid[] from intake.application a
        where a.id = s.application_id and a.person_id = ${personId} and a.job_id = ${jobId} returning s.application_id`,
  );
  expect(updated.length).toBeGreaterThan(0);
  return fileId;
};

/** Whether the member is issued a link to the file; null when it reads as missing. */
const linkFor = (userId: string, fileId: string) =>
  as(userId, async (ctx) => ((await files.issueReadLink(ctx, fileId)) ? 'issued' : null));

const storedRequest = async (requestId: string) => {
  const [row] = await admin.execute<{ status: string; message: string | null; facts: string[] }>(
    sql`select status, message, facts_asked as facts from evidence.request where id = ${requestId}`,
  );
  return row;
};
const sourcesOf = async (candidateId: string) => {
  const [row] = await admin.execute<{ n: number }>(
    sql`select count(*)::int as n from evidence.source where candidate_id = ${candidateId}`,
  );
  return row?.n;
};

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
  intake = createIntake(
    workspaces,
    createCandidates(workspaces, () => NOW),
    jobs,
    displayNamesInWorkspace,
    audit,
    () => NOW,
  );
  // As the web app wires them (apps/web/src/server/evidence.ts, files.ts); the search index is a fake.
  const peopleInReach = createPeopleInReach(workspaces);
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    createCandidateJobResolver(jobs),
    undefined,
    {
      searchSimilar: async (_workspaceId, _query, { names }) => {
        redacted = names;
        return nearest.map((ownerId) => ({ ownerId }));
      },
      names: workspaceNamesAsSystem,
    },
    undefined,
    peopleInReach,
  );
  files = createFiles({
    db: app,
    workspaces,
    audit,
    blobs: memoryBlobs(),
    malwareScanning: false,
    inReach: createFilesInReach(workspaces, peopleInReach, readFilesOnJobsAsSystem),
  });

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
  tarek = await apply(f1, 'Tarek Mansour');
  expect(await apply(d1, 'Tarek Mansour')).toBe(tarek);
  sami = await apply(f1, 'Sami Haddad');
  mariam = await apply(d1, 'Mariam Saleh');

  ofSami = await hold(sami, f1, 'harness');
  // The same write-up as Sami's: flagged against his.
  ofMariam = await hold(mariam, d1, 'harness');
  await as(OMAR, async (ctx) => {
    await evidence.recordEvidence(ctx, document(sami, writeUp('ledger'), null));
    const tareks = await evidence.recordEvidence(ctx, document(tarek, writeUp('ledger'), null));
    tareksSourceId = tareks.sourceId;
    tareksItemId = tareks.itemIds[0] ?? '';
    const flags = await evidence.listDuplicateFlags(ctx, sami);
    expect(flags).toHaveLength(2);
    hiddenFlagId = flags.find((f) => [f.candidateId, f.otherCandidateId].includes(mariam))?.id ?? '';
    seenFlagId = flags.find((f) => [f.candidateId, f.otherCandidateId].includes(tarek))?.id ?? '';
  });
  expect([hiddenFlagId, seenFlagId].every(Boolean)).toBe(true);
  // Tarek's answer to a Dune Logistics request, with a file.
  tareksDuneAnswerFileId = await store('portal', 'answer.pdf');
  const duneRequest = await as(OMAR, (ctx) =>
    evidence.createDraftRequest(ctx, { candidateId: tarek, jobId: d1, questionsOnly: true }),
  );
  const answered = await answer(duneRequest.id, tareksDuneAnswerFileId, OMAR);
  // A link he sent as an answer to that request (`via` portal), an interviewer's scorecard for that job, and a link
  // of his own that no request asked for.
  const read = { candidateId: tarek, label: 'Shipped product', synthetic: true };
  const [own, sentLink, scorecard] = await as(OMAR, async (ctx) => [
    await evidence.requestLinkRead(ctx, { ...read, url: 'https://own.credalent.example/' }),
    await evidence.requestLinkRead(ctx, { ...read, url: 'https://answer.credalent.example/' }),
    await evidence.recordInterviewSummary(ctx, {
      candidateId: tarek,
      jobId: d1,
      writtenAt: NOW,
      from: 'scorecard',
      items: [{ competencyId: COMPETENCY, excerpt: 'Explained the dispatch board.', strength: 'medium', level: 3 }],
      synthetic: true,
    }),
  ]);
  await admin.execute(sql`update evidence.link_read set via = 'portal' where source_id = ${sentLink.sourceId}`);
  await admin.execute(
    sql`insert into evidence.portal_submission (workspace_id, request_id, source_id, candidate_id, competency_id)
        values (${gulf}, ${duneRequest.id}, ${sentLink.sourceId}, ${tarek}, ${COMPETENCY})`,
  );
  tareksOwnLinkSourceId = own.sourceId;
  tareksDune = { ...answered, linkSourceId: sentLink.sourceId, interviewItemId: scorecard.itemIds[0] ?? '' };
}, 300_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe("Feature: A recruiter in a group reaches only that group's evidence and files (AIV-P2-219)", () => {
  // SAFETY: mutation check: `requestAccess` authorising on the first job in reach, not the stored request's ->
  // this test failed (Layla saved a message and the facts on Mariam Saleh's request)
  it('Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike', async () => {
    const before = await storedRequest(ofMariam.requestId);
    expect(before).toMatchObject({ status: 'draft', message: null });
    expect(await answers(LAYLA, byRequest(ofMariam.requestId))).toEqual(all403(byRequest('')));
    expect(await answers(LAYLA, byRequest(UNKNOWN))).toEqual(all403(byRequest('')));
    expect(await storedRequest(ofMariam.requestId)).toEqual(before);
  });

  // SAFETY: mutation check: `onRecord` taking the jobs of the first person in reach, whoever is asked -> this test
  // failed (Layla read Mariam Saleh's item, CVs and reads, and recorded evidence for her)
  // SAFETY: mutation check: resolveContradiction authorising on any job in reach, not the stored comparison's -> this
  // test failed (resolveContradiction answered "done" on Mariam Saleh's)
  it('Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike', async () => {
    const before = await sourcesOf(mariam);
    const hers = byId(ofMariam, mariam, d1);
    expect(await answers(LAYLA, hers)).toEqual(all403(hers));
    // Nor by naming a job she works on, for a person who is not on it: her own job's open request reads as none.
    expect(await answers(LAYLA, byId(ofMariam, mariam, f1))).toEqual({ ...all403(hers), getOpenRequest: 'done' });
    expect(await as(LAYLA, (ctx) => evidence.getOpenRequest(ctx, mariam, f1))).toBeNull();
    const nobody = {
      ...ofMariam,
      itemId: UNKNOWN,
      comparisonId: UNKNOWN,
      cvSourceId: UNKNOWN,
      documentSourceId: UNKNOWN,
      linkSourceId: UNKNOWN,
      repositorySourceId: UNKNOWN,
    };
    expect(await answers(LAYLA, byId(nobody, UNKNOWN, d1))).toEqual(all403(hers));
    // A read of one source answers null for a hidden one as for none, so a source never read refuses nobody's page.
    expect(await readsById(LAYLA, ofMariam)).toEqual([false, false, false, false]);
    expect(await readsById(LAYLA, nobody)).toEqual([false, false, false, false]);
    expect(await readsById(RANA, ofMariam)).toEqual([true, true, true, true]);
    expect(
      await answers(LAYLA, {
        hiddenFlag: (ctx) => evidence.resolveDuplicateFlag(ctx, hiddenFlagId, 'same_template'),
        unknownFlag: (ctx) => evidence.resolveDuplicateFlag(ctx, UNKNOWN, 'same_template'),
      }),
    ).toEqual({ hiddenFlag: '403', unknownFlag: '403' });
    // Nothing changed.
    expect(await sourcesOf(mariam)).toBe(before);
    const [stored] = await admin.execute<{ resolved: boolean; flagged: string | null }>(
      sql`select (select resolved_at is not null from evidence.comparison where id = ${ofMariam.comparisonId}) as resolved,
          (select resolution from evidence.duplicate_flag where id = ${hiddenFlagId}) as flagged`,
    );
    expect(stored).toEqual({ resolved: false, flagged: null });
  });

  it('works for a person on a Falcon Pay job, and a person on both is one record with the shared proof', async () => {
    const got = await answers(LAYLA, { ...byId(ofSami, sami, f1), ...byRequest(ofSami.requestId) });
    // Rule failures are not refusals: the CV is not a failed parse, an empty draft has nothing to send.
    expect(Object.entries(got).filter(([, was]) => was === '403' || was.startsWith('threw'))).toEqual([]);
    expect(got).toMatchObject({
      recordEvidence: 'done',
      linkToCompetency: 'done',
      resolveContradiction: 'done',
      requestCvParse: 'done',
      retryCvParse: 'evidence:not_retryable',
      planReread: 'done',
      rereadCv: 'evidence:not_retryable',
      requestRepositoryRefresh: 'done',
      createDraftRequests: 'done',
      listCandidateCvs: 'done',
      sendRequest: 'evidence:nothing_to_request',
      saveRequestMessage: 'done',
      saveRequestFacts: 'done',
      closeRequest: 'done',
      getRequest: 'done',
    });
    expect(await readsById(LAYLA, ofSami)).toEqual([true, true, true, true]);
    await as(LAYLA, async (ctx) => {
      expect((await evidence.listEvidenceForCandidate(ctx, sami, f1)).map((i) => i.id)).toContain(ofSami.itemId);
      expect(await evidence.listCandidateCvs(ctx, sami)).toHaveLength(1);
      // Tarek is on her job and on Dune Logistics': his proof is one record, hers to read.
      expect((await evidence.listEvidenceForCandidate(ctx, tarek, f1)).map((i) => i.id)).toContain(tareksItemId);
      await evidence.resolveDuplicateFlag(ctx, seenFlagId, 'same_template');
    });
    // The other job is not hers: nothing of his is linked, asked or read for it.
    const link = { competencyId: COMPETENCY, level: 2 };
    expect(
      await answers(LAYLA, {
        link: (ctx) => evidence.linkToCompetency(ctx, tareksItemId, { ...link, jobId: d1 }, 'Synthetic'),
        draft: (ctx) => evidence.createDraftRequest(ctx, { candidateId: tarek, jobId: d1, questionsOnly: true }),
        answers: (ctx) => evidence.getRequestAnswers(ctx, tarek, d1),
        evidence: (ctx) => evidence.listEvidenceForCandidate(ctx, tarek, d1),
      }),
    ).toEqual({ link: '403', draft: '403', answers: '403', evidence: '403' });
  });

  // SAFETY: mutation check: `narrowed` answering true for every candidate -> this test failed (the flag against
  // Mariam Saleh, her source, her CV status, her CV mentions and her skills came back to Layla)
  it('no list names a person outside her reach: "also submitted by another applicant" stays with an admin', async () => {
    const people = new Map([
      [sami, [sami]],
      [mariam, [mariam]],
    ]);
    const asked = new Map([
      [f1, [sami, mariam]],
      [d1, [mariam, tarek]],
    ]);
    const mentions = new Map([...asked].map(([jobId, ids]) => [jobId, { candidateIds: ids, mustHaves: [mustHave] }]));
    const read = (userId: string) =>
      as(userId, async (ctx) => ({
        flags: (await evidence.listDuplicateFlags(ctx, sami)).map((f) => f.id).toSorted(),
        sources: (await evidence.describeSources(ctx, [ofMariam.sourceId, ofSami.sourceId, tareksSourceId]))
          .map((s) => s.candidateId)
          .toSorted(),
        statuses: [...(await evidence.listCvStatusesForJobs(ctx, asked))].map(([jobId, rows]) => [
          jobId,
          rows.map((r) => r.candidateId),
        ]),
        mentions: [...(await evidence.listCvMentionsForJobs(ctx, mentions))].map(([jobId, by]) => [
          jobId,
          [...by.keys()],
        ]),
        noSkills: [...(await evidence.listNoRelatedSkills(ctx, people, [mustHave]))].toSorted(),
      }));
    const hers = [
      [f1, [sami]],
      [d1, []],
    ];
    expect(await read(LAYLA)).toEqual({
      flags: [seenFlagId],
      sources: [sami, tarek].toSorted(),
      statuses: hers,
      mentions: hers,
      noSkills: [sami],
    });
    // Nothing changes for a recruiter in no group, nor for the admin.
    const everything = {
      flags: [hiddenFlagId, seenFlagId].toSorted(),
      sources: [mariam, sami, tarek].toSorted(),
      statuses: [...asked],
      mentions: [...asked],
      noSkills: [mariam, sami].toSorted(),
    };
    expect(await read(RANA)).toEqual(everything);
    expect(await read(OMAR)).toEqual(everything);
  });

  // SAFETY: mutation check: `otherJobSources` answering an empty set for everyone -> this test failed (what Tarek sent
  // for the Dune Logistics request, and its interviewer's note, came back to Layla on her job)
  it("One candidate, one record: what entered through the other job's request or interview is not on hers", async () => {
    nearest = [tareksDune.itemId, tareksItemId];
    const read = (userId: string) =>
      as(userId, async (ctx) => {
        const items = (await evidence.listEvidenceForCandidate(ctx, tarek, f1)).map((i) => i.id);
        const found = await evidence.searchEvidence(ctx, {
          query: 'replayed cases',
          applications: [{ candidateId: tarek, jobId: f1 }],
        });
        return {
          shared: items.includes(tareksItemId),
          answer: items.includes(tareksDune.itemId),
          interview: items.includes(tareksDune.interviewItemId),
          links: (await evidence.listWorkLinks(ctx, tarek, f1)).map((l) => l.sourceId).toSorted(),
          sources: (await evidence.describeSources(ctx, [tareksDune.sourceId, tareksSourceId])).map((s) => s.id),
          hits: found.status === 'found' ? found.hits.map((h) => h.itemId).toSorted() : found.status,
          pending: await evidence.countPendingReads(ctx, f1, [tarek]),
        };
      });
    expect(await read(LAYLA)).toEqual({
      shared: true,
      answer: false,
      interview: false,
      links: [tareksOwnLinkSourceId],
      sources: [tareksSourceId],
      hits: [tareksItemId],
      pending: 1,
    });
    await as(LAYLA, async (ctx) => {
      expect(await evidence.getLinkRead(ctx, tareksDune.linkSourceId)).toBeNull();
      expect(await evidence.getLinkRead(ctx, tareksOwnLinkSourceId)).not.toBeNull();
    });
    // Nor is it hers to link to her job's competencies: that would score her job on it.
    // SAFETY: mutation check: the hidden-source check dropped from linkToCompetency -> this test failed (it was linked)
    const link = { jobId: f1, competencyId: COMPETENCY, level: 2 };
    expect(
      await refusal(as(LAYLA, (ctx) => evidence.linkToCompetency(ctx, tareksDune.itemId, link, 'Synthetic'))),
    ).toBe('403');
    // Nor to record a certificate on, nor to read a flag against, though Tarek is on her job.
    // SAFETY: mutation check: the hidden-source check dropped from recordCredential -> this test failed (it was stored)
    // SAFETY: mutation check: the source ids dropped from resolveDuplicateFlag -> this test failed (it was resolved)
    const [wasKind] = await admin.execute<{ kind: string }>(
      sql`select kind from evidence.source where id = ${tareksDune.sourceId}`,
    );
    await admin.execute(sql`update evidence.source set kind = 'certification' where id = ${tareksDune.sourceId}`);
    const certificate = {
      issuer: 'Example Testing Institute',
      name: 'Testing Foundation',
      awardedOn: '2026-05-01',
      verificationUrl: null,
      confirmed: false,
      supportsItemId: null,
    };
    const where = { candidateId: tarek, jobId: f1, sourceId: tareksDune.sourceId };
    expect(await refusal(as(LAYLA, (ctx) => evidence.recordCredential(ctx, where, certificate)))).toBe(
      'evidence:not_found',
    );
    await admin.execute(
      sql`update evidence.source set kind = ${wasKind?.kind ?? ''} where id = ${tareksDune.sourceId}`,
    );
    const flagId = crypto.randomUUID();
    await admin.execute(sql`insert into evidence.duplicate_flag select (jsonb_populate_record(f, jsonb_build_object(
        'id', ${flagId}::text, 'resolution', null, 'resolved_by', null, 'resolved_at', null,
        'candidate_id', ${tarek}::text, 'source_id', ${tareksDune.sourceId}::text,
        'other_candidate_id', ${sami}::text, 'other_source_id', ${ofSami.sourceId}::text))).*
      from evidence.duplicate_flag f where f.id = ${seenFlagId}`);
    expect(await refusal(as(LAYLA, (ctx) => evidence.resolveDuplicateFlag(ctx, flagId, 'same_template')))).toBe('403');
    await admin.execute(sql`delete from evidence.duplicate_flag where id = ${flagId}`);
    // Nothing changes for a recruiter in no group.
    expect(await read(RANA)).toEqual({
      shared: true,
      answer: true,
      interview: true,
      links: [tareksOwnLinkSourceId, tareksDune.linkSourceId].toSorted(),
      sources: [tareksDune.sourceId, tareksSourceId].toSorted(),
      hits: [tareksDune.itemId, tareksItemId].toSorted(),
      pending: 2,
    });
  });

  // SAFETY: mutation check: `asWholeWorkspace` removed from the search's `names` in createEvidence -> this test failed
  // (as Layla the names to redact held no "Mariam Saleh")
  // SAFETY: mutation check: `mayView` answering true in searchEvidence -> this test failed (Mariam Saleh's item was a hit)
  it('search: a hidden person is never a hit, and her name is still redacted from what Layla types', async () => {
    nearest = [ofMariam.itemId, ofSami.itemId, tareksItemId];
    // Every application the caller could name, also ones she does not have.
    const applications = [
      { candidateId: sami, jobId: f1 },
      { candidateId: mariam, jobId: d1 },
      { candidateId: tarek, jobId: d1 },
    ];
    const search = (userId: string) =>
      as(userId, async (ctx) => {
        const found = await evidence.searchEvidence(ctx, { query: 'replayed cases', applications });
        return found.status === 'found'
          ? found.hits.map((h) => `${h.candidateId} ${h.jobId}`).toSorted()
          : found.status;
      });
    expect(await search(LAYLA)).toEqual([`${sami} ${f1}`]);
    expect([...redacted].toSorted()).toEqual(['Mariam Saleh', 'Sami Haddad', 'Tarek Mansour']);
    expect(await search(RANA)).toEqual([`${sami} ${f1}`, `${mariam} ${d1}`, `${tarek} ${d1}`].toSorted());
    // The scope is put back after the names are read: she still reads only her people.
    const seen = await as(LAYLA, async (ctx) => {
      await evidence.searchEvidence(ctx, { query: 'replayed cases', applications });
      return [
        ...(await ctx.tx.execute<{ name: string }>(sql`select display_name as name from candidates.person order by 1`)),
      ];
    });
    expect(seen.map((p) => p.name)).toEqual(['Sami Haddad', 'Tarek Mansour']);
  });

  // SAFETY: mutation check: `if (seen && !seen.has(…)) return null` removed from issueReadLink -> this test failed
  // (Layla was issued a link to Mariam Saleh's write-up)
  // SAFETY: mutation check: `readFileOwnersAsSystem` giving a request's answer source no job (any job the person is
  // on) -> this test failed (Layla was issued a link to the file Tarek Mansour sent for the Dune Logistics request)
  // SAFETY: mutation check: the people filter dropped from createFilesInReach.files (every held file in reach) ->
  // this test failed (Mariam Saleh's files, names and states came back, and Tarek's Dune Logistics answer)
  it('Scenario: a CV or evidence file link. A Dune-only file reads as a missing one, a Falcon one is issued', async () => {
    await answer(ofSami.requestId, ofSami.answerFileId, LAYLA);
    await answer(ofMariam.requestId, ofMariam.answerFileId, OMAR);
    const theirs = [ofSami.fileId, ofSami.cvFileId, ofSami.answerFileId];
    const hidden = [ofMariam.fileId, ofMariam.cvFileId, ofMariam.answerFileId, tareksDuneAnswerFileId];
    for (const fileId of theirs) expect(await linkFor(LAYLA, fileId)).toBe('issued');
    for (const fileId of [...hidden, UNKNOWN]) expect(await linkFor(LAYLA, fileId)).toBeNull();
    for (const fileId of hidden) expect(await linkFor(RANA, fileId)).toBe('issued');
    // No link, no audit entry: only the one issued to Rana.
    const issued = await createAudit(app).listFor(gulf, { type: 'file', id: ofMariam.fileId });
    expect(issued.map((e) => e.action)).toEqual(['file.link_issued']);

    const everyFile = [...theirs, ...hidden];
    const seen = (userId: string) =>
      as(userId, async (ctx) => ({
        states: [...(await files.downloadStates(ctx, everyFile)).keys()].toSorted(),
        names: [...(await files.fileNames(ctx, everyFile)).keys()].toSorted(),
      }));
    expect(await seen(LAYLA)).toEqual({ states: theirs.toSorted(), names: theirs.toSorted() });
    expect(await seen(RANA)).toEqual({ states: everyFile.toSorted(), names: everyFile.toSorted() });
  });

  // A file an application arrived with that evidence never held (a CV before its parse is queued): intake links it.
  // SAFETY: mutation check: the files that arrived on her jobs left out of createFilesInReach.files -> this test
  // failed (her own job's arrived CV read as a missing file)
  // SAFETY: mutation check: every file id asked counted as arrived -> this test failed (the Dune arrival was issued)
  it('a file that arrived with an application is hers on a job she sees, and a missing one on a job she does not', async () => {
    const [hers, theirs] = [await arrived(sami, f1), await arrived(mariam, d1)];
    expect(await linkFor(LAYLA, hers)).toBe('issued');
    expect(await linkFor(LAYLA, theirs)).toBeNull();
    expect(await linkFor(RANA, theirs)).toBe('issued');
  });

  // AIV-P1-707: the profile's CV card names the job each CV came in on.
  // SAFETY: mutation check: `reachJobIds` not asked in filesOfPerson and the policy application_job_scope set to true ->
  // this test failed (Layla was told of the Dune job); with either one of the two in place it passes
  it('the files a person on both groups’ jobs applied with are hers only for the job she sees', async () => {
    const [hers, theirs] = [await arrived(tarek, f1), await arrived(tarek, d1)];
    const of = async (userId: string) =>
      (await as(userId, (ctx) => intake.filesOfPerson(ctx, tarek))).filter(
        (f) => f.fileId === hers || f.fileId === theirs,
      );
    expect(await of(LAYLA)).toEqual([{ fileId: hers, jobId: f1 }]);
    expect((await of(RANA)).map((f) => f.jobId).toSorted()).toEqual([f1, d1].toSorted());
  });

  // SAFETY: mutation check: the `mine` filter dropped from listAnsweredRequests and `app.job_scope` set to 'all' around
  // its read -> this test failed (her answered request on the Dune Logistics job was listed); re-checked 28 Dec 2026
  // (AIV-P2-229): with the filter alone dropped it passes, the job scope policy on evidence.request hides the row.
  // SAFETY: mutation check: the `seen` filter dropped from refusedUploadCounts -> this test failed (the refused file of
  // the Dune Logistics request was counted)
  it('My desk: her answered requests and their refused uploads hold only the jobs she sees', async () => {
    // A request she sent on a job that has since left her reach.
    await admin.execute(sql`update evidence.request set requested_by = ${LAYLA} where id = ${ofMariam.requestId}`);
    for (const requestId of [ofSami.requestId, ofMariam.requestId])
      await admin.execute(
        sql`insert into files.file (id, workspace_id, purpose, content_type, size_bytes, status, blob_path, uploaded_by, created_at)
            values (${crypto.randomUUID()}, ${gulf}, 'portal', ${PDF}, 10, 'infected', ${`uploads-quarantine/${requestId}`}, ${requestId}, ${NOW.toISOString()})`,
      );
    const both = [ofSami.requestId, ofMariam.requestId];
    await as(LAYLA, async (ctx) => {
      expect((await evidence.listAnsweredRequests(ctx)).map((r) => r.requestId)).toEqual([ofSami.requestId]);
      expect([...(await files.refusedUploadCounts(ctx, both))]).toEqual([[ofSami.requestId, 1]]);
    });
    await as(RANA, async (ctx) =>
      expect([...(await files.refusedUploadCounts(ctx, both)).keys()].toSorted()).toEqual(both.toSorted()),
    );
    await look('look');
    try {
      await as(LAYLA, async (ctx) =>
        expect((await evidence.listAnsweredRequests(ctx)).map((r) => r.requestId).toSorted()).toEqual(both.toSorted()),
      );
    } finally {
      await look(null);
    }
  });

  // SAFETY: mutation check: the `mine` filter dropped from listAnsweredRequests and `app.job_scope` set to 'all' around
  // its read -> this test failed (the questions-only request she sent on the Dune Logistics job was listed). With the
  // filter alone dropped it passes: the job scope policy on evidence.request is the second layer and hides it.
  it('My desk: a request of only practical facts or only questions is narrowed to the jobs she sees too (AIV-P2-229)', async () => {
    const mark = await apply(d1, 'Mark Reyes');
    const [facts, questions] = await as(OMAR, async (ctx) => {
      const onFalcon = await evidence.createDraftRequest(ctx, { candidateId: tarek, jobId: f1, questionsOnly: true });
      await evidence.saveRequestFacts(ctx, onFalcon.id, ['notice']);
      const onDune = await evidence.createDraftRequest(ctx, { candidateId: mark, jobId: d1, questionsOnly: true });
      const question = {
        id: crypto.randomUUID(),
        type: 'short_text',
        label: 'When could you start?',
        help: '',
        required: true,
        options: [],
        competencyId: '',
        task: '',
        minutes: '',
        aiPolicy: '',
      };
      await evidence.saveRequestQuestions(ctx, onDune.id, [question]);
      // His answer as the portal stores it.
      await ctx.tx.execute(
        sql`insert into evidence.request_question_answer (workspace_id, request_id, question_id, text, updated_at)
            values (${gulf}, ${onDune.id}, ${question.id}, 'In January.', ${NOW.toISOString()})`,
      );
      return [onFalcon.id, onDune.id];
    });
    // Both sent by her, answered and processed; the Dune Logistics job has since left her reach.
    await admin.execute(sql`update evidence.request set status = 'answered', sent_at = ${NOW.toISOString()},
        requested_by = ${LAYLA}, ingested_at = ${NOW.toISOString()} where id in (${facts}, ${questions})`);
    const hers = () => as(LAYLA, async (ctx) => (await evidence.listAnsweredRequests(ctx)).map((r) => r.requestId));
    try {
      expect(await hers()).toContain(facts);
      expect(await hers()).not.toContain(questions);
      await look('look');
      expect(await hers()).toEqual(expect.arrayContaining([facts, questions]));
    } finally {
      await look(null);
      // Tarek Mansour's next request on this job is another test's.
      await admin.execute(sql`delete from evidence.request where id in (${facts}, ${questions})`);
    }
  });

  // SAFETY: mutation check: `uploading` authorising on the first job in reach, whatever job is named -> this test
  // failed (her upload naming the Dune Logistics job got a ticket)
  it('her own uploads name the job they are for: refused with none, and for a job outside her reach', async () => {
    const cv = { purpose: 'cv' as const, fileName: 'cv.pdf', contentType: PDF, size: pdf.length };
    expect(await refusal(as(LAYLA, (ctx) => files.requestUpload(ctx, cv)))).toBe('403');
    expect(await refusal(as(LAYLA, (ctx) => files.requestUpload(ctx, cv, d1)))).toBe('403');
    const ticket = await as(LAYLA, (ctx) => files.requestUpload(ctx, cv, f1));
    expect(await refusal(as(LAYLA, (ctx) => files.getStatus(ctx, ticket.fileId)))).toBe('403');
    expect(await refusal(as(LAYLA, (ctx) => files.findCleanUpload(ctx, ticket.fileId, d1)))).toBe('403');
    await as(LAYLA, async (ctx) => {
      expect(await files.getStatus(ctx, ticket.fileId, f1)).toBe('pending');
      expect(await files.findCleanUpload(ctx, ticket.fileId, f1)).toBeNull();
      expect(await files.discardUploads(ctx, [ticket.fileId], async () => new Set(), f1)).toBe(1);
    });
    // A recruiter in no group uploads as before, with no job named.
    const ranas = await as(RANA, (ctx) => files.requestUpload(ctx, cv));
    expect(await as(RANA, (ctx) => files.getStatus(ctx, ranas.fileId))).toBe('pending');
  });

  // SAFETY: mutation check: the answers' links left out of jobBoundSources -> this test failed (the link Tarek sent
  // for her job too stayed hidden from her)
  it('a link he sent for both jobs is hers too', async () => {
    const hers = () => as(LAYLA, async (ctx) => (await evidence.listWorkLinks(ctx, tarek, f1)).map((l) => l.sourceId));
    expect(await hers()).not.toContain(tareksDune.linkSourceId);
    const requestId = crypto.randomUUID();
    await admin.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by, status,
        sent_at, created_at)
      values (${requestId}, ${gulf}, ${tarek}, ${f1}, ${LAYLA}, 'opened', ${NOW.toISOString()}, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into evidence.request_item (workspace_id, request_id, competency_id, kind, claim)
      values (${gulf}, ${requestId}, ${COMPETENCY}, 'ask', 'Show the retrieval work.')`);
    await admin.execute(sql`insert into evidence.request_answer (workspace_id, request_id, competency_id, link,
        interview, updated_at)
      select ${gulf}, ${requestId}, ${COMPETENCY}, url, false, ${NOW.toISOString()} from evidence.link_read
        where source_id = ${tareksDune.linkSourceId}`);
    // Saved to finish later: he has not sent it, so it says nothing to anyone yet.
    // SAFETY: mutation check: the sent condition dropped from the links of jobBoundSources -> this test failed
    expect(await hers()).not.toContain(tareksDune.linkSourceId);
    await admin.execute(sql`update evidence.request set status = 'answered', ingested_at = ${NOW.toISOString()}
      where id = ${requestId}`);
    expect(await hers()).toContain(tareksDune.linkSourceId);
    await admin.execute(sql`delete from evidence.request where id = ${requestId}`);
  });

  // SAFETY: mutation check: `onCandidate` dropped from draftInvitation -> this test failed (Mariam Saleh's work was
  // drafted from for Layla)
  it('inviting someone from one of her jobs to another drafts from their work; a person she does not see is refused', async () => {
    const f2 = (
      await as(OMAR, (ctx) =>
        jobs.createJob(ctx, {
          title: 'Falcon analyst',
          jobType: 'ai_llm_engineering',
          description: 'Falcon analyst, a synthetic job.',
          synthetic: true,
          clientId: falcon,
        }),
      )
    ).id;
    const draft = (candidateId: string, jobId: string) =>
      refusal(evidence.draftInvitation((work) => as(LAYLA, work), { candidateId, jobId }));
    // Sami is on Falcon Pay's first job only: no application on the one he is invited to.
    expect(await draft(sami, f2)).toBe('done');
    expect(await draft(mariam, f2)).toBe('403');
    expect(await draft(sami, d1)).toBe('403');
    expect(await draft(UNKNOWN, f2)).toBe('403');
  });

  // SAFETY: mutation check: the last `authorize(ctx, action, job)` removed from `onRecord` and from `requestAccess`
  // (a job in reach is enough) -> this test failed (Layla wrote on the job she only looks at)
  it('"Can look": she reads the job\'s evidence, requests and files, and changes nothing', async () => {
    await look('look');
    try {
      await as(LAYLA, async (ctx) => {
        expect((await evidence.listEvidenceForCandidate(ctx, mariam, d1)).map((i) => i.id)).toContain(ofMariam.itemId);
        // The job is hers to read now, so is what Tarek sent for it.
        expect((await evidence.listWorkLinks(ctx, tarek, f1)).map((l) => l.sourceId)).toContain(
          tareksDune.linkSourceId,
        );
        expect((await evidence.listDuplicateFlags(ctx, sami)).map((f) => f.id).toSorted()).toEqual(
          [hiddenFlagId, seenFlagId].toSorted(),
        );
        expect((await evidence.getRequest(ctx, ofMariam.requestId))?.candidateId).toBe(mariam);
        expect(await evidence.listRequestQuestions(ctx, ofMariam.requestId)).toEqual([]);
        expect(await evidence.listCandidateCvs(ctx, mariam)).toHaveLength(1);
        expect((await evidence.getRequestAnswers(ctx, mariam, d1))?.rows.map((r) => r.fileId)).toEqual([
          ofMariam.answerFileId,
        ]);
        expect(await files.issueReadLink(ctx, ofMariam.fileId)).not.toBeNull();
        expect(await files.issueReadLink(ctx, tareksDuneAnswerFileId)).not.toBeNull();
      });
      const tries: Record<string, Try> = {
        ...requestWrites(ofMariam.requestId),
        ...Object.fromEntries(Object.entries(byId(ofMariam, mariam, d1)).filter(([name]) => !/^(get|list)/.test(name))),
        resolveFlag: (ctx) => evidence.resolveDuplicateFlag(ctx, hiddenFlagId, 'same_template'),
        upload: (ctx) =>
          files.requestUpload(ctx, { purpose: 'cv', fileName: 'cv.pdf', contentType: PDF, size: pdf.length }, d1),
      };
      expect(await answers(LAYLA, tries)).toEqual(all403(tries));
      const [flag] = await admin.execute<{ resolution: string | null }>(
        sql`select resolution from evidence.duplicate_flag where id = ${hiddenFlagId}`,
      );
      expect(flag?.resolution).toBeNull();
    } finally {
      await look(null);
    }
    expect(await refusal(as(LAYLA, (ctx) => evidence.listEvidenceForCandidate(ctx, mariam, d1)))).toBe('403');
  });

  it('a recruiter in no group is unchanged: every person, request and file of the workspace, with no job named', async () => {
    await as(RANA, async (ctx) => {
      expect((await evidence.listEvidenceForCandidate(ctx, mariam, d1)).map((i) => i.id)).toContain(ofMariam.itemId);
      expect(await evidence.getRequest(ctx, UNKNOWN)).toBeNull();
      expect(await evidence.getCvParse(ctx, ofMariam.cvSourceId)).toMatchObject({ status: 'pending' });
      expect(await evidence.listCandidateCvs(ctx, mariam)).toHaveLength(1);
      await evidence.recordEvidence(ctx, document(mariam, writeUp('rota'), null));
      await evidence.resolveDuplicateFlag(ctx, hiddenFlagId, 'needs_follow_up');
      await evidence.resolveContradiction(ctx, ofMariam.comparisonId, resolution);
    });
    expect(
      await answers(RANA, {
        unknownFlag: (ctx) => evidence.resolveDuplicateFlag(ctx, UNKNOWN, 'same_template'),
        unknownComparison: (ctx) => evidence.resolveContradiction(ctx, UNKNOWN, resolution),
        unknownRequest: (ctx) => evidence.saveRequestMessage(ctx, UNKNOWN, 'Hello.'),
      }),
    ).toEqual({
      unknownFlag: 'evidence:flag_not_found',
      unknownComparison: 'evidence:comparison_not_found',
      unknownRequest: 'evidence:request_not_found',
    });
  });
});
