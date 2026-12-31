import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createAiClient, fakeProvider, type AiProvider } from '@credalent/ai';
import { createSearchIndex } from '@credalent/ai/search';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment, createAssessmentHandlers } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import {
  createCandidates,
  createContactRecorder,
  nameUnnamedPerson,
  readPersonAsSystem,
} from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, handleIn, type Delivery, type Handler, limiter } from '@credalent/db/consumer';
import { createRelay } from '@credalent/db/relay';
import type { EvidenceContract, EvidencePortal, FactAsk, RecordEvidenceInput } from '@credalent/evidence';
import {
  createEvidence,
  createEvidenceMappingHandlers,
  createEvidencePortal,
  createFileReadHandlers,
  createEvidenceSearchHandler,
  createLinkReadHandler,
  createRequestAnsweredHandler,
  readEvidenceForJobAsSystem,
} from '@credalent/evidence/composition';
import type { FilesContract } from '@credalent/files';
import {
  createCleanFileReader,
  createStepsCleanFileReader,
  createFiles,
  createPortalUploads,
  type BlobStore,
} from '@credalent/files/composition';
import {
  ForbiddenError,
  WorkspacePausedError,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import {
  createAiTokenBudget,
  createHeldMessages,
  createWorkspaces,
  takesAnswersAsSystem,
} from '@credalent/workspaces/composition';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { MockEmbeddingModelV4 } from 'ai/test';
import { sql } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deferred, untilLockWait } from './lockWait.ts';
import { PLAN_MARKER, putOnPlus } from './plusFixture.ts';
import { failUnmocked } from './unmocked.ts';
import { seedJobRow } from './jobRow.ts';

// AIV-P1-042 acceptance scenarios against real PostgreSQL as aivera_app: what Sara sends on the upload portal becomes
// evidence, is mapped only to what was asked, re-assesses her, and is deleted on her request. The worker's handlers run
// as the worker wires them, fed by the relay; Blob storage is in memory, Document Intelligence is msw, and the model is
// the fake one. The jobs and intake reads are stubbed (their own tests cover them). Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const NOW = new Date('2026-11-20T09:00:00.000Z');
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const RUBRIC = '0190d4a2-0000-7000-8000-0000000a0001';
const LLM = '0190d4a2-0000-7000-8000-0000000c0e01';
const COST = '0190d4a2-0000-7000-8000-0000000c0e02';
const ARABIC = '0190d4a2-0000-7000-8000-0000000c0e03';
const DI = 'https://docintel.credalent.example';
const PDF = 'application/pdf';
const COST_CLAIM = 'I cut cost per request by 40%.';
const ARABIC_CLAIM = 'I built a Gulf Arabic evaluation set for our assistant.';
const EXPORT_LINE = 'Cost per request fell from 0.042 to 0.025 USD after caching';
// AIV-P1-275: Lukas's CV line, and the document he sends that disagrees with it on the team's size.
const LUKAS_CV_LINE = 'Led a team of 4 engineers that built the checkout end-to-end suite.';
const LUKAS_DOC_LINE = 'The checkout end-to-end suite was built by a team of 9 engineers.';
// A reference call on the same competency: an independent source, no number to compare.
const LUKAS_REFERENCE = 'His manager confirmed he owned the checkout end-to-end suite';
const OCR_LINE = 'Arabic OCR pipeline: 1,200 scanned invoices read, 96% of fields correct'; // AIV-P4-002
// AIV-P1-466 to AIV-P1-468: a CV line nothing in the rubric speaks to, and one the model rates above Supporting.
const NOTHING_LINE = 'Enjoys long-distance running and chess.';
const CAPPED_LINE = 'Ran the merchant assistant for every payments partner.';
/** What Document Intelligence reads from the next uploaded file. */
let docLine = EXPORT_LINE;

const competencies = [
  { id: LLM, name: 'LLM systems in production', weightPercent: 50 },
  { id: COST, name: 'Cost and reliability', weightPercent: 30 },
  { id: ARABIC, name: 'Arabic and bilingual NLP', weightPercent: 20 },
].map((c) => ({ ...c, evidenceExpected: 'Work someone can inspect.', levelNeeded: 2, type: 'mandatory' as const }));

/** The fake model's mapping: S1 is Sara's CV, S2 her dashboard export. The export's LLM link is outside the ask. */
const mapAnswer = JSON.stringify({
  links: [
    {
      competencyId: COST,
      strength: 'medium',
      label: 'submitted',
      level: 3,
      limit: 'A dashboard export: the numbers, not how the cut was made.',
      citations: [{ sourceId: 'S2', quote: EXPORT_LINE }],
    },
    {
      competencyId: LLM,
      strength: 'medium',
      label: 'submitted',
      level: 3,
      limit: 'A dashboard export only.',
      citations: [{ sourceId: 'S2', quote: EXPORT_LINE }],
    },
    {
      competencyId: COST,
      strength: 'supporting',
      label: 'claim',
      level: 3,
      limit: 'A claim until a document or a second source supports it.',
      citations: [{ sourceId: 'S1', quote: COST_CLAIM }],
    },
    {
      competencyId: ARABIC,
      strength: 'supporting',
      label: 'claim',
      level: 3,
      limit: 'A claim until a document or a second source supports it.',
      citations: [{ sourceId: 'S1', quote: ARABIC_CLAIM }],
    },
  ],
  changes: [],
});

/**
 * Once she sends it, the model sees the export alone as S1 (AIV-P1-260): her CV is unchanged, so its links are kept.
 */
const exportAnswer = JSON.stringify({
  links: JSON.parse(mapAnswer)
    .links.slice(0, 2)
    .map((l: object) => ({ ...l, citations: [{ sourceId: 'S1', quote: EXPORT_LINE }] })),
  changes: [],
});

/**
 * AIV-P1-286: a note on the upload page, which the fake model calls submitted, Medium, at level 3 for Cost. Once she
 * sends it, the model sees the note alone as S1 (AIV-P1-260): his CV is unchanged, so its links are kept.
 */
const NOTE = 'I added a response cache in front of the model and cut the cost per request.';
// AIV-P1-575: the one portal link this suite reads; every other link stays unreachable.
const LINK = 'https://work.credalent.example/mark/cost';
const LINK_LINE = 'A write-up of the response cache that cut the cost per request.';
const noteAnswer = JSON.stringify({
  links: [
    {
      competencyId: COST,
      strength: 'medium',
      label: 'submitted',
      level: 3,
      limit: 'A note.',
      citations: [{ sourceId: 'S1', quote: NOTE }],
    },
  ],
  changes: [],
});

/** The model's links for one source sent alone, as S1: Lukas's CV, then his document (AIV-P1-275). */
const alone = (competencyId: string, quote: string, label: 'claim' | 'submitted', level: number) =>
  JSON.stringify({
    links: [
      {
        competencyId,
        strength: label === 'claim' ? 'supporting' : 'medium',
        label,
        level,
        limit: 'A claim until a document or a second source supports it.',
        citations: [{ sourceId: 'S1', quote }],
      },
      ...(quote === LUKAS_CV_LINE
        ? [
            {
              competencyId: ARABIC,
              strength: 'supporting',
              label: 'claim',
              level: 3,
              limit: 'A claim until a document or a second source supports it.',
              citations: [{ sourceId: 'S1', quote: ARABIC_CLAIM }],
            },
          ]
        : []),
    ],
    changes: [],
  });

/** AIV-P1-467: the model rates a CV line Strong, which the guard stores at Supporting as a claim. */
const cappedAnswer = JSON.stringify({
  links: [
    {
      competencyId: LLM,
      strength: 'strong',
      label: 'claim',
      level: 4,
      limit: 'A CV line.',
      citations: [{ sourceId: 'S1', quote: CAPPED_LINE }],
    },
  ],
  changes: [],
});

/** Before she sends anything, or after it is deleted, the model sees her CV alone. */
const cvAnswer = JSON.stringify({
  links: JSON.parse(mapAnswer).links.slice(2),
  changes: [],
});

const docintel = setupServer(
  http.post(`${DI}/documentintelligence/documentModels/prebuilt-layout:analyze`, () =>
    HttpResponse.json(null, {
      status: 202,
      headers: {
        'operation-location': `${DI}/documentintelligence/documentModels/prebuilt-layout/analyzeResults/x?api-version=2024-11-30`,
      },
    }),
  ),
  http.get(`${DI}/documentintelligence/documentModels/prebuilt-layout/analyzeResults/:id`, () =>
    HttpResponse.json({
      status: 'succeeded',
      analyzeResult: {
        apiVersion: '2024-11-30',
        modelId: 'prebuilt-layout',
        content: docLine,
        pages: [
          {
            pageNumber: 1,
            angle: 0,
            width: 8.2639,
            height: 11.6944,
            unit: 'inch',
            words: [],
            lines: [
              {
                content: docLine,
                polygon: [1, 0, 7, 0, 7, 0.15, 1, 0.15],
                spans: [{ offset: 0, length: docLine.length }],
              },
            ],
            spans: [{ offset: 0, length: docLine.length }],
          },
        ],
        styles: [],
      },
    }),
  ),
);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let workspaces: WorkspacesContract;
let candidates: CandidatesContract;
let evidence: EvidenceContract;
let files: FilesContract;
let uploads: ReturnType<typeof createPortalUploads>;
let portal: EvidencePortal;
let consumer: ReturnType<typeof createConsumer>;
let handlers: Handler<unknown>[];
let w1: string;
let w2: string;
let assessment: Pick<AssessmentContract, 'listRanking'>;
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

// Uncovered must-haves are asked beside open claims (AIV-P1-564), and no claim here is on LLM, which these scenarios
// keep outside the ask: so it is desirable, save in the scenarios about asking for it.
const desirable = new Set<string>([LLM]);
afterEach(() => {
  desirable.clear();
  desirable.add(LLM);
});
const approvedRubric = async () => ({
  id: RUBRIC,
  competencies: competencies.map((competency) => ({
    ...competency,
    packKey: null,
    ...(desirable.has(competency.id) && { type: 'desirable' as const }),
  })),
});
const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: ALEX }, workspaceId, fn);
const rows = <T extends Record<string, unknown>>(workspaceId: string, query: ReturnType<typeof sql>) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute<T>(query))]);

const claims = (candidateId: string): RecordEvidenceInput => ({
  candidateId,
  source: { kind: 'cv', label: 'CV', url: null, blobFileId: null, capturedAt: NOW, checkedAt: null, checkMethod: null },
  // As a CV parse records them: unlinked, so mapping links them, and the request asks about the mapped lines.
  items: [[COST_CLAIM], [ARABIC_CLAIM]].map(([excerpt = '']) => ({
    excerpt,
    excerptSpan: null,
    provenance: 'claim' as const,
    strength: 'supporting' as const,
    limit: 'A claim until a document or a second source supports it.',
  })),
  synthetic: true,
});

/** A request sent to the candidate for Senior AI Engineer, and its link's token. */
async function sent(candidateId: string, facts: FactAsk[] = []) {
  const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId: JOB }));
  if (facts.length) await as(w1, (ctx) => evidence.saveRequestFacts(ctx, draft.id, facts));
  const { portalToken } = await as(w1, (ctx) =>
    evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
      async () => ({
        messageId: crypto.randomUUID(),
      }),
    ),
  );
  return { requestId: draft.id, token: portalToken };
}

/** The browser's steps through the link: the upload ticket, the PUT into quarantine, then the dev settle. */
async function upload(token: string): Promise<string> {
  const data = Buffer.from('%PDF-1.7 synthetic dashboard export');
  const done = await portal.withToken(token, async ({ tx, workspaceId, request }) => {
    const u = { tx, workspaceId, userId: request.id };
    const ticket = await uploads.requestUpload(
      u,
      { fileName: 'cost-dashboard.pdf', contentType: PDF, size: data.length },
      10,
    );
    stored.set(`uploads-quarantine/w/${workspaceId}/${ticket.fileId}`, { data, contentType: PDF });
    return ticket.fileId;
  });
  const fileId = done?.value ?? '';
  const settled = await portal.withToken(token, ({ tx, workspaceId, request }) =>
    uploads.complete({ tx, workspaceId, userId: request.id }, fileId),
  );
  expect(settled?.value).toBe('clean');
  return fileId;
}

/** Relays the evidence and files outboxes and delivers each envelope to the worker's handlers, until none is left. */
async function pump(to = consumer) {
  const handled = new Set<string>();
  for (let pass = 0; pass < 10; pass++) {
    const batch: Envelope[] = [];
    await createRelay({
      db: relayDb,
      schemas: ['evidence', 'files'],
      queueFor: () => 'worker',
      send: async (_queue, envelope) => void batch.push(envelope),
      now: () => NOW,
    })();
    if (!batch.length) return handled;
    for (const envelope of batch) {
      const settled: string[] = [];
      const delivery: Delivery = {
        body: envelope,
        deliveryCount: 1,
        complete: async () => void settled.push('complete'),
        abandon: async () => void settled.push('abandon'),
        deadLetter: async (reason) => void settled.push(reason),
      };
      await to.handle(delivery);
      // Events nothing here handles (sent, opened) are dead-lettered as unknown; every other one must complete.
      if (settled[0] !== 'unknown event type') {
        expect(settled, envelope.type).toEqual(['complete']);
        handled.add(envelope.type);
      }
    }
  }
  return handled;
}

const portalSources = (candidateId: string) =>
  rows<{ id: string; kind: string }>(
    w1,
    sql`select id, kind from evidence.source where candidate_id = ${candidateId} and kind = 'portal_submission'`,
  );
/** Portal submission rows as the workspace sees them under row-level security alone: no workspace filter. */
const count = (workspaceId: string) =>
  rows<{ n: number }>(workspaceId, sql`select count(*)::int as n from evidence.portal_submission`);
const results = (candidateId: string) =>
  rows<{
    backed_score: number;
    upper_bound: number;
    competencies: { competencyId: string; proven: { level: number }; claimedLevel: number; claimItemIds: string[] }[];
  }>(
    w1,
    sql`select backed_score, upper_bound, competencies from assessment.result where candidate_id = ${candidateId}
      order by assessed_at, id`,
  );

/** The candidate's place in the job's ranking (AIV-P1-275), or undefined when unranked. */
const rankOf = (candidateId: string) =>
  as(w1, async (ctx) => {
    const ranking = await assessment.listRanking(ctx, JOB);
    return ranking.status === 'ranked' ? ranking.rows.find((r) => r.candidateId === candidateId)?.rank : undefined;
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  candidates = createCandidates(workspaces, () => NOW);
  // The ranking reads only the job's id, client and approved version: no jobs module here.
  const jobs = { jobsFor: async () => new Map([[JOB, { jobId: JOB, clientId: null, approvedVersionId: RUBRIC }]]) };
  assessment = createAssessment(
    workspaces,
    audit,
    jobs as unknown as Parameters<typeof createAssessment>[2],
    () => NOW,
  );
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    async (_ctx, _candidateId, jobId) => ({ jobId }),
    undefined,
    undefined,
    // Competency asks name the approved rubric's competencies (AIV-P1-455, AIV-P1-466).
    approvedRubric,
  );
  files = createFiles({ db: app, workspaces, audit, blobs, malwareScanning: false, now: () => NOW });
  uploads = createPortalUploads({ db: app, blobs, malwareScanning: false, now: () => NOW });
  portal = createEvidencePortal({
    db: app,
    readPerson: readPersonAsSystem,
    readJobTitle: async () => 'Senior AI Engineer',
    readCompetencies: async () => competencies,
    cleanPortalFile: (tx, workspaceId, requestId, fileId) =>
      uploads.isClean({ tx, workspaceId, userId: requestId }, fileId),
    takesAnswers: takesAnswersAsSystem,
    deletePortalFiles: (tx, workspaceId, requestId) => uploads.deleteUploads({ tx, workspaceId, userId: requestId }),
    audit,
    now: () => NOW,
  });
  const applications = {
    jobsForCandidate: async () => [JOB],
    candidatesForJob: async () => [],
    submittedToClient: async () => false,
  };
  const scheduler = { schedule: async () => '1', cancel: async () => undefined };
  handlers = [
    createRequestAnsweredHandler({ now: () => NOW, readPerson: readPersonAsSystem }) as Handler<unknown>,
    createLinkReadHandler({
      fetchPage: async (url) =>
        url === LINK
          ? { ok: true, html: `<article><p>${LINK_LINE}</p></article>` }
          : { ok: false, reason: 'refused_address' },
      now: () => NOW,
    }) as Handler<unknown>,
    ...createFileReadHandlers({
      personHeld: async () => false,
      documentIntelligence: { endpoint: DI, token: async () => 'synthetic-entra-token', wait: async () => undefined },
      ai: createAiClient({ provider: fakeProvider(), budget: createAiTokenBudget(app) }),
      readCleanFile: createCleanFileReader(blobs),
      fetchCleanFile: createStepsCleanFileReader(blobs),
      recordContact: createContactRecorder(),
      readPerson: readPersonAsSystem,
      namePerson: nameUnnamedPerson,
      audit,
      scheduler,
      now: () => NOW,
    }),
    ...createEvidenceMappingHandlers({
      jobOpen: async () => true,
      applicationOf: async () => null,
      ai: createAiClient({
        provider: fakeProvider({
          completion: cvAnswer,
          fixtures: [
            { when: EXPORT_LINE, completion: exportAnswer },
            { when: NOTE, completion: noteAnswer },
            { when: LINK_LINE, completion: alone(COST, LINK_LINE, 'submitted', 2) },
            { when: LUKAS_CV_LINE, completion: alone(COST, LUKAS_CV_LINE, 'claim', 3) },
            { when: LUKAS_DOC_LINE, completion: alone(COST, LUKAS_DOC_LINE, 'submitted', 2) },
            { when: LUKAS_REFERENCE, completion: alone(COST, LUKAS_REFERENCE, 'submitted', 2) },
            { when: OCR_LINE, completion: alone(ARABIC, OCR_LINE, 'submitted', 3) },
            // AIV-P1-468: a CV line that speaks to no competency, which the model links to nothing.
            { when: NOTHING_LINE, completion: JSON.stringify({ links: [], changes: [] }) },
            // AIV-P1-467: a CV line the model rates Strong; the guard stores it at Supporting, as a claim.
            { when: CAPPED_LINE, completion: cappedAnswer },
          ],
        }),
        budget: { spentToday: async () => ({ spent: 0, limit: 10_000_000 }), add: async () => {} },
        sleep: async () => {},
      }),
      approvedRubric,
      applications,
      readPerson: readPersonAsSystem,
      scheduler,
      now: () => NOW,
    }).filter((h) => h.event.type !== 'RubricApproved.v1'),
    ...createAssessmentHandlers({
      jobOpen: async () => true,
      audit,
      approvedRubric,
      evidenceForJob: readEvidenceForJobAsSystem,
      applications,
      // No model here: the first pass (AIV-P1-020) records no line, which these scenarios do not read.
      identifiersOf: async () => null,
      now: () => NOW,
    }).filter((h) => h.event.type === 'EvidenceMapped.v1'),
  ];
  consumer = createConsumer({ slots: limiter(3), db: app, queue: 'worker', handlers, now: () => NOW });
  const create = (name: string) =>
    workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX });
  w1 = (await create('Demo hiring team')).id;
  await seedJobRow(admin, w1, JOB);
  w2 = (await create('Gulf Talent Partners')).id;
  // Only once Testcontainers is up: msw patches Node's HTTP stack, which its Docker API calls go through.
  docintel.listen({ onUnhandledFrame: failUnmocked(DI) });
});

afterAll(async () => {
  docintel.close();
  await app?.$client.end();
  await relayDb?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Portal submissions become evidence (AIV-P1-042)', () => {
  let sara: string;
  let requestId: string;
  let token: string;
  let fileId: string;

  beforeAll(async () => {
    sara = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Sara Al Qahtani',
        identifiers: [{ type: 'email', value: 'sara.al.qahtani@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(sara)));
    // Her CV claims mapped and assessed once, before she answers: the snapshot the new one is compared with.
    await pump();
    ({ requestId, token } = await sent(sara));
    fileId = await upload(token);
  });

  it('Scenario: A submitted dashboard export, and Cannot share becomes an interview probe: answered → sources → mapped → new snapshot', async () => {
    const before = await results(sara);
    expect(before.length).toBeGreaterThan(0);
    expect(
      await portal.saveAnswers(
        token,
        [
          { competencyId: COST, link: null, fileId, interview: false },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('sent');
    // Nothing is on My desk until what she sent has been read.
    const handled = await pump();
    expect([...handled]).toEqual(
      expect.arrayContaining([
        'EvidenceRequestAnswered.v1',
        'DocumentReadRequested.v1',
        'EvidenceRecorded.v1',
        'EvidenceMappingRequested.v1',
        'EvidenceMapped.v1',
      ]),
    );

    // One portal_submission source, read as Candidate-submitted: recorded, never "verified".
    const [source] = await portalSources(sara);
    expect(source?.kind).toBe('portal_submission');
    const items = await rows<{ provenance: string; mapping_id: string | null }>(
      w1,
      sql`select provenance, mapping_id from evidence.item where source_id = ${source?.id ?? ''}`,
    );
    expect(items.filter((i) => i.mapping_id === null).map((i) => i.provenance)).toEqual(['submitted']);
    expect(items.some((i) => i.provenance === 'corroborated')).toBe(false);

    // Mapped only to "Cost and reliability", the competency its ask named; the model's LLM link was dropped.
    const mapped = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, sara, JOB));
    const fromExport = mapped.filter((i) => i.sourceId === source?.id);
    expect(fromExport.flatMap((i) => i.competencies.map((c) => c.competencyId))).toEqual([COST]);

    // "I cannot share this": her Arabic claim is "To check in interview" at Claim only.
    // SAFETY: mutation check: removed the `awaitDefence(...)` call from mapEvidence -> this test failed (still 'claim')
    const arabic = mapped.filter((i) => i.competencies.some((c) => c.competencyId === ARABIC));
    expect(arabic.map((i) => [i.provenance, i.strength])).toEqual([['awaiting-defence', 'claim']]);

    // Re-assessed: a new snapshot, the Arabic backed level still 0, and nothing backed outside what she was asked.
    // Two runs: the interview choice is mapped at once, the export once it is read.
    const after = await results(sara);
    expect(after.length).toBeGreaterThan(before.length);
    const latest = after.at(-1);
    const arabicResult = latest?.competencies.find((c) => c.competencyId === ARABIC);
    expect(arabicResult?.proven.level).toBe(0);
    expect(arabicResult?.claimedLevel).toBe(3);
    // Her backed score can rise only by what the export backs: every competency but Cost and reliability is as it was.
    const earlier = before.at(-1);
    for (const c of latest?.competencies ?? [])
      if (c.competencyId !== COST)
        expect(c.proven.level, c.competencyId).toBe(
          earlier?.competencies.find((e) => e.competencyId === c.competencyId)?.proven.level,
        );
    expect(latest?.backed_score).toBeGreaterThanOrEqual(earlier?.backed_score ?? 0);
  });

  it('Scenario: The recruiter is told: once processing finishes, the request is on her desk list, with no file refused', async () => {
    const answered = await as(w1, (ctx) => evidence.listAnsweredRequests(ctx));
    expect(answered.map((a) => [a.requestId, a.candidateId, a.jobId])).toEqual([[requestId, sara, JOB]]);
    expect(await as(w1, (ctx) => files.refusedUploadCounts(ctx, [requestId]))).toEqual(new Map());
    // Another workspace sees nothing of it.
    expect(await as(w2, (ctx) => evidence.listAnsweredRequests(ctx))).toEqual([]);
  });

  // SAFETY: mutation check: dropped ENABLE ROW LEVEL SECURITY and the tenant policy from migration 0041 -> this test failed
  it('the new table holds its rows behind row-level security: another workspace reads none with no workspace filter', async () => {
    expect((await count(w1))[0]?.n).toBe(1);
    expect((await count(w2))[0]?.n).toBe(0);
  });

  it('a second delivery of the answer does nothing more', async () => {
    const [envelope] = await admin.execute<{ id: string; type: string; payload: unknown }>(
      sql`select id, type, payload from evidence.outbox where type = 'EvidenceRequestAnswered.v1' limit 1`,
    );
    await rows(w1, sql`delete from evidence.inbox where consumer = 'evidence.request.answered'`);
    await withWorkspace(app, w1, (tx) =>
      handleIn(
        createRequestAnsweredHandler({ now: () => NOW, readPerson: readPersonAsSystem }),
        tx,
        envelope?.payload as { requestId: string; candidateId: string; jobId: string },
        { workspaceId: w1 } as Envelope,
      ),
    );
    expect(await portalSources(sara)).toHaveLength(1);
  });

  it('Scenario: Deletion on request: the files and their evidence are deleted, she is re-assessed without them, and the audit log has no contents', async () => {
    const [source] = await portalSources(sara);
    const before = await results(sara);
    const blobPath = (
      await rows<{ blob_path: string }>(w1, sql`select blob_path from files.file where id = ${fileId}`)
    )[0]?.blob_path;
    expect(blobPath && stored.has(blobPath)).toBe(true);
    // Vectors of her items, and one of someone else's (AIV-P1-405).
    const vector = sql`array_fill(0, array[3072])::halfvec`;
    await rows(
      w1,
      sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset, end_offset, text_hash, embedding, created_at)
        select gen_random_uuid(), workspace_id, 'evidence', id, 0, 0, 10, 'h', ${vector}, now() from evidence.item where source_id = ${source?.id ?? ''}`,
    );
    await rows(
      w1,
      sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset, end_offset, text_hash, embedding, created_at)
        values (gen_random_uuid(), ${w1}, 'evidence', gen_random_uuid(), 0, 0, 10, 'h', ${vector}, now())`,
    );
    const chunkCount = async () =>
      Number((await rows<{ n: number }>(w1, sql`select count(*)::int as n from search.chunk`))[0]?.n);
    const seeded = await chunkCount();
    expect(seeded).toBeGreaterThan(1);

    // AIV-P1-405 scenario 3: a failed vector delete rolls everything back. The delete of search.chunk raises once, inside
    // removeOwnersInTx; her items, files and chunks all stay, and the call fails (the page then says "We could not delete
    // this yet"). Blobs go in deletePortalFiles, after the vector delete and before commit, so none was touched here; a
    // failure after that step would leave records whose blob is gone, as blob deletion is not transactional.
    const kept = async () =>
      (
        await rows<{ n: number }>(
          w1,
          sql`select (select count(*) from evidence.item where source_id = ${source?.id ?? ''})
            + (select count(*) from files.file where id = ${fileId}) as n`,
        )
      )[0]?.n;
    const keptBefore = await kept();
    await admin.execute(sql`create function search.refuse_delete() returns trigger language plpgsql as $$
      begin raise exception 'vector store unavailable'; end $$`);
    await admin.execute(
      sql`create trigger refuse_delete before delete on search.chunk for each row execute function search.refuse_delete()`,
    );
    try {
      // SAFETY: mutation check: removeOwnersInTx call dropped from deleteSources -> this assertion failed (the deletion went through)
      await expect(portal.deleteSubmission(token)).rejects.toThrow();
    } finally {
      await admin.execute(sql`drop trigger refuse_delete on search.chunk`);
      await admin.execute(sql`drop function search.refuse_delete()`);
    }
    expect(await kept()).toBe(keptBefore);
    expect(await chunkCount()).toBe(seeded);
    expect(blobPath && stored.has(blobPath)).toBe(true);

    // The page for her link offers the deletion; then she asks for it.
    expect((await portal.openPortal(token))?.answered).toBe(true);
    expect(await portal.deleteSubmission(token)).toBe('deleted');

    expect(await portalSources(sara)).toEqual([]);
    const left = await rows<{ n: number }>(
      w1,
      sql`select (select count(*) from evidence.item where source_id = ${source?.id ?? ''})
        + (select count(*) from evidence.document_read where source_id = ${source?.id ?? ''})
        + (select count(*) from evidence.request_answer where request_id = ${requestId})
        + (select count(*) from files.file where id = ${fileId}) as n`,
    );
    expect(Number(left[0]?.n)).toBe(0);
    expect(blobPath && stored.has(blobPath)).toBe(false);
    // SAFETY: mutation check: removeOwnersInTx call removed from deleteSources -> this assertion failed (her chunks stayed)
    expect(await chunkCount()).toBe(1);
    // The page now says it was deleted.
    expect((await portal.openPortal(token))?.answers).toEqual([]);

    const [entry] = await admin.execute<{ actor_type: string; actor_id: string; after: unknown; note: string | null }>(
      sql`select actor_type, actor_id, after, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note from audit.entry where action = 'evidence_request.submission_deleted'`,
    );
    expect(entry).toMatchObject({
      actor_type: 'candidate',
      actor_id: sara,
      after: { sources: 1, files: 1, answers: 2, otherRequestLines: 0 },
    });
    expect(JSON.stringify(entry)).not.toMatch(/0\.042|dashboard|cost-dashboard|Gulf/i);

    // Re-assessed without them: a new snapshot citing nothing of the submission.
    await pump();
    expect((await results(sara)).length).toBe(before.length + 1);
    const evidenceNow = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, sara, JOB));
    expect(evidenceNow.some((i) => i.sourceId === source?.id)).toBe(false);
    // With her answers gone, so is the interview choice: the Arabic claim is a claim again.
    expect(
      evidenceNow.filter((i) => i.competencies.some((c) => c.competencyId === ARABIC)).map((i) => i.provenance),
    ).toEqual(['claim']);
    // Gone from My desk: nothing she sent is left to look at.
    expect(await as(w1, (ctx) => evidence.listAnsweredRequests(ctx))).toEqual([]);
    // Asked again: nothing is left, so nothing changes and nothing more is audited.
    expect(await portal.deleteSubmission(token)).toBe('deleted');
    const audits = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from audit.entry where action = 'evidence_request.submission_deleted'`,
    );
    expect(audits[0]?.n).toBe(1);
  });

  it("a person's close neither drops what was sent nor ends the candidate's right to delete it", async () => {
    const daniel = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Daniel Novak',
        identifiers: [{ type: 'email', value: 'daniel.novak@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const request = await sent(daniel);
    const file = await upload(request.token);
    expect(
      await portal.saveAnswers(
        request.token,
        [
          { competencyId: COST, link: null, fileId: file, interview: false },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('sent');
    // Closed before the worker ran: the answers are still turned into evidence.
    await as(w1, (ctx) => evidence.closeRequest(ctx, request.requestId));
    await pump();
    expect(await portalSources(daniel)).toHaveLength(1);
    // And the link still offers, and makes, the deletion.
    expect((await portal.openPortal(request.token))?.answered).toBe(true);
    expect(await portal.deleteSubmission(request.token)).toBe('deleted');
    expect(await portalSources(daniel)).toEqual([]);
  });

  // SAFETY: mutation check: `when === 'answered'` gate in portal scoped() made to run work for any live request -> this test failed (a waiting link deleted)
  it('a link not yet answered, or another workspace’s, deletes nothing', async () => {
    const youssef = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Youssef Aziz',
        identifiers: [{ type: 'email', value: 'youssef.aziz@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const waiting = await sent(youssef);
    expect(await portal.deleteSubmission(waiting.token)).toBeNull();
    expect(await portal.deleteSubmission('A'.repeat(43))).toBeNull();
  });

  it('Scenario: Infected upload: it is never taken as an answer, and the recruiter is told how many files the scan refused', async () => {
    const huda = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Huda Al Mansoori',
        identifiers: [{ type: 'email', value: 'huda.al.mansoori@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const request = await sent(huda);
    const data = Buffer.from('%PDF-1.7 synthetic');
    const infected = await portal.withToken(request.token, async ({ tx, workspaceId, request: r }) => {
      const ticket = await uploads.requestUpload(
        { tx, workspaceId, userId: r.id },
        { fileName: 'notes.pdf', contentType: PDF, size: data.length },
        10,
      );
      return ticket.fileId;
    });
    const infectedId = infected?.value ?? '';
    // Defender's verdict, as the files module settles it.
    await rows(w1, sql`update files.file set status = 'infected' where id = ${infectedId}`);
    expect(
      await portal.saveAnswers(
        request.token,
        [
          { competencyId: COST, link: null, fileId: infectedId, interview: false },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('invalid');
    expect(
      await portal.saveAnswers(
        request.token,
        [
          { competencyId: COST, link: 'https://work.credalent.example/huda/cost', fileId: null, interview: false },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('sent');
    await pump();
    const sources = await rows<{ blob_file_id: string | null }>(
      w1,
      sql`select blob_file_id from evidence.source where candidate_id = ${huda} and kind = 'portal_submission'`,
    );
    expect(sources.map((s) => s.blob_file_id)).toEqual([null]);
    expect(await as(w1, (ctx) => files.refusedUploadCounts(ctx, [request.requestId]))).toEqual(
      new Map([[request.requestId, 1]]),
    );
  });
});

describe('Feature: A re-assess with no new evidence gives the same scores and the same rank (AIV-P1-260)', () => {
  // SAFETY: mutation check: stored a new run when the digest matched the newest run's -> this test failed (8 results)
  it('Scenario: Eight re-assesses through the assessment worker store no new result and audit no score change', async () => {
    const kristine = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Kristine Dela Cruz',
        identifiers: [{ type: 'email', value: 'kristine.dela.cruz@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const [first] = await results(kristine);
    expect(first?.backed_score).toBe(0);
    const scoreChanges = () =>
      rows(w1, sql`select id from audit.entry where action = 'score.changed' and subject_id = ${kristine}`);
    expect(await scoreChanges()).toHaveLength(1);
    for (let run = 2; run <= 8; run++) {
      await as(w1, (ctx) => evidence.reassess(ctx, kristine, JOB));
      await pump();
    }
    // The same score, from the same items: one stored result and one score-change entry, its first.
    expect(await results(kristine)).toEqual([first]);
    expect(await scoreChanges()).toHaveLength(1);
    // Each re-assess is audited, with the recruiter as actor, its time and the reason.
    const retried = await rows<{ actor_id: string; reason: string }>(
      w1,
      sql`select actor_id, after->>'reason' as reason from audit.entry
        where action = 'evidence.retried' and subject_id = ${kristine}`,
    );
    expect(retried).toEqual(Array.from({ length: 7 }, () => ({ actor_id: ALEX, reason: 're-assess' })));
  });
});

// Lukas's answer, read again by AIV-P1-276's scenarios below.
let lukasAnswer: { candidateId: string; fileId: string } | undefined;

describe('Feature: Answering an evidence request never makes a candidate look worse (AIV-P1-275)', () => {
  // SAFETY: mutation check: let an open contradiction with an answer to a request withhold both items (dropped the
  // `withSubmission` condition in shownAs) -> this test failed (the CV claim left "up to")
  // SAFETY: mutation check: settled the disputed answer like any withheld link (dropped the `disputed` branch in
  // mapEvidence) -> this test failed (the answer was "Independently corroborated" by the reference call and counted)
  // SAFETY: mutation check: dropped `!c.withSubmission` in shownAs (corroboration.ts) -> this test failed (Cost's
  // claimed level fell to the reference's 2; capped at the need, so neither the range nor the rank moves)
  it('Scenario: A submission that disagrees with the CV is shown as a contradiction to check, and keeps the range', async () => {
    const withLukasEvidence = async (displayName: string, email: string) => {
      const personId = await as(w1, async (ctx) => {
        const created = await candidates.findOrCreatePerson(ctx, {
          displayName,
          identifiers: [{ type: 'email', value: email }],
          synthetic: true,
        });
        await evidence.recordEvidence(ctx, {
          ...claims(created.personId),
          items: [LUKAS_CV_LINE, ARABIC_CLAIM].map((excerpt) => ({
            excerpt,
            excerptSpan: null,
            provenance: 'claim' as const,
            strength: 'supporting' as const,
            limit: 'A claim until a document or a second source supports it.',
          })),
        });
        return created.personId;
      });
      await pump();
      // The manager's reference call, recorded before any answer: an independent source on the same competency, mapped
      // on its own (the CV is reused, AIV-P1-260).
      await as(w1, (ctx) =>
        evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind: 'reference_call',
            label: 'Reference call',
            capturedAt: NOW,
            checkedAt: NOW,
            checkMethod: 'Reference call (manager)',
            url: null,
            blobFileId: null,
          },
          items: [
            {
              excerpt: LUKAS_REFERENCE,
              excerptSpan: null,
              provenance: 'submitted',
              strength: 'supporting',
              limit: 'Historical notes.',
            },
          ],
          synthetic: true,
        }),
      );
      await pump();
      return personId;
    };
    const lukas = await withLukasEvidence('Lukas Schmidt', 'lukas.schmidt@example.com');
    // A later candidate with the same evidence ranks directly below him (same band and first assessment under the fixed
    // clock; his later id sorts after), so a lower rank for Lukas after his answer would show.
    const imran = await withLukasEvidence('Imran Qureshi', 'imran.qureshi@example.com');
    const before = (await results(lukas)).at(-1);
    const rankBefore = await rankOf(lukas);
    expect(await rankOf(imran)).toBe((rankBefore ?? 0) + 1);
    expect(before?.backed_score).toBe(0);
    const cvItem = (before?.competencies.find((c) => c.competencyId === COST)?.claimItemIds ?? [])[0];
    expect(cvItem).toBeDefined();

    const request = await sent(lukas);
    const file = await upload(request.token);
    lukasAnswer = { candidateId: lukas, fileId: file };
    docLine = LUKAS_DOC_LINE;
    try {
      expect(
        await portal.saveAnswers(
          request.token,
          [
            { competencyId: COST, link: null, fileId: file, interview: false },
            // "I cannot share this" for Arabic.
            { competencyId: ARABIC, link: null, fileId: null, interview: true },
          ],
          true,
        ),
      ).toBe('sent');
      await pump();
    } finally {
      docLine = EXPORT_LINE;
    }

    // The two lines disagree on the team's size: an open contradiction, recorded.
    const compared = await rows<{ outcome: string; resolved_at: Date | null }>(
      w1,
      sql`select outcome, resolved_at from evidence.comparison where candidate_id = ${lukas}
        and mapping_id = (select id from evidence.mapping where candidate_id = ${lukas} order by created_at desc, id desc limit 1)`,
    );
    expect(compared).toEqual([{ outcome: 'contradiction', resolved_at: null }]);

    // No other candidate was re-assessed in between, so his rank is not lower than before.
    expect(await rankOf(lukas)).toBeLessThanOrEqual(rankBefore ?? 0);
    // His backed score is 0 or more, his range is the same or wider, and the CV line is still cited as a claim.
    const after = (await results(lukas)).at(-1);
    expect(after?.backed_score).toBeGreaterThanOrEqual(before?.backed_score ?? 0);
    expect(after?.upper_bound).toBeGreaterThanOrEqual(before?.upper_bound ?? 0);
    const cost = after?.competencies.find((c) => c.competencyId === COST);
    expect(cost?.claimedLevel).toBeGreaterThanOrEqual(3);
    // "I cannot share this" changed nothing on Arabic: the same claimed level, still 0 backed.
    const arabic = (r: typeof after) => r?.competencies.find((c) => c.competencyId === ARABIC);
    expect(arabic(after)?.claimedLevel).toBe(arabic(before)?.claimedLevel);

    // Both sides are cited, each a claim that counts zero, and each reads "Contradiction: check".
    const listed = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, lukas, JOB));
    // The answer is a claim that counts zero while the contradiction is open: the reference call does not corroborate
    // it, so nothing on the competency is backed (AGENTS.md 1.6).
    expect(cost?.proven.level).toBe(0);
    expect(listed.some((i) => i.source.kind === 'reference_call' && i.competencies.length > 0)).toBe(true);
    const cited = listed.filter((i) => cost?.claimItemIds.includes(i.id) && i.source.kind !== 'reference_call');
    expect(cited.map((i) => [i.excerpt, i.provenance, i.openContradiction]).toSorted()).toEqual(
      [
        // The citation contract cites the sentence without its full stop.
        [LUKAS_CV_LINE.slice(0, -1), 'claim', true],
        [LUKAS_DOC_LINE.slice(0, -1), 'claim', true],
      ].toSorted(),
    );
    expect(cited.find((i) => LUKAS_DOC_LINE.startsWith(i.excerpt))?.source.kind).toBe('portal_submission');
    // No score change lowered his range, and none came from the contradiction alone.
    const changes = await rows<{ upper: number; cause: string | null }>(
      w1,
      sql`select (after->>'upperBound')::int as upper, after->>'cause' as cause from audit.entry
        where action = 'score.changed' and subject_id = ${lukas} order by seq`,
    );
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.map((c) => c.upper)).toEqual(changes.map((c) => c.upper).toSorted((a, b) => a - b));
    expect(changes.some((c) => c.cause === 'contradiction')).toBe(false);
  });

  it('Scenario: "I cannot share this" changes no score', async () => {
    const daniel = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Daniel Novak',
        identifiers: [{ type: 'email', value: 'daniel.novak@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const [before] = (await results(daniel)).slice(-1);
    const rankBefore = await rankOf(daniel);
    expect(rankBefore).toBeDefined();
    const request = await sent(daniel);
    expect(
      await portal.saveAnswers(
        request.token,
        // Every ask must be answered; he can share none of it.
        [COST, ARABIC].map((competencyId) => ({ competencyId, link: null, fileId: null, interview: true })),
        true,
      ),
    ).toBe('sent');
    // It was mapped and re-assessed: his claims now wait for the interview.
    expect([...(await pump())]).toEqual(expect.arrayContaining(['EvidenceMapped.v1']));
    const waiting = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, daniel, JOB));
    const linked = waiting.filter((i) => i.competencies.length > 0);
    expect(linked.length).toBeGreaterThan(0);
    expect(linked.every((i) => i.provenance === 'awaiting-defence')).toBe(true);
    const [after] = (await results(daniel)).slice(-1);
    expect(after?.backed_score).toBe(before?.backed_score);
    expect(after?.upper_bound).toBe(before?.upper_bound);
    expect(await rankOf(daniel)).toBe(rankBefore);
    expect(after?.competencies.map((c) => [c.competencyId, c.proven.level, c.claimedLevel])).toEqual(
      before?.competencies.map((c) => [c.competencyId, c.proven.level, c.claimedLevel]),
    );
    // AIV-P1-783 "A declined item is remembered": both are marked on his profile.
    const declined = await as(w1, (ctx) => evidence.listDeclined(ctx, daniel, JOB));
    expect(declined.toSorted()).toEqual([COST, ARABIC].toSorted());
  });
});

describe('Scenario: The upload page note (AIV-P1-286)', () => {
  // SAFETY: mutation check: wrote the note's item as provenance 'submitted', strength 'medium' in ingestAnswered -> this
  // test failed (the item was not a claim)
  it('Maria writes a note for Cost and reliability and sends: it is stored as her answer, labelled a claim, and counts zero', async () => {
    const maria = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Maria Santos',
        identifiers: [{ type: 'email', value: 'maria.santos@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(maria)));
    await pump();
    const before = (await results(maria)).at(-1);
    const request = await sent(maria);
    // Trimmed on the way in; a note alone answers the item.
    expect(
      await portal.saveAnswers(
        request.token,
        [
          { competencyId: COST, link: null, fileId: null, interview: false, note: NOTE },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('sent');
    await pump();
    const savedNotes = await rows<{ note: string | null }>(
      w1,
      sql`select note from evidence.request_answer where request_id = ${request.requestId} and competency_id = ${COST}`,
    );
    expect(savedNotes.map((a) => a.note)).toEqual([NOTE]);
    // AIV-P1-276: the profile's "Answers to your request" lists it as a note, with the source made from it.
    const read = await answers(ALEX, w1, maria);
    expect(read?.rows.find((r) => r.competencyId === COST)).toMatchObject({ answer: 'note', fileId: null, link: null });
    expect(read?.rows.find((r) => r.competencyId === COST)?.sourceIds).toHaveLength(1);
    const [source] = await portalSources(maria);
    const items = await rows<{ excerpt: string; provenance: string; strength: string; mapping_id: string | null }>(
      w1,
      sql`select excerpt, provenance, strength, mapping_id from evidence.item where source_id = ${source?.id ?? ''}`,
    );
    expect(items.filter((i) => i.mapping_id === null).map((i) => [i.excerpt, i.provenance, i.strength])).toEqual([
      [NOTE, 'claim', 'claim'],
    ]);
    // Mapped as a claim, never backed: the model's "submitted, Medium" is settled to a claim.
    const mapped = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, maria, JOB));
    const fromNote = mapped.filter((i) => i.sourceId === source?.id);
    expect(fromNote.flatMap((i) => i.competencies.map((c) => c.competencyId))).toContain(COST);
    expect(fromNote.every((i) => i.provenance === 'claim')).toBe(true);
    const latest = (await results(maria)).at(-1);
    expect(latest?.backed_score).toBe(before?.backed_score);
    expect(latest?.competencies.find((c) => c.competencyId === COST)?.proven.level).toBe(
      before?.competencies.find((c) => c.competencyId === COST)?.proven.level,
    );
  });

  it('a note over 2,000 characters is refused and nothing is saved', async () => {
    const priya = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Priya Nair',
        identifiers: [{ type: 'email', value: 'priya.nair@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(priya)));
    await pump();
    const request = await sent(priya);
    expect(
      await portal.saveAnswers(
        request.token,
        [{ competencyId: COST, link: null, fileId: null, interview: false, note: 'x'.repeat(2001) }],
        false,
      ),
    ).toBe('invalid');
    expect(await rows(w1, sql`select 1 from evidence.request_answer where request_id = ${request.requestId}`)).toEqual(
      [],
    );
  });
});

/** "Answers to your request" as the member reads them (AIV-P1-276). */
const answers = (userId: string, workspaceId: string, candidateId: string) =>
  workspaces.withWorkspace({ userId }, workspaceId, (ctx) => evidence.getRequestAnswers(ctx, candidateId, JOB));

describe('Feature: See what a candidate sent in answer to my evidence request (AIV-P1-276)', () => {
  const HUDA = '0190d4a2-0000-7000-8000-0000000048d1';

  it("reads Lukas Schmidt's answer, sent in the AIV-P1-275 scenario above", () => {
    expect(lukasAnswer).toBeDefined();
  });

  it('Scenario: The answers block lists every answer, with the file for a recruiter', async () => {
    const { candidateId, fileId } = lukasAnswer ?? { candidateId: '', fileId: '' };
    const read = await answers(ALEX, w1, candidateId);
    const byCompetency = new Map(read?.rows.map((r) => [r.competencyId, r]));
    expect(byCompetency.get(COST)).toMatchObject({ answer: 'file', fileId, link: null, answeredAt: NOW });
    expect(byCompetency.get(COST)?.sourceIds).toHaveLength(1);
    expect(byCompetency.get(ARABIC)).toMatchObject({ answer: 'cannot_share', fileId: null, sourceIds: [] });
    expect(read?.sentAt).toEqual(NOW);
  });

  // AIV-P1-783 "A declined item is remembered": what he sent for the other one is not a refusal.
  it('names only what he said he cannot share, for the job’s own workspace', async () => {
    const { candidateId } = lukasAnswer ?? { candidateId: '' };
    expect(await as(w1, (ctx) => evidence.listDeclined(ctx, candidateId, JOB))).toEqual([ARABIC]);
    expect(await as(w2, (ctx) => evidence.listDeclined(ctx, candidateId, JOB))).toEqual([]);
  });

  // SAFETY: mutation check: returned the file id and link to every role (`opens` always true in getRequestAnswers) ->
  // this test failed
  it('Scenario: A hiring owner sees the status, not the file', async () => {
    const { candidateId, fileId } = lukasAnswer ?? { candidateId: '', fileId: '' };
    await withWorkspace(app, w1, async (tx) => {
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w1}, ${HUDA}, 'hiring_owner', 'active')`);
      await tx.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
        values (gen_random_uuid(), ${w1}, ${HUDA}, ${JOB}, ${ALEX})`);
    });
    const read = await answers(HUDA, w1, candidateId);
    expect(read?.rows.map((r) => [r.competencyId, r.answer, r.fileId, r.link]).toSorted()).toEqual(
      [
        [COST, 'file', null, null],
        [ARABIC, 'cannot_share', null, null],
      ].toSorted(),
    );
    // The file route's read refuses her too (`file.download` is for admins and recruiters, files.test.ts).
    await expect(
      workspaces.withWorkspace({ userId: HUDA }, w1, (ctx) => files.issueReadLink(ctx, fileId)),
    ).rejects.toThrow(ForbiddenError);
  });

  it('Scenario: Never sent: there is nothing to show', async () => {
    const sara = await as(
      w1,
      async (ctx) =>
        (
          await candidates.findOrCreatePerson(ctx, {
            displayName: 'Sara Al Qahtani',
            identifiers: [{ type: 'email', value: 'sara.al.qahtani.never-asked@example.com' }],
            synthetic: true,
          })
        ).personId,
    );
    expect(await answers(ALEX, w1, sara)).toBeNull();
  });

  // SAFETY: mutation check: set the request, request_item and request_answer tenant policies to USING (true) -> this test
  // failed (w2 read w1's answers)
  it("Scenario: Another workspace's request is never readable, under row-level security alone", async () => {
    const { candidateId } = lukasAnswer ?? { candidateId: '' };
    // The read's own join, with no workspace filter: row-level security is the only layer left.
    const query = sql`select a.competency_id from evidence.request r
      join evidence.request_item i on i.request_id = r.id
      left join evidence.request_answer a on a.request_id = i.request_id and a.competency_id = i.competency_id
      where r.candidate_id = ${candidateId}`;
    expect(await rows(w1, query)).not.toEqual([]);
    expect(await rows(w2, query)).toEqual([]);
    expect(await answers(ALEX, w2, candidateId)).toBeNull();
  });

  it('the first pass follows the re-map: it is made on the result that cites his answer', async () => {
    const { candidateId } = lukasAnswer ?? { candidateId: '' };
    const theirs = await rows<{ id: string; first: string | null; competencies: { claimItemIds: string[] }[] }>(
      w1,
      sql`select r.id, r.competencies,
          (select f.result_id from assessment.first_pass f where f.result_id = r.id) as first
        from assessment.result r where r.candidate_id = ${candidateId} order by r.assessed_at desc, r.id desc`,
    );
    expect(theirs.length).toBeGreaterThan(1);
    const [latest] = theirs;
    expect(latest?.first).toBe(latest?.id);
    // That result cites what he sent.
    const answered = await rows<{ id: string }>(
      w1,
      sql`select i.id from evidence.item i join evidence.source s on s.workspace_id = i.workspace_id and s.id = i.source_id
        where i.candidate_id = ${candidateId} and s.kind = 'portal_submission'`,
    );
    const cited = new Set(latest?.competencies.flatMap((c) => c.claimItemIds));
    expect(answered.some((i) => cited.has(i.id))).toBe(true);
  });

  // SAFETY: mutation check: removed the `answered` gate in answersOf (answers shown whatever the request's status) ->
  // this test failed (the saved file was listed, with its id)
  it('Scenario: Answers she saved but has not sent are never shown or opened', async () => {
    const paolo = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Paolo Garcia',
        identifiers: [{ type: 'email', value: 'paolo.garcia.saved@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const request = await sent(paolo);
    const file = await upload(request.token);
    expect(
      await portal.saveAnswers(
        request.token,
        [
          { competencyId: COST, link: null, fileId: file, interview: false },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        false,
      ),
    ).toBe('saved');
    const read = await answers(ALEX, w1, paolo);
    expect(read?.answered).toBe(false);
    // SAFETY: mutation check: dropped the status condition from requestStore.declined -> this assertion failed (Arabic)
    expect(await as(w1, (ctx) => evidence.listDeclined(ctx, paolo, JOB))).toEqual([]);
    expect(read?.rows.map((r) => [r.answer, r.fileId, r.link])).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
  });

  // SAFETY: mutation check: removed the `authorize(ctx, 'candidate.view', job)` call from getRequestAnswers -> this test
  // failed (the ungranted hiring owner read the answers)
  it('Scenario: A hiring owner not granted the job is refused', async () => {
    const { candidateId } = lukasAnswer ?? { candidateId: '' };
    const FAISAL = '0190d4a2-0000-7000-8000-0000000048d2';
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w1}, ${FAISAL}, 'hiring_owner', 'active')`),
    );
    await expect(answers(FAISAL, w1, candidateId)).rejects.toThrow(ForbiddenError);
  });
});

/** A CV recorded as a parse records it: one unlinked claim per line, mapped and assessed by `pump`. */
const cvOf = (candidateId: string, lines: string[]): RecordEvidenceInput => ({
  ...claims(candidateId),
  items: lines.map((excerpt) => ({
    excerpt,
    excerptSpan: null,
    provenance: 'claim' as const,
    strength: 'supporting' as const,
    limit: 'A claim until a document or a second source supports it.',
  })),
});
const applicant = (displayName: string, lines: string[]) =>
  as(w1, async (ctx) => {
    const { personId } = await candidates.findOrCreatePerson(ctx, {
      displayName,
      // Unique per call: a shared email would merge this applicant into an earlier one (AIV-P1-018).
      identifiers: [
        {
          type: 'email',
          value: `${displayName.toLowerCase().replaceAll(' ', '.')}.${crypto.randomUUID().slice(0, 8)}@example.com`,
        },
      ],
      synthetic: true,
    });
    await evidence.recordEvidence(ctx, cvOf(personId, lines));
    return personId;
  });
const lastAudit = async (subjectId: string) =>
  (
    await rows<{ action: string; after: Record<string, unknown> }>(
      w1,
      sql`select action, after from audit.entry where subject_id = ${subjectId} order by occurred_at desc, seq desc limit 1`,
    )
  )[0];
const requestItems = (requestId: string) =>
  rows<{ competency_id: string; kind: string; item_id: string | null; claim: string }>(
    w1,
    sql`select competency_id, kind, item_id, claim from evidence.request_item where request_id = ${requestId}
      order by competency_id`,
  );

// AIV-P1-468: what the CV mapping stored reaches the ranking and the job's evidence, and a CV that gave nothing says so.
describe('Feature: Stored CV claims reach the page, and an unread CV says so (AIV-P1-468)', () => {
  it('Scenario: Links stored by the mapping appear as claims: 0 backed, up to N, and the CV covers above 0%', async () => {
    const kristine = await applicant('Kristine Dela Cruz', [COST_CLAIM, ARABIC_CLAIM]);
    await pump();
    const ranking = await as(w1, (ctx) => assessment.listRanking(ctx, JOB));
    const row = ranking.status === 'ranked' ? ranking.rows.find((r) => r.candidateId === kristine) : undefined;
    expect(row).toMatchObject({ notYetScored: false, backedScore: 0 });
    expect(row?.upperBound).toBeGreaterThan(0);
    // What the matrix and "CV covers" read: the claims on her latest result (assessment's cellStrength).
    const latest = (await results(kristine)).at(-1);
    expect(
      latest?.competencies
        .filter((c) => c.claimedLevel > 0)
        .map((c) => c.competencyId)
        .toSorted(),
    ).toEqual([COST, ARABIC].toSorted());
    const [status] = await as(w1, (ctx) => evidence.listCvStatuses(ctx, JOB, [kristine]));
    expect(status?.nothingFound).toBe(false);
  });

  // SAFETY: mutation check: `withoutLinks` returned [] -> this test failed (nothingFound stayed false)
  it('Scenario: A CV that was read but gave nothing says so: its newest mapping linked nothing', async () => {
    const daniel = await applicant('Daniel Novak', [NOTHING_LINE]);
    await pump();
    const ranking = await as(w1, (ctx) => assessment.listRanking(ctx, JOB));
    const row = ranking.status === 'ranked' ? ranking.rows.find((r) => r.candidateId === daniel) : undefined;
    expect(row?.notYetScored).toBe(true);
    const [status] = await as(w1, (ctx) => evidence.listCvStatuses(ctx, JOB, [daniel]));
    expect(status?.nothingFound).toBe(true);
    expect(status).not.toHaveProperty('uncited');
    // AIV-P1-782: a line of it that was read and could not be used is counted, so nothing says "found nothing".
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.mapping set uncited_link_count = 2 where candidate_id = ${daniel}`),
    );
    const [withLines] = await as(w1, (ctx) => evidence.listCvStatuses(ctx, JOB, [daniel]));
    expect(withLines).toMatchObject({ nothingFound: true, uncited: 2 });
    // A new CV asked to be read after that run: its empty run says nothing of the new CV until it is mapped.
    // SAFETY: mutation check: dropped the `emptyAt >= parsedAsked` comparison -> this assertion failed
    await withWorkspace(app, w1, async (tx) => {
      const [cv] = await tx.execute<{
        id: string;
      }>(sql`insert into evidence.source (id, workspace_id, candidate_id, kind,
        label, captured_at, synthetic, created_at) values (gen_random_uuid(), ${w1}, ${daniel}, 'cv', 'CV', now(), true,
        now()) returning id`);
      await tx.execute(sql`insert into evidence.cv_parse (workspace_id, source_id, candidate_id, status, requested_at)
        values (${w1}, ${cv?.id}, ${daniel}, 'pending', now() + interval '1 hour')`);
    });
    const [later] = await as(w1, (ctx) => evidence.listCvStatuses(ctx, JOB, [daniel]));
    expect(later?.nothingFound).toBe(false);
  });

  // AIV-P1-467: a CV link the model rates above Supporting is stored, capped at Supporting, as a claim.
  // SAFETY: mutation check: restored the `claim_above_supporting` discard in guardLinks -> this test failed (no link)
  it('Scenario: A CV link the model rates above Supporting is capped, not dropped', async () => {
    const hessa = await applicant('Hessa Al Mazrouei', [CAPPED_LINE]);
    await pump();
    const mapped = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, hessa, JOB));
    const linked = mapped.filter((i) => i.competencies.some((c) => c.competencyId === LLM));
    expect(linked.map((i) => [i.strength, i.provenance])).toEqual([['supporting', 'claim']]);
    const ranking = await as(w1, (ctx) => assessment.listRanking(ctx, JOB));
    const row = ranking.status === 'ranked' ? ranking.rows.find((r) => r.candidateId === hessa) : undefined;
    // A claim counts zero in the backed score and widens the upper bound (AGENTS.md 1.6).
    expect(row?.backedScore).toBe(0);
    expect(row?.upperBound).toBeGreaterThan(0);
  });
});

// AIV-P1-466 and AIV-P1-455: a candidate with nothing on file is asked, per competency, for work that would show it.
describe('Feature: Ask a candidate with nothing on file for evidence (AIV-P1-466, AIV-P1-455)', () => {
  let anjali: string;
  let draftId: string;
  beforeEach(() => void desirable.delete(LLM));
  beforeAll(async () => {
    anjali = await applicant('Anjali Iyer', [NOTHING_LINE]);
    await pump();
  });

  // SAFETY: mutation check: competencyAsks returned [] (the old rule) -> this test failed (nothing_to_request)
  it('Scenario: Request evidence drafts one competency ask per competency nothing on file speaks to, audited last', async () => {
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: anjali, jobId: JOB }));
    draftId = draft.id;
    expect(draft.status).toBe('draft');
    expect(draft.items.map((i) => [i.competencyId, i.itemId, i.claim])).toEqual(
      [LLM, COST, ARABIC].map((id) => [id, null, 'Work someone can inspect.']),
    );
    expect(await requestItems(draft.id)).toHaveLength(3);
    expect((await requestItems(draft.id)).every((i) => i.kind === 'ask' && i.item_id === null)).toBe(true);
    // Counts only, never the ask's words (AGENTS.md 1.2).
    expect(await lastAudit(draft.id)).toMatchObject({
      action: 'evidence_request.created',
      after: { asks: 3, items: 3 },
    });
    expect(JSON.stringify(await lastAudit(draft.id))).not.toContain('Work someone can inspect');
  });

  it('Scenario: The candidate answers an ask on the upload page; it is ingested against that competency, synthetic', async () => {
    const { portalToken } = await as(w1, (ctx) =>
      evidence.sendRequest(
        ctx,
        draftId,
        { message: 'Hi Anjali, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
        async () => ({
          messageId: crypto.randomUUID(),
        }),
      ),
    );
    expect(await lastAudit(draftId)).toMatchObject({ action: 'evidence_request.sent' });
    expect(
      await portal.saveAnswers(
        portalToken,
        [
          { competencyId: LLM, link: null, fileId: null, interview: false, note: NOTE },
          { competencyId: COST, link: null, fileId: null, interview: true },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('sent');
    await pump();
    // SAFETY: mutation check: `personSynthetic` returned false -> this test failed (her answers read as real)
    const sources = await rows<{ synthetic: boolean }>(
      w1,
      sql`select synthetic from evidence.source where candidate_id = ${anjali} and kind = 'portal_submission'`,
    );
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((s) => s.synthetic)).toBe(true);
    // Read against the competency the ask named, and counted zero until someone can inspect it (AGENTS.md 1.6).
    const asked = await rows<{ competency_id: string }>(
      w1,
      sql`select distinct competency_id from evidence.portal_submission where candidate_id = ${anjali}`,
    );
    expect(asked.map((a) => a.competency_id)).toEqual([LLM]);
  });

  it('Scenario: The ask joins the open draft; asking twice adds nothing; a sent request is not changed', async () => {
    desirable.add(LLM).add(ARABIC);
    const karim = await applicant('Karim Nasser', [COST_CLAIM]);
    await pump();
    const first = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: karim, jobId: JOB }));
    // A candidate with a claim is asked about the claim: no competency ask yet.
    expect(first.items.every((i) => i.itemId !== null)).toBe(true);
    // A person's saved edit names only the claim: joining drops it, so the preview drafts one naming the ask too.
    await as(w1, (ctx) => evidence.saveRequestMessage(ctx, first.id, 'Hi Karim, about the cost work.'));
    const joined = await as(w1, (ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: karim, jobId: JOB, competencyId: LLM }),
    );
    expect(joined.id).toBe(first.id);
    expect(joined.message).toBeNull();
    expect(await rows(w1, sql`select message from evidence.request where id = ${first.id}`)).toEqual([
      { message: null },
    ]);
    expect(joined.items.filter((i) => i.itemId === null).map((i) => i.competencyId)).toEqual([LLM]);
    expect(await lastAudit(first.id)).toMatchObject({
      action: 'evidence_request.edited',
      after: { asks: 1, messageCleared: true },
    });
    const open = await rows<{ n: number }>(
      w1,
      sql`select count(*)::int as n from evidence.request where candidate_id = ${karim} and status <> 'closed'`,
    );
    expect(open).toEqual([{ n: 1 }]);
    const audits = async () =>
      (await rows<{ n: number }>(w1, sql`select count(*)::int as n from audit.entry where subject_id = ${first.id}`))[0]
        ?.n;
    const before = await audits();
    await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: karim, jobId: JOB, competencyId: LLM }));
    expect(await audits()).toBe(before);
    await as(w1, (ctx) =>
      evidence.sendRequest(
        ctx,
        first.id,
        { message: 'Hi Karim, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
        async () => ({
          messageId: crypto.randomUUID(),
        }),
      ),
    );
    const unchanged = await as(w1, (ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: karim, jobId: JOB, competencyId: ARABIC }),
    );
    expect(unchanged.status).toBe('sent');
    expect((await requestItems(first.id)).map((i) => i.competency_id)).not.toContain(ARABIC);
  });

  // SAFETY: mutation check: removed the `asked === undefined` refusal in createDraftRequest -> this test failed
  it('Scenario: A competency outside the approved rubric is refused, and nothing is drafted or audited', async () => {
    const paolo = await applicant('Paolo Garcia', [NOTHING_LINE]);
    await pump();
    await expect(
      as(w1, (ctx) =>
        evidence.createDraftRequest(ctx, {
          candidateId: paolo,
          jobId: JOB,
          competencyId: '0190d4a2-0000-7000-8000-0000000c0eff',
        }),
      ),
    ).rejects.toMatchObject({ code: 'not_on_rubric' });
    expect(await rows(w1, sql`select id from evidence.request where candidate_id = ${paolo}`)).toEqual([]);
  });

  // SAFETY: mutation check: removed `await authorize(ctx, 'candidate.create', job ?? undefined)` from createDraftRequest ->
  // this test failed (the hiring owner drafted)
  it('Scenario Outline: A hiring owner or an interviewer granted the job may neither draft nor send, and nothing is audited', async () => {
    const rana = await applicant('Rana Khoury', [NOTHING_LINE]);
    await pump();
    const LINA = '0190d4a2-0000-7000-8000-0000000048d3';
    const HANA = '0190d4a2-0000-7000-8000-0000000048d4';
    await withWorkspace(app, w1, async (tx) => {
      await tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w1}, ${LINA}, 'interviewer', 'active'), (${w1}, ${HANA}, 'hiring_owner', 'active')`);
      for (const userId of [LINA, HANA])
        await tx.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
          values (gen_random_uuid(), ${w1}, ${userId}, ${JOB}, ${ALEX})`);
    });
    const audits = async () => (await rows<{ n: number }>(w1, sql`select count(*)::int as n from audit.entry`))[0]?.n;
    const before = await audits();
    for (const userId of [LINA, HANA])
      for (const competencyId of [undefined, LLM])
        await expect(
          workspaces.withWorkspace({ userId }, w1, (ctx) =>
            evidence.createDraftRequest(ctx, { candidateId: rana, jobId: JOB, ...(competencyId && { competencyId }) }),
          ),
        ).rejects.toThrow(ForbiddenError);
    expect(await rows(w1, sql`select id from evidence.request where candidate_id = ${rana}`)).toEqual([]);
    // The recruiter's draft of asks, which neither of them may send.
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: rana, jobId: JOB }));
    const drafted = await audits();
    for (const userId of [LINA, HANA])
      await expect(
        workspaces.withWorkspace({ userId }, w1, (ctx) =>
          evidence.sendRequest(
            ctx,
            draft.id,
            { message: 'Hi Rana.', reason: 'Synthetic: missing evidence', followUp: false },
            async () => ({
              messageId: crypto.randomUUID(),
            }),
          ),
        ),
      ).rejects.toThrow(ForbiddenError);
    expect(await rows(w1, sql`select status from evidence.request where id = ${draft.id}`)).toEqual([
      { status: 'draft' },
    ]);
    expect(drafted).toBe((before ?? 0) + 1);
    expect(await audits()).toBe(drafted);
  });

  // SAFETY: mutation check: removed `if (asks.length > 0 && !job) throw new EvidenceError('not_found')` -> this test failed
  // (a draft of asks was made for someone not on the job)
  it("Scenario Outline: For a candidate not on the job for this member (another workspace's), nothing is drafted", async () => {
    const hala = await applicant('Hala Saleh', [NOTHING_LINE]);
    await pump();
    // What the intake resolver answers for an id of another workspace, or a job she never applied to: no application.
    const elsewhere = createEvidence(
      workspaces,
      createAudit(app),
      () => NOW,
      async () => null,
      undefined,
      undefined,
      approvedRubric,
    );
    for (const competencyId of [undefined, LLM])
      await expect(
        as(w1, (ctx) =>
          elsewhere.createDraftRequest(ctx, { candidateId: hala, jobId: JOB, ...(competencyId && { competencyId }) }),
        ),
      ).rejects.toMatchObject({ code: 'not_found' });
    expect(await rows(w1, sql`select id from evidence.request where candidate_id = ${hala}`)).toEqual([]);
    // And under row-level security alone, another workspace reads none of hers.
    expect(await rows(w2, sql`select id from evidence.request where candidate_id = ${hala}`)).toEqual([]);
  });

  // SAFETY: mutation check: ignored the person's flag (`personSynthetic` left out of ingestAnswered) -> this test failed
  it("a real candidate's answers to asks are not marked synthetic: her own flag decides", async () => {
    const noor = await applicant('Noor Haddad', [NOTHING_LINE]);
    await pump();
    await admin.execute(sql`update candidates.person set synthetic = false where id = ${noor}`);
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: noor, jobId: JOB }));
    const { portalToken } = await as(w1, (ctx) =>
      evidence.sendRequest(
        ctx,
        draft.id,
        { message: 'Hi Noor, a note please.', reason: 'Synthetic: missing evidence', followUp: false },
        async () => ({
          messageId: crypto.randomUUID(),
        }),
      ),
    );
    const given = [LLM, COST, ARABIC].map((competencyId, i) =>
      i === 0
        ? { competencyId, link: null, fileId: null, interview: false, note: NOTE }
        : { competencyId, link: null, fileId: null, interview: true },
    );
    expect(await portal.saveAnswers(portalToken, given, true)).toBe('sent');
    await pump();
    const sources = await rows<{ synthetic: boolean }>(
      w1,
      sql`select synthetic from evidence.source where candidate_id = ${noor} and kind = 'portal_submission'`,
    );
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((s) => !s.synthetic)).toBe(true);
  });

  it('the database refuses a claim item with no evidence item, and an ask that names one', async () => {
    const [item] = await rows<{ id: string }>(w1, sql`select id from evidence.item limit 1`);
    for (const [kind, itemId] of [
      ['claim', null],
      ['ask', item?.id ?? null],
    ] as const)
      await expect(
        withWorkspace(app, w1, (tx) =>
          tx.execute(sql`insert into evidence.request_item (workspace_id, request_id, competency_id, kind, item_id, claim)
            values (${w1}, ${draftId}, ${'0190d4a2-0000-7000-8000-0000000c0e09'}, ${kind}, ${itemId}, 'x')`),
        ),
      ).rejects.toThrow(/request_item_shape_check/);
  });

  // SAFETY: mutation check: ALTER POLICY request_item_tenant_isolation USING (true) -> this test failed (W2 read the asks)
  it("with the repository filter removed, another workspace reads none of this workspace's competency asks", async () => {
    expect(await rows(w2, sql`select competency_id from evidence.request_item where kind = 'ask'`)).toEqual([]);
    expect(
      (await rows(w1, sql`select competency_id from evidence.request_item where kind = 'ask'`)).length,
    ).toBeGreaterThan(0);
  });
});

describe('Feature: Deleting what she sent takes what a referee confirmed about it (AIV-P2-116)', () => {
  // SAFETY: mutation check: removed the relinkReferences call from deleteSources -> this test failed
  it('the reference keeps backing only the confirmed items that are still there', async () => {
    const omar = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Omar Al Suwaidi',
        identifiers: [{ type: 'email', value: 'omar.reference@example.com' }],
        synthetic: true,
      });
      await evidence.recordEvidence(ctx, claims(created.personId));
      return created.personId;
    });
    await pump();
    const request = await sent(omar);
    const file = await upload(request.token);
    const document = await as(w1, (ctx) =>
      evidence.recordEvidence(ctx, {
        ...claims(omar),
        source: { ...claims(omar).source, kind: 'document', label: 'Write-up' },
        items: [
          {
            excerpt: 'Ran the assistant in production.',
            excerptSpan: null,
            provenance: 'submitted',
            strength: 'medium',
            limit: 'Their own account.',
            competencies: [{ jobId: JOB, competencyId: LLM, level: 1 }],
          },
        ],
      }),
    );
    await pump();
    expect(
      await portal.saveAnswers(
        request.token,
        [
          { competencyId: COST, link: null, fileId: file, interview: false },
          { competencyId: ARABIC, link: null, fileId: null, interview: true },
        ],
        true,
      ),
    ).toBe('sent');
    await pump();
    const [sentSource] = await portalSources(omar);
    expect(sentSource?.id).toBeDefined();
    const fromExport = (await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, omar, JOB))).find(
      (i) => i.sourceId === sentSource?.id && i.competencies.some((c) => c.competencyId === COST),
    );
    const call = await as(w1, (ctx) =>
      evidence.recordReferenceCall(ctx, {
        candidateId: omar,
        jobId: JOB,
        calledOn: '2026-11-11',
        calledRole: 'manager',
        relativeLevel: 'more_senior',
        origin: 'nominated',
        overlapFrom: '2023-03',
        overlapTo: '2025-06',
        claims: [fromExport?.id, document.itemIds[0]].map((itemId) => ({
          itemId: itemId ?? '',
          answer: 'confirmed' as const,
          notes: 'Synthetic: saw it.',
        })),
      }),
    );
    const backs = async () =>
      (
        await rows<{ competency_id: string }>(
          w1,
          sql`select l.competency_id from evidence.competency_link l join evidence.item i on i.id = l.item_id
            where i.source_id = ${call.sourceId}`,
        )
      )
        .map((r) => r.competency_id)
        .toSorted();
    expect(await backs()).toEqual([LLM, COST].toSorted());
    expect(await portal.deleteSubmission(request.token)).toBe('deleted');
    expect(await backs()).toEqual([LLM]);
  });
});

// AIV-P1-575: "Delete what I sent" against the search index job writing vectors of the same note, in both orders. The
// real deletion (`portal.deleteSubmission`) and the real job handler run; only the model's embedding is held.
let hold: { started: () => void; release: Promise<void> } | null = null;
const provider: AiProvider = {
  ...fakeProvider(),
  embeddingModel: (deployment) => {
    const model = fakeProvider().embeddingModel(deployment) as MockEmbeddingModelV4;
    return new MockEmbeddingModelV4({
      provider: 'fake',
      modelId: deployment,
      doEmbed: async (options) => {
        if (hold) {
          hold.started();
          await hold.release;
        }
        return model.doEmbed(options);
      },
    });
  },
};
const ai = createAiClient({
  provider,
  budget: { spentToday: async () => ({ spent: 0, limit: 10_000_000 }), add: async () => {} },
  sleep: async () => {},
});
const indexJob = () =>
  createConsumer({
    db: app,
    queue: 'evidence',
    handlers: [createEvidenceSearchHandler({ db: app, ai, readPerson: readPersonAsSystem, now: () => NOW })],
    now: () => NOW,
  });
/** Delivers the indexing job as Service Bus would, and says how the consumer settled it. */
async function deliver(envelope: Envelope) {
  let settled = '';
  await indexJob().handle({
    body: envelope,
    deliveryCount: 1,
    complete: async () => void (settled = 'complete'),
    abandon: async () => void (settled = 'abandon'),
    deadLetter: async (reason) => void (settled = `deadLetter: ${reason}`),
  });
  return settled;
}
const chunks = (itemIds: string[]) =>
  rows<{ n: number }>(
    w1,
    sql`select count(*)::int as n from search.chunk where owner_module = 'evidence' and owner_id in (${sql.join(
      itemIds.map((id) => sql`${id}`),
      sql`, `,
    )})`,
  ).then((r) => Number(r[0]?.n));

/** A candidate who answered one competency with a note, a file or a link: the answer's source, its items and its EvidenceRecorded.v1. */
async function submission(displayName: string, email: string, kind: 'note' | 'file' | 'link' = 'note') {
  const person = await as(
    w1,
    async (ctx) =>
      (
        await candidates.findOrCreatePerson(ctx, {
          displayName,
          identifiers: [{ type: 'email', value: email }],
          synthetic: true,
        })
      ).personId,
  );
  await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(person)));
  await pump();
  const request = await sent(person);
  expect(
    await portal.saveAnswers(
      request.token,
      [
        {
          competencyId: COST,
          link: kind === 'link' ? LINK : null,
          fileId: kind === 'file' ? await upload(request.token) : null,
          interview: false,
          ...(kind === 'note' ? { note: NOTE } : {}),
        },
        { competencyId: ARABIC, link: null, fileId: null, interview: true },
      ],
      true,
    ),
  ).toBe('sent');
  await pump();
  const [source] = await portalSources(person);
  const itemIds = (
    await rows<{ id: string }>(w1, sql`select id from evidence.item where source_id = ${source?.id ?? ''}`)
  ).map((r) => r.id);
  // The job's input is built by hand, as the write would publish it.
  const event: Envelope = {
    id: crypto.randomUUID(),
    type: 'EvidenceRecorded.v1',
    workspaceId: w1,
    occurredAt: NOW.toISOString(),
    payload: { candidateId: person, sourceId: source?.id, itemIds },
    correlationId: null,
  };
  expect(itemIds.length).toBeGreaterThan(0);
  return { token: request.token, itemIds, event };
}

describe('Scenario: Deleting what she sent while its search vectors are being made (AIV-P1-575)', () => {
  // SAFETY: mutation check: removed the guard check from indexDocument's write transaction -> every test in this describe failed (note, file and link: the vectors stayed)
  it.each([
    ['note', 'Ravi Menon', 'ravi.menon@example.com'],
    ['file', 'Tarek Mansour', 'tarek.mansour@example.com'],
    ['link', 'Mark Reyes', 'mark.reyes@example.com'],
  ] as const)(
    'a %s deleted while its text is being embedded: no vector is written, the job ends without error, the page says it is gone',
    async (kind, name, email) => {
      const { token, itemIds, event } = await submission(name, email, kind);
      const started = deferred();
      const gate = deferred();
      hold = { started: started.resolve, release: gate.promise };
      const job = deliver(event);
      await started.promise;
      expect(await portal.deleteSubmission(token)).toBe('deleted');
      hold = null;
      gate.resolve();
      expect(await job).toBe('complete');
      expect(await chunks(itemIds)).toBe(0);
      expect((await portal.openPortal(token))?.answers).toEqual([]);
    },
  );

  // SAFETY: mutation check: removed the `for('update')` item lock (the SAFETY select) from deleteSources -> the write-first test failed (the delete-first test cannot: no write transaction exists yet)
  it('a note deleted while its vectors are being written: the deletion waits, then removes what was written', async () => {
    const { token, itemIds } = await submission('Noor Haddad', 'noor.haddad@example.com');
    const held = deferred();
    const release = deferred();
    const [itemId = ''] = itemIds;
    // The job's write transaction holds her item as `holdItems` does (key share) and has not committed.
    const writing = createSearchIndex({ db: app, ai, now: () => NOW }).indexDocument(
      w1,
      'evidence',
      itemId,
      NOTE,
      { names: [], emails: [], phones: [] },
      async (tx) => {
        await tx.execute(sql`select 1 from evidence.item where id = ${itemId} for key share`);
        held.resolve();
        await release.promise;
        return true;
      },
    );
    await held.promise;
    const deleting = portal.deleteSubmission(token);
    await untilLockWait(admin);
    release.resolve();
    await writing;
    expect(await deleting).toBe('deleted');
    expect(await chunks(itemIds)).toBe(0);
    expect((await portal.openPortal(token))?.answers).toEqual([]);
  });
});

const itemsOf = (sourceId: string) =>
  rows<{ provenance: string; strength: string; limit_statement: string }>(
    w1,
    sql`select provenance, strength, limit_statement from evidence.item
      where source_id = ${sourceId} and mapping_id is null`,
  );
const asUser = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, w1, fn);
describe('Feature: Assessments, certificates and a reviewed work sample (AIV-P1-561, AIV-P2-114)', () => {
  const HASSAN = '0190d4a2-0000-7000-8000-00000000a1e2'; // Hassan Barakat, hiring owner of another job only
  const CAMILLE = '0190d4a2-0000-7000-8000-00000000a1e4'; // Camille Fares, the job's hiring owner
  const NOOR = '0190d4a2-0000-7000-8000-00000000a1e5'; // Noor Panel, an interviewer granted no job
  const OTHER_JOB = '0190d4a2-0000-7000-8000-000000000b02';
  const TAKE_HOME_LINE = 'Take-home: p95 latency fell to 240 ms under load.';
  const ANSWER = 'I ranked the refund request first\nbecause it blocks 40 merchants.';
  const QUOTE = 'ranked the refund request first because it blocks 40 merchants';
  let karim: string;
  let requestId: string;
  let token: string;
  let question: string;

  const sources = () =>
    rows<{ id: string; kind: string; label: string; check_method: string | null }>(
      w1,
      sql`select id, kind, label, check_method from evidence.source
        where candidate_id = ${karim} and kind <> 'cv' order by kind, label`,
    );
  const where = (sourceId: string) => ({ candidateId: karim, jobId: JOB, sourceId });
  const certificate = {
    issuer: 'Example Testing Institute',
    name: 'Testing Foundation',
    awardedOn: '2026-05-01',
    verificationUrl: 'https://verify.credalent.example/c/123',
    confirmed: true,
    supportsItemId: null,
  };

  beforeAll(async () => {
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${w1}, ${HASSAN}, 'hiring_owner', 'active'), (${w1}, ${CAMILLE}, 'hiring_owner', 'active'),
        (${w1}, ${NOOR}, 'interviewer', 'active')`);
    await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
      values (gen_random_uuid(), ${w1}, ${HASSAN}, ${OTHER_JOB}, ${ALEX}),
        (gen_random_uuid(), ${w1}, ${CAMILLE}, ${JOB}, ${ALEX})`);
    karim = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Karim Nasser',
        identifiers: [{ type: 'email', value: 'karim.nasser@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(karim)));
    await pump();
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: karim, jobId: JOB }));
    requestId = draft.id;
    question = crypto.randomUUID();
    await as(w1, async (ctx) => {
      await evidence.saveRequestItemAsk(ctx, requestId, COST, 'take_home');
      await evidence.saveRequestItemAsk(ctx, requestId, ARABIC, 'certificate');
      await evidence.saveRequestQuestions(ctx, requestId, [
        {
          id: question,
          type: 'work_sample',
          label: 'Rank these requests',
          help: '',
          required: true,
          options: [],
          // Also asked of as an item (take-home), so a review on it could change that row's status.
          competencyId: COST,
          task: 'Rank them and say why.',
          minutes: '30',
          aiPolicy: 'allowed_with_disclosure',
        },
      ]);
    });
    ({ portalToken: token } = await as(w1, (ctx) =>
      evidence.sendRequest(
        ctx,
        requestId,
        { message: 'Hi Karim.', reason: 'Synthetic: asked', followUp: false },
        async () => ({ messageId: crypto.randomUUID() }),
      ),
    ));
    docLine = TAKE_HOME_LINE;
    const takeHome = await upload(token);
    const paper = await upload(token);
    expect((await portal.openPortal(token))?.items.map((i) => i.asksFor).toSorted()).toEqual([
      'certificate',
      'take_home',
    ]);
    expect(
      await portal.saveAnswers(
        token,
        [
          { competencyId: COST, link: null, fileId: takeHome, interview: false, note: null },
          { competencyId: ARABIC, link: null, fileId: paper, interview: false, note: null },
        ],
        true,
        undefined,
        [
          {
            questionId: question,
            text: ANSWER,
            number: null,
            yes: null,
            choices: null,
            fileId: null,
            link: null,
            declined: false,
            aiUse: null,
          },
        ],
      ),
    ).toBe('sent');
    await pump();
  });

  it('Scenario Outline: each answer is stored under its kind, with its limit, and a certificate is a claim at most Low', async () => {
    const [assessed, certified] = await sources();
    expect([assessed?.kind, assessed?.label]).toEqual(['assessment', 'Take-home exercise']);
    expect([certified?.kind, certified?.label]).toEqual(['certification', 'Certificate']);
    expect(await itemsOf(assessed?.id ?? '')).toEqual([
      { provenance: 'submitted', strength: 'medium', limit_statement: 'Who did the work is not observed.' },
    ]);
    expect(await itemsOf(certified?.id ?? '')).toEqual([
      { provenance: 'claim', strength: 'supporting', limit_statement: 'Claim until the issuer confirms it.' },
    ]);
  });

  it('Scenario: the recruiter sees what was asked and what came back', async () => {
    const found = await as(w1, (ctx) => evidence.getRequestAnswers(ctx, karim, JOB));
    expect(found?.rows.map((r) => [r.asksFor, r.answer]).toSorted()).toEqual([
      ['certificate', 'file'],
      ['take_home', 'file'],
    ]);
  });

  // SAFETY: mutation check: removed the authorize of recordCredential -> this test failed (the hiring owner recorded it)
  it('Scenario: a hiring owner granted another job records and reads nothing', async () => {
    const [, certified] = await sources();
    await expect(
      asUser(HASSAN, (ctx) => evidence.recordCredential(ctx, where(certified?.id ?? ''), certificate)),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(asUser(HASSAN, (ctx) => evidence.getRequestAnswers(ctx, karim, JOB))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('Scenario: the issuer confirms the certificate, audited with ids only, and it is recorded once', async () => {
    const [, certified] = await sources();
    const id = certified?.id ?? '';
    await as(w1, (ctx) => evidence.recordCredential(ctx, where(id), certificate));
    expect((await sources())[1]?.check_method).toBe('Confirmed by the issuer');
    expect(await itemsOf(id)).toMatchObject([{ provenance: 'submitted', strength: 'supporting' }]);
    const audited = await rows<{ action: string; after: unknown }>(
      w1,
      sql`select action, after from audit.entry where subject_id = ${id}`,
    );
    expect(audited.map((a) => a.action)).toEqual(['credential.recorded']);
    expect(JSON.stringify(audited)).not.toMatch(/Example|Foundation|verify/);
    await expect(as(w1, (ctx) => evidence.recordCredential(ctx, where(id), certificate))).rejects.toMatchObject({
      code: 'credential_confirmed',
    });
    await pump();
  });

  // SAFETY: mutation check: replaced credential_tenant_isolation with USING (true) -> this test failed (W2 saw the row)
  it('Scenario: row-level security alone hides a recorded certificate from another workspace', async () => {
    const all = sql`select count(*)::int as n from evidence.credential`;
    expect((await rows<{ n: number }>(w1, all))[0]?.n).toBe(1);
    expect((await rows<{ n: number }>(w2, all))[0]?.n).toBe(0);
  });

  const review = (userId: string, input: Record<string, string>) =>
    asUser(userId, (ctx) =>
      evidence.reviewWorkSample(ctx, { candidateId: karim, jobId: JOB, questionId: question }, input),
    );

  // SAFETY: mutation check: skipped the quotesAnswer check of reviewWorkSample -> this test failed (it was stored)
  it('Scenario: the quote must be in the answer, and only someone who may rate the job reviews', async () => {
    await expect(
      review(CAMILLE, { rating: 'clearly_shown', quote: 'it blocks 400 merchants', note: 'Synthetic.' }),
    ).rejects.toMatchObject({
      code: 'work_quote',
      message: "Quote words from the candidate's answer.",
    });
    await expect(review(HASSAN, { rating: 'clearly_shown', quote: QUOTE, note: 'Synthetic.' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(review(NOOR, { rating: 'clearly_shown', quote: QUOTE, note: 'Synthetic.' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(review(CAMILLE, { rating: 'clearly_shown', quote: QUOTE })).rejects.toMatchObject({
      code: 'work_review',
    });
    expect((await sources()).map((s) => s.kind)).toEqual(['assessment', 'certification']);
  });

  // SAFETY: mutation check: removed the label filter of answersOf -> this test failed (the sample joined the item's row)
  it('Scenario: a review becomes Medium evidence that counts, once, and the audit holds no quote', async () => {
    const asked = () => as(w1, (ctx) => evidence.getRequestAnswers(ctx, karim, JOB));
    const before = (await asked())?.rows;
    await review(CAMILLE, { rating: 'clearly_shown', quote: QUOTE, note: 'Clear reasoning.' });
    const reviewed = (await sources()).find((s) => s.kind === 'portal_submission');
    expect(await itemsOf(reviewed?.id ?? '')).toEqual([
      {
        provenance: 'submitted',
        strength: 'medium',
        limit_statement:
          'A work sample reviewed by the hiring owner: shows the work as sent, not who did it or under what conditions.',
      },
    ]);
    // The reviewed sample changes no item's answer, status or sources.
    expect((await asked())?.rows).toEqual(before);
    await pump();
    const latest = (await results(karim)).at(-1);
    expect(latest?.competencies.find((c) => c.competencyId === COST)?.proven.level).toBe(2);
    const audited = await rows<{ action: string; after: unknown }>(
      w1,
      sql`select action, after from audit.entry where subject_id = ${reviewed?.id ?? ''}`,
    );
    expect(audited).toMatchObject([{ action: 'work_sample.reviewed', after: { rating: 'clearly_shown', level: 2 } }]);
    expect(JSON.stringify(audited)).not.toContain('refund');
    const [note] = await rows<{ note: string }>(
      w1,
      sql`select n.text as note from audit.note n join audit.entry e on e.note_id = n.id where e.subject_id = ${reviewed?.id ?? ''}`,
    );
    expect(note?.note).toBe('Clear reasoning.');
    await expect(review(CAMILLE, { rating: 'not_shown', quote: QUOTE, note: 'Synthetic.' })).rejects.toMatchObject({
      code: 'work_reviewed',
    });
  });

  it('Scenario: "Delete what I sent" removes the reviewed sample and what was asked for, certificate details included', async () => {
    expect(await portal.deleteSubmission(token)).toBe('deleted');
    expect(await sources()).toEqual([]);
    expect(await rows(w1, sql`select 1 from evidence.credential`)).toHaveLength(0);
  });
});

describe('Feature: One file given for two asks takes the most restrictive kind (AIV-P1-561)', () => {
  // SAFETY: mutation check: moved 'take_home' before 'certificate' in ASKS_FOR_PRIORITY -> this test failed (assessment)
  it('a certificate also given for a take-home stays a certificate: a claim at most Low', async () => {
    const omar = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Omar Al Suwaidi',
        identifiers: [{ type: 'email', value: 'omar.al.suwaidi@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(omar)));
    await pump();
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: omar, jobId: JOB }));
    await as(w1, async (ctx) => {
      // COST sorts first among the request's items, so "the first ask wins" would call this a take-home.
      await evidence.saveRequestItemAsk(ctx, draft.id, COST, 'take_home');
      await evidence.saveRequestItemAsk(ctx, draft.id, ARABIC, 'certificate');
    });
    const { portalToken } = await as(w1, (ctx) =>
      evidence.sendRequest(
        ctx,
        draft.id,
        { message: 'Hi Omar.', reason: 'Synthetic: asked', followUp: false },
        async () => ({ messageId: crypto.randomUUID() }),
      ),
    );
    docLine = 'Testing Foundation certificate awarded to the holder.';
    const file = await upload(portalToken);
    expect(
      await portal.saveAnswers(
        portalToken,
        [COST, ARABIC].map((competencyId) => ({ competencyId, link: null, fileId: file, interview: false })),
        true,
      ),
    ).toBe('sent');
    await pump();
    expect(
      await rows(
        w1,
        sql`select s.kind, i.provenance, i.strength from evidence.source s
          join evidence.item i on i.workspace_id = s.workspace_id and i.source_id = s.id and i.mapping_id is null
          where s.candidate_id = ${omar} and s.kind <> 'cv'`,
      ),
    ).toEqual([{ kind: 'certification', provenance: 'claim', strength: 'supporting' }]);
  });
});

describe("Feature: Paying never changes how a candidate's evidence scores (AIV-P4-002)", () => {
  // shortcut: Huda sends the item through the portal too; one-click attach from a portfolio is AIV-P4-018, which adds its
  // own case here when it is built.
  // SAFETY: mutation check: recordAssessment adding 5 to the "up to" of a candidate on Plus -> this test failed
  // SAFETY: mutation check: the mapping storing the item of a candidate on Plus at another strength -> this test failed
  it('Scenario: Evidence attached through Plus scores like any other evidence', async () => {
    docLine = OCR_LINE;
    const outcomes = [];
    for (const [displayName, email, plus] of [
      ['Huda Al Mansoori', 'huda.almansoori@example.com', true],
      ['Rana Malik', 'rana.malik@example.com', false],
    ] as const) {
      const candidateId = await as(w1, async (ctx) => {
        const { personId } = await candidates.findOrCreatePerson(ctx, {
          displayName,
          identifiers: [{ type: 'email', value: email }],
          synthetic: true,
        });
        await evidence.recordEvidence(ctx, claims(personId));
        return personId;
      });
      if (plus) expect(await putOnPlus(app, NOW, { workspaceId: w1, candidateId, jobId: JOB })).toBe('plus');
      await pump();
      const request = await sent(candidateId);
      const fileId = await upload(request.token);
      const answer = { competencyId: ARABIC, link: null, fileId, interview: false };
      const cost = { competencyId: COST, link: null, fileId: null, interview: true };
      expect(await portal.saveAnswers(request.token, [cost, answer], true)).toBe('sent');
      await pump();
      const items = (await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, candidateId, JOB))).filter(
        (i) => i.source.kind === 'portal_submission' && i.competencies.length > 0,
      );
      expect(items.map((i) => [i.excerpt, i.provenance, i.strength])).toEqual([[OCR_LINE, 'claim', 'supporting']]);
      const result = (await results(candidateId)).at(-1);
      // What a candidate sends is their own account until a second source confirms it: a claim, on either plan.
      expect(result?.competencies.find((c) => c.competencyId === ARABIC)?.claimItemIds).toContain(items[0]?.id);
      // The ids differ, the rest must not: each new id reads by its order of appearance.
      const ids: string[] = [];
      outcomes.push(
        JSON.stringify({ items, result }, null, 1).replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
          if (!ids.includes(id)) ids.push(id);
          return `id ${ids.indexOf(id)}`;
        }),
      );
    }
    expect(outcomes[0]).toBe(outcomes[1]);
    expect(outcomes[0]).not.toMatch(PLAN_MARKER);
  });
});

/** My desk's "answered your evidence request" list, as Alex in that workspace. */
const desk = (workspaceId = w1) => as(workspaceId, (ctx) => evidence.listAnsweredRequests(ctx));

describe('Feature: A request that asks only questions or practical facts is counted and shown like any other (AIV-P2-229)', () => {
  let karim: string;

  /** A request holding only questions, only the "Practical facts" block, or both, sent to Karim Nasser. */
  async function asked(content: { questions: number; facts: boolean }) {
    // One open request per candidate per job: the one before it is closed first.
    const open = await as(w1, (ctx) => evidence.getOpenRequest(ctx, karim, JOB));
    if (open) await as(w1, (ctx) => evidence.closeRequest(ctx, open.id));
    const draft = await as(w1, (ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: karim, jobId: JOB, questionsOnly: true }),
    );
    const questionIds = Array.from({ length: content.questions }, () => crypto.randomUUID());
    await as(w1, async (ctx) => {
      if (questionIds.length)
        await evidence.saveRequestQuestions(
          ctx,
          draft.id,
          questionIds.map((id, i) => ({
            id,
            type: 'short_text',
            label: ['When could you start?', 'Which city are you based in?'][i] ?? '',
            help: '',
            required: true,
            options: [],
            competencyId: '',
            task: '',
            minutes: '',
            aiPolicy: '',
          })),
        );
      if (content.facts) await evidence.saveRequestFacts(ctx, draft.id, ['notice', 'location', 'shifts']);
    });
    const { portalToken: token } = await as(w1, (ctx) =>
      evidence.sendRequest(
        ctx,
        draft.id,
        { message: 'Hi Karim.', reason: 'Synthetic: practical questions', followUp: false },
        async () => ({ messageId: crypto.randomUUID() }),
      ),
    );
    // His practical facts go to intake with the send (the web app's portal), never through this module.
    const send = () =>
      portal.saveAnswers(
        token,
        [],
        true,
        undefined,
        questionIds.map((questionId) => ({
          questionId,
          text: 'In January.',
          number: null,
          yes: null,
          choices: null,
          fileId: null,
          link: null,
          declined: false,
          aiUse: null,
        })),
      );
    return { requestId: draft.id, token, send };
  }

  beforeAll(async () => {
    karim = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Karim Nasser',
        identifiers: [{ type: 'email', value: 'karim.nasser@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    // His CV's claims, unless an earlier scenario recorded them: a score to compare.
    if (!(await results(karim)).length) await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(karim)));
    await pump();
  });

  it.each([
    ['questions and the "Practical facts" block', { questions: 2, facts: true }, 3],
    ['questions', { questions: 1, facts: false }, 1],
    ['the "Practical facts" block', { questions: 0, facts: true }, 1],
  ])(
    'Scenario Outline: only %s: on My desk once processed, his score unchanged, and gone only when nothing he sent is left',
    async (_, content, things) => {
      const before = await results(karim);
      const sources = await portalSources(karim);
      expect(before.length).toBeGreaterThan(0);
      const request = await asked(content);
      // My applications counts the facts block as one thing, and never "0 things".
      expect(await withWorkspace(app, w1, (tx) => portal.requestFor(tx, w1, karim, JOB))).toMatchObject({
        state: 'waiting',
        count: things,
        names: [],
      });

      expect(await request.send()).toBe('sent');
      // Scenario: Answers still being processed are not listed yet.
      expect((await desk()).map((r) => r.requestId)).not.toContain(request.requestId);
      await pump();
      expect(await desk()).toContainEqual(
        expect.objectContaining({ requestId: request.requestId, candidateId: karim, jobId: JOB }),
      );
      // Scenario: Another workspace sees nothing of it.
      expect(await desk(w2)).toEqual([]);
      // These answers count zero: no source, and no new result.
      expect(await portalSources(karim)).toEqual(sources);
      expect(await results(karim)).toEqual(before);

      // "Delete what I sent" empties his question answers. The practical facts are intake's and that deletion does
      // not remove them, so a request that asked for them still has something to look at and stays listed.
      expect(await portal.deleteSubmission(request.token)).toBe('deleted');
      expect(
        await rows(w1, sql`select 1 from evidence.request_question_answer where request_id = ${request.requestId}`),
      ).toEqual([]);
      const listed = (await desk()).map((r) => r.requestId);
      if (content.facts) expect(listed).toContain(request.requestId);
      else expect(listed).not.toContain(request.requestId);
      await pump();
      expect(await results(karim)).toEqual(before);
    },
  );

  it('a request with items and the block keeps the rule: once he deletes what he sent, it leaves My desk', async () => {
    const open = await as(w1, (ctx) => evidence.getOpenRequest(ctx, karim, JOB));
    if (open) await as(w1, (ctx) => evidence.closeRequest(ctx, open.id));
    const request = await sent(karim, ['notice']);
    const items = (await portal.openPortal(request.token))?.items ?? [];
    expect(items.length).toBeGreaterThan(0);
    expect(
      await portal.saveAnswers(
        request.token,
        items.map((i) => ({ competencyId: i.competencyId, link: null, fileId: null, interview: true })),
        true,
      ),
    ).toBe('sent');
    await pump();
    expect((await desk()).map((r) => r.requestId)).toContain(request.requestId);
    expect(await portal.deleteSubmission(request.token)).toBe('deleted');
    expect((await desk()).map((r) => r.requestId)).not.toContain(request.requestId);
  });
});

const setW1Status = (value: 'active' | 'suspended') =>
  admin.execute(sql`update workspaces.workspace set status = ${value} where id = ${w1}`);

// Last of all: it suspends w1.
describe('Feature: Suspend a workspace, an answer sent meanwhile (AIV-P2-037)', () => {
  // SAFETY: mutation check: the consumer ran a non-exempt handler while paused -> this test failed
  it('the file is taken and scanned, nothing of it is read until reactivation, and no member can open it', async () => {
    const fatima = await as(w1, async (ctx) => {
      const created = await candidates.findOrCreatePerson(ctx, {
        displayName: 'Fatima Al Hammadi',
        identifiers: [{ type: 'email', value: 'fatima.al.hammadi@example.com' }],
        synthetic: true,
      });
      return created.personId;
    });
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claims(fatima)));
    await pump();
    const { requestId, token } = await sent(fatima);
    const held = createHeldMessages(app, () => NOW);
    const paused = createConsumer({
      slots: limiter(3),
      db: app,
      queue: 'worker',
      handlers,
      now: () => NOW,
      pause: held,
    });
    await setW1Status('suspended');
    const file = await upload(token);
    const sending = [
      { competencyId: COST, link: null, fileId: file, interview: false },
      { competencyId: ARABIC, link: null, fileId: null, interview: true },
    ];
    expect(await portal.saveAnswers(token, sending, true)).toBe('sent');
    await pump(paused);
    expect(await portalSources(fatima)).toEqual([]);
    await expect(as(w1, (ctx) => evidence.getRequest(ctx, requestId))).rejects.toThrow(WorkspacePausedError);

    await setW1Status('active');
    const released: Envelope[] = [];
    await held.release(w1, async (_queue, envelope) => void released.push(envelope), 100);
    expect(released.length).toBeGreaterThan(0);
    for (const envelope of released)
      await paused.handle({
        body: envelope,
        deliveryCount: 1,
        complete: async () => undefined,
        abandon: async () => undefined,
        deadLetter: async () => undefined,
      });
    await pump(paused);
    expect(await portalSources(fatima)).toHaveLength(1);
  });
});
