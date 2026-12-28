import { provenAccount } from './githubProofFixture.ts';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAiClient, fakeProvider } from '@credalent/ai';
import type { MockLanguageModelV4 } from 'ai/test';
import type { AssessmentContract } from '@credalent/assessment';
import { createAssessment } from '@credalent/assessment/composition';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { newEnvelope } from '@credalent/db/outbox';
import { handleIn, type Handler } from '@credalent/db/consumer';
import {
  EvidenceMappingRequestedV1,
  RepositoryReadRequestedV1,
  type EvidenceContract,
  type SourceKind,
  type StructuredReference,
} from '@credalent/evidence';
import {
  createEvidence,
  createEvidenceMappingHandlers,
  createRepositoryReadHandler,
} from '@credalent/evidence/composition';
import { JobClosedError } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { failUnmocked } from './unmocked.ts';
import { seedJobRow } from './jobRow.ts';

// AIV-P1-029 and AIV-P1-078 acceptance scenarios against real PostgreSQL as aivera_app: the mapping job (`evidence.mapping`) with the
// fake model linking what each test sets, then the corroboration rules and the numeric pre-check deciding provenance.
// The approved rubric is the jobs module's worker read, stubbed. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const LINA = '0190d4a2-0000-7000-8000-0000000011aa';
const NOW = new Date('2026-11-20T09:00:00.000Z');
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const V1 = '0190d4a2-0000-7000-8000-0000000a0001';
const LLM = '0190d4a2-0000-7000-8000-0000000c0e01';
const DISTRIBUTED = '0190d4a2-0000-7000-8000-0000000c0e02';
const ACCURACY = '0190d4a2-0000-7000-8000-0000000c0e03';

const competencies = [
  { id: LLM, name: 'LLM systems in production', evidenceExpected: 'A shipped assistant.', weightPercent: 40 },
  { id: DISTRIBUTED, name: 'Distributed systems', evidenceExpected: 'Queues they built.', weightPercent: 30 },
  { id: ACCURACY, name: 'Answer accuracy', evidenceExpected: 'Measured accuracy gains.', weightPercent: 30 },
];

// Lightly edited copies of one write-up: long enough to fingerprint (AIV-P1-071).
const WRITE_UP =
  'The merchant help assistant answers questions from shop owners about payouts, refunds and disputes. I led the ' +
  'retrieval layer, chose the chunking strategy for the policy documents, built the evaluation set of real merchant ' +
  'questions, and designed the refusal path so the assistant declines to answer when the retrieved policy does not ' +
  'cover the question. ' +
  Array.from(
    { length: 40 },
    (_, i) =>
      `Release ${i + 1} answered ${i * 11 + 40} merchants about refunds, cutting handovers by ${(i % 9) + 2} points.`,
  ).join(' ');
const COPIED = WRITE_UP.replace('Release 3 answered', 'The third release answered').replace(
  'about payouts',
  'about their payouts',
);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let candidates: CandidatesContract;
let evidence: EvidenceContract;
/** The job the fake resolver below reports as closed, while a test sets it. */
let closedJob: string | null = null;
let audit: AuditContract;
let assessment: AssessmentContract;
let handlers: Handler<unknown>[];
let w1: string;
let w2: string;
let completion = '{}';
/** The fake model's answer to the AI comparison (AIV-P1-078); it flags nothing unless a test sets it. */
let comparison = '{"contradictions":[]}';
// AIV-P1-136: Azure's content filter refusing the comparison request, as it answers.
let comparisonRefused = false;
const REFUSAL = JSON.stringify({
  error: { code: 'content_filter', innererror: { content_filter_result: { jailbreak: { filtered: true } } } },
});
/** Every model the fake provider handed out, so a test can read the requests it was sent (AIV-P1-080). */
/** Every model request made, as sent. */
const asked: string[] = [];
const requests = () => asked;
/**
 * A mapping request holds one source, labelled S1 (AIV-P1-549). A test's answer is written for all of a candidate's
 * sources, so each request is answered with the links quoting the source it holds, cited as that request sees it.
 */
const ownLinks = (request: string) => {
  const sources = request.slice(request.lastIndexOf('Sources:\\n'));
  const { links = [], ...rest } = JSON.parse(completion) as {
    links?: { citations: { sourceId: string; quote: string }[] }[];
  };
  return JSON.stringify({
    ...rest,
    links: links
      .filter((l) => l.citations.every((c) => sources.includes(JSON.stringify(c.quote).slice(1, -1))))
      .map((l) => ({ ...l, citations: l.citations.map((c) => ({ ...c, sourceId: 'S1' })) })),
  });
};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const rows = (workspaceId: string, query: ReturnType<typeof sql>) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute<Record<string, unknown>>(query))]);

/** Comparisons as the workspace sees them under row-level security alone: no workspace filter in the query. */
const count = (workspaceId: string) => rows(workspaceId, sql`select count(*)::int as n from evidence.comparison`);

const readReferences = (id: string) => rows(id, sql`select source_id from evidence.reference_detail`);
const mapNow = (candidateId: string) => {
  const handler = handlers.find((h) => h.event.type === EvidenceMappingRequestedV1.type);
  if (!handler) throw new Error('no mapping handler');
  const envelope = newEnvelope(EvidenceMappingRequestedV1, {
    workspaceId: w1,
    payload: { candidateId, jobId: JOB },
    occurredAt: NOW,
  });
  return withWorkspace(app, w1, (tx) => handleIn(handler, tx, envelope.payload, envelope));
};

/** The fake model links each `[sourceIndex, quote]` (S1, S2, … in recorded order) to the competency. */
const answer = (competencyId: string, quotes: [number, string, number?][]) =>
  JSON.stringify({
    links: quotes.map(([source, quote, level = 3]) => ({
      competencyId,
      strength: 'medium',
      label: 'submitted',
      level,
      limit: 'Shows the work described, not its scale.',
      citations: [{ sourceId: `S${source}`, quote }],
    })),
    changes: [],
  });

const person = (displayName: string, email: string) =>
  as(ALEX, w1, async (ctx) => {
    const created = await candidates.findOrCreatePerson(ctx, {
      displayName,
      identifiers: [{ type: 'email', value: email }],
      synthetic: true,
    });
    return created.personId;
  });

const record = (
  candidateId: string,
  kind: SourceKind,
  label: string,
  excerpt: string,
  text?: string,
  url: string | null = null,
) =>
  as(ALEX, w1, (ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: { kind, label, url, blobFileId: null, capturedAt: NOW, checkedAt: null, checkMethod: null },
      items: [{ excerpt, excerptSpan: null, provenance: 'submitted', strength: 'medium', limit: 'Their own account.' }],
      synthetic: true,
      ...(text === undefined ? {} : { text }),
    }),
  );

// Historical references had only notes. They may still disagree, but cannot corroborate anything.
const reference = (candidateId: string, notes: string) =>
  record(candidateId, 'reference_call', 'Reference call', notes, notes);
const details = (candidateId: string, itemId: string): StructuredReference => ({
  candidateId,
  jobId: JOB,
  calledOn: '2026-11-11',
  calledRole: 'manager',
  relativeLevel: 'more_senior',
  origin: 'nominated',
  overlapFrom: '2023-03',
  overlapTo: '2025-06',
  claims: [{ itemId, answer: 'confirmed', notes: 'Observed the release.' }],
});
const save = (input: StructuredReference) => as(ALEX, w1, (ctx) => evidence.recordReferenceCall(ctx, input));

/**
 * The newest run's items for the job linked to `competencyId`, as [source id, provenance]; a structured reference's own
 * item (excerpt: its label) is left to the scenario about it.
 */
const linked = async (candidateId: string, competencyId: string) =>
  (await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, candidateId, JOB)))
    .filter((i) => i.competencies.some((c) => c.competencyId === competencyId))
    .filter((i) => i.excerpt !== 'Reference call, 11 Nov')
    .map((i) => ({ id: i.id, sourceId: i.sourceId, excerpt: i.excerpt, provenance: i.provenance, limit: i.limit }));
/** The linked item quoting each text, in that order: ids made in the same millisecond do not sort by insertion. */
const quoting = async (candidateId: string, competencyId: string, ...quotes: string[]) => {
  const items = await linked(candidateId, competencyId);
  return quotes.map((quote) => {
    const item = items.find((i) => i.excerpt.includes(quote));
    if (!item) throw new Error(`no linked item quotes ${quote}`);
    return item;
  });
};

/** The fake AI comparison's answer flagging S1 against S2 with these quotes (AIV-P1-078). */
const flag = (s1: string, s2: string) =>
  JSON.stringify({
    contradictions: [
      {
        citations: [
          { sourceId: 'S1', quote: s1 },
          { sourceId: 'S2', quote: s2 },
        ],
      },
    ],
  });

/** The assessment on one competency alone (LLM unless named). */
const assessed = (candidateId: string, competencyId = LLM) =>
  as(ALEX, w1, async (ctx) =>
    assessment.assessCandidate(ctx, {
      candidateId,
      jobId: JOB,
      rubric: {
        versionId: V1,
        competencies: [{ id: competencyId, weightPercent: 100, levelNeeded: 3, type: 'mandatory' }],
      },
      evidence: await evidence.listEvidenceForCandidate(ctx, candidateId, JOB),
    }),
  );
const backed = async (candidateId: string) => (await assessed(candidateId)).backedScore;

/** The fake model rates every cited quote Strong at level 5 (expert) on one competency (LLM unless named). */
const expert = (quotes: [number, string][], competencyId = LLM) =>
  answer(
    competencyId,
    quotes.map(([source, quote]): [number, string, number] => [source, quote, 5]),
  ).replaceAll('"medium"', '"strong"');

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  // Two: a mapping that fails for good is recorded on its own connection while the delivery holds one (AIV-P1-165).
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  candidates = createCandidates(workspaces, () => NOW);
  evidence = // These suites record evidence without applications, so the job resolver is a fake naming the requested job.
    createEvidence(
      workspaces,
      audit,
      () => NOW,
      async (_ctx, _candidateId, jobId) => ({ jobId, ...(jobId === closedJob ? { stage: 'closed' } : {}) }),
    );
  assessment = createAssessment(
    workspaces,
    audit,
    createJobs(workspaces, audit, () => NOW),
    () => NOW,
  );
  const fake = fakeProvider();
  handlers = createEvidenceMappingHandlers({
    jobOpen: async () => true,
    applicationOf: async () => null,
    ai: createAiClient({
      provider: {
        ...fake,
        languageModel: (d) => {
          const model = fake.languageModel(d) as MockLanguageModelV4;
          return Object.assign(model, {
            doGenerate: async (options: Parameters<typeof model.doGenerate>[0]) => {
              const request = JSON.stringify(options.prompt);
              asked.push(request);
              const scripted = fakeProvider({
                completion: request.includes("You map a job candidate's evidence") ? ownLinks(request) : completion,
                fixtures: [
                  comparisonRefused
                    ? { when: 'Pairs to compare', status: 400, body: REFUSAL }
                    : { when: 'Pairs to compare', completion: comparison },
                ],
              }).languageModel(d) as MockLanguageModelV4;
              return scripted.doGenerate(options);
            },
          });
        },
      },
      budget: { spentToday: async () => ({ spent: 0, limit: 10_000_000 }), add: async () => {} },
      sleep: async () => {},
    }),
    approvedRubric: async (_tx, _workspaceId, jobId) => (jobId === JOB ? { id: V1, competencies } : null),
    applications: { jobsForCandidate: async () => [JOB], candidatesForJob: async () => [] },
    readPerson: readPersonAsSystem,
    scheduler: { schedule: async () => '1', cancel: async () => undefined },
    now: () => NOW,
  });
  const newWorkspace = async (name: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX }))
      .id;
  w1 = await newWorkspace('Demo hiring team');
  await seedJobRow(admin, w1, JOB);
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${LINA}, 'interviewer', 'active')`,
    ),
  );
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Corroboration and contradictions (AIV-P1-029)', () => {
  // SAFETY: mutation check: removed the authorize call from recordReferenceCall -> this test failed
  it('Scenario: Only recruiters can record reference calls', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.al.qahtani@example.com');
    await record(sara, 'document', 'Assistant', 'Led retrieval');
    completion = answer(LLM, [[1, 'Led retrieval']]);
    await mapNow(sara);
    const input = details(sara, (await linked(sara, LLM))[0]?.id ?? '');
    await expect(save(input)).resolves.toHaveProperty('sourceId');
    const before = await rows(w1, sql`select count(*)::int as n from evidence.source where kind = 'reference_call'`);
    await expect(as(LINA, w1, (ctx) => evidence.recordReferenceCall(ctx, input))).rejects.toThrow(ForbiddenError);
    expect(await rows(w1, sql`select count(*)::int as n from evidence.source where kind = 'reference_call'`)).toEqual(
      before,
    );
  });

  it('refuses a call date that is not a real day or is in the future, storing nothing', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.dates@example.com');
    for (const calledOn of ['2026-02-31', '2026-11-21', '11 Nov'])
      await expect(save({ ...details(sara, LLM), calledOn })).rejects.toThrow('Give the date of the call');
    expect(await rows(w1, sql`select id from evidence.source where candidate_id = ${sara}`)).toEqual([]);
  });

  it('corroborates only the nominated, confirmed item across remaps and never upgrades a CV claim', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.corroborated@example.com');
    const first = await record(sara, 'shipped_product', 'Release', 'Cut inference cost by 40%. Moved scoring to spot.');
    await record(sara, 'cv', 'CV', 'Gulf Arabic eval set');
    completion = answer(LLM, [
      [1, 'Cut inference cost by 40%'],
      [1, 'Moved scoring to spot'],
      [2, 'Gulf Arabic eval set'],
    ]);
    await mapNow(sara);
    const quotes = ['Cut inference cost by 40%', 'Moved scoring to spot', 'Gulf Arabic eval set'];
    expect(await linked(sara, LLM)).toHaveLength(3);
    const original = await quoting(sara, LLM, ...quotes);
    const input = details(sara, original[0]?.id ?? '');
    input.claims.push(
      { itemId: original[1]?.id ?? '', answer: 'could_not_say', notes: 'Did not see the change.' },
      { itemId: original[2]?.id ?? '', answer: 'confirmed', notes: 'Helped with the eval set.' },
    );
    await expect(
      save({ ...input, candidateId: await person('Omar Al Suwaidi', 'omar.claims@example.com') }),
    ).rejects.toMatchObject({ code: 'reference_claim' });
    await expect(save({ ...input, jobId: V1 })).rejects.toMatchObject({ code: 'reference_claim' });
    await save({ ...input, origin: 'back_channel' });
    await mapNow(sara);
    expect(await backed(sara)).toBe(0);
    const call = await save(input);
    const [source] = await rows(w1, sql`select label, check_method from evidence.source where id = ${call.sourceId}`);
    expect(source).toEqual({ label: 'Reference call, 11 Nov', check_method: 'Reference call (manager)' });
    const entries = await audit.listFor(w1, { type: 'evidence_source', id: call.sourceId });
    expect(entries).toMatchObject([
      {
        actor: { type: 'user', id: ALEX },
        action: 'reference.recorded',
        after: { candidateId: sara, jobId: JOB, calledRole: 'manager', origin: 'nominated', confirmedCount: 2 },
      },
    ]);
    expect(JSON.stringify(entries)).not.toContain('Observed the release.');
    await mapNow(sara);
    const now = await quoting(sara, LLM, ...quotes);
    expect(now.map((i) => i.provenance)).toEqual(['corroborated', 'claim', 'claim']);
    expect(now[0]?.sourceId).toBe(first.sourceId);
    expect(now[0]?.id).not.toBe(original[0]?.id);
    expect((await assessed(sara)).competencies[0]?.proven.itemIds).toEqual([now[0]?.id]);
    const views = await as(ALEX, w1, (ctx) => evidence.listReferences(ctx, sara, JOB));
    expect(views).toHaveLength(2);
    expect(views[0]).toMatchObject({
      sourceId: call.sourceId,
      calledRole: 'manager',
      overlapFrom: '2023-03',
      overlapTo: '2025-06',
      origin: 'nominated',
      claims: now.map((i, j) => ({ itemId: i.id, answer: input.claims[j]?.answer })),
    });
    expect(JSON.stringify(views)).not.toContain('Observed the release.');
    await save({
      ...details(sara, now[1]?.id ?? ''),
      claims: [{ itemId: now[1]?.id ?? '', answer: 'did_not_confirm', notes: 'No involvement.' }],
    });
    await mapNow(sara);
    expect((await quoting(sara, LLM, ...quotes)).map((i) => i.provenance)).toEqual(['corroborated', 'claim', 'claim']);
  });

  // SAFETY: mutation check: linked the claims of a back-channel reference too -> this test failed
  it('a structured reference backs the competencies of the claims a nominated referee confirmed, at level 2', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.links@example.com');
    await record(sara, 'document', 'Write-up', 'Led retrieval');
    completion = answer(LLM, [[1, 'Led retrieval', 4]]);
    await mapNow(sara);
    const input = details(sara, (await linked(sara, LLM))[0]?.id ?? '');
    const links = async (sourceId: string) =>
      rows(
        w1,
        sql`select l.competency_id, l.level from evidence.competency_link l
          join evidence.item i on i.id = l.item_id where i.source_id = ${sourceId}`,
      );
    const none = await save({
      ...input,
      claims: input.claims.map((c) => ({ ...c, answer: 'could_not_say' as const })),
    });
    expect(await links(none.sourceId)).toEqual([]);
    expect(await links((await save({ ...input, origin: 'back_channel' })).sourceId)).toEqual([]);
    const call = await save(input);
    expect(await links(call.sourceId)).toEqual([{ competency_id: LLM, level: 2 }]);
    await mapNow(sara);
    const items = await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, sara, JOB));
    expect(items.filter((i) => i.sourceId === call.sourceId)).toMatchObject([
      { provenance: 'submitted', strength: 'supporting', limit: expect.stringContaining("One person's account") },
    ]);
  });

  // SAFETY: mutation check: dropped `item.kind !== 'cv'` from referenceLinks -> this test failed
  it('a confirmed CV line stays one claim: the reference adds nothing, so it widens "up to" once (AIV-P1-285)', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.cvline@example.com');
    await record(sara, 'cv', 'CV', 'Built the retrieval service end to end');
    completion = JSON.stringify({
      links: [LLM, DISTRIBUTED].map((competencyId) => ({
        competencyId,
        strength: 'supporting',
        label: 'claim',
        level: 2,
        limit: 'A claim until a document or a second source supports it.',
        citations: [{ sourceId: 'S1', quote: 'Built the retrieval service' }],
      })),
      changes: [],
    });
    await mapNow(sara);
    const both = () =>
      as(ALEX, w1, async (ctx) =>
        assessment.assessCandidate(ctx, {
          candidateId: sara,
          jobId: JOB,
          rubric: {
            versionId: V1,
            competencies: [LLM, DISTRIBUTED].map((id) => ({
              id,
              weightPercent: 50,
              levelNeeded: 3,
              type: 'mandatory' as const,
            })),
          },
          evidence: await evidence.listEvidenceForCandidate(ctx, sara, JOB),
        }),
      );
    const before = (await both()).upperBound;
    const call = await save(details(sara, (await linked(sara, LLM))[0]?.id ?? ''));
    expect(
      await rows(
        w1,
        sql`select 1 from evidence.competency_link l join evidence.item i on i.id = l.item_id
          where i.source_id = ${call.sourceId}`,
      ),
    ).toEqual([]);
    expect((await both()).upperBound).toBe(before);
  });

  // SAFETY: mutation check: reference_detail_tenant_isolation USING (true) WITH CHECK (true) -> this test failed
  it('reference_detail is tenant isolated without the repository filter', async () => {
    expect((await readReferences(w1)).length).toBeGreaterThan(0);
    expect(await readReferences(w2)).toEqual([]);
  });

  it('a legacy call remains Supporting and a former blanket confirmation is audited on reassessment', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.legacy@example.com');
    await record(sara, 'document', 'Write-up', 'Designed the release');
    await reference(sara, 'Her manager saw the release.');
    completion = answer(LLM, [
      [1, 'Designed the release'],
      [2, 'saw the release'],
    ]);
    await mapNow(sara);
    expect((await linked(sara, LLM)).map((i) => i.provenance).toSorted()).toEqual(['claim', 'submitted']);
    // Reproduce a pre-#988 mapping from before the narrower guard existed.
    await admin.execute(
      sql`update evidence.item set provenance='corroborated' where workspace_id=${w1} and candidate_id=${sara} and mapping_id is not null`,
    );
    await admin.execute(sql`update evidence.mapping set digest=null where workspace_id=${w1} and candidate_id=${sara}`);
    expect(await backed(sara)).toBeGreaterThan(0);
    await mapNow(sara);
    expect(await backed(sara)).toBe(0);
    expect(
      await rows(
        w1,
        sql`select id from evidence.outbox where type='EvidenceMapped.v1' and payload->>'candidateId'=${sara} and payload->>'narrowedReferences'='true'`,
      ),
    ).toHaveLength(1);
  });

  // AIV-P1-275: what she sends in answer to a request never takes away what she had.
  // SAFETY: mutation check: returned sourceIds instead of heldBack(sourceIds, answers) in mapEvidence -> this test failed
  // (the reference call was withheld, so the shipped product was no longer corroborated)
  it('Scenario: An answer that disputes a reference call holds back only the answer; the corroboration it had stands', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.answer-disputes@example.com');
    const writeUp = await record(sara, 'shipped_product', 'Merchant help assistant', WRITE_UP, WRITE_UP);
    const call = await reference(sara, 'Her manager confirmed she led retrieval for a team of 12 engineers.');
    const answered = await record(
      sara,
      'portal_submission',
      'Sent for the evidence request',
      'I led retrieval for a team of 5 engineers.',
    );
    completion = answer(LLM, [
      [1, 'designed the refusal path'],
      [2, 'led retrieval for a team of 12 engineers'],
      [3, 'I led retrieval for a team of 5 engineers'],
    ]);
    await mapNow(sara);
    const [shipped] = await quoting(sara, LLM, 'designed the refusal path');
    await save(details(sara, shipped?.id ?? ''));
    await mapNow(sara);
    const items = await linked(sara, LLM);
    const of = (sourceId: string) => items.find((i) => i.sourceId === sourceId)?.provenance;
    // The answer disputes the reference: it is a claim that counts zero while the contradiction is open.
    expect(of(answered.sourceId)).toBe('claim');
    // The reference call still corroborates her shipped product, as it did before she answered.
    expect(of(writeUp.sourceId)).toBe('corroborated');
    expect(of(call.sourceId)).toBe('submitted');
    // The newest run's comparisons: each run stores its own.
    const comparisons = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, sara, JOB));
    expect(comparisons.filter((c) => c.outcome === 'contradiction')).toHaveLength(1);
  });

  it('Scenario: Two candidate-authored sources do not corroborate each other', async () => {
    const priya = await person('Priya Nair', 'priya.nair@example.com');
    await record(priya, 'document', 'Write-up', 'Built the merchant assistant retrieval layer.');
    await record(priya, 'portal_submission', 'Blog post', 'I built the retrieval layer of a merchant assistant.');
    completion = answer(LLM, [
      [1, 'Built the merchant assistant retrieval layer.'],
      [2, 'I built the retrieval layer of a merchant assistant.'],
    ]);
    await mapNow(priya);
    expect((await linked(priya, LLM)).map((i) => i.provenance)).toEqual(['claim', 'claim']);
  });

  it('Scenario: Near-duplicate sources count as one origin, even as a reference call', async () => {
    const omar = await person('Omar Al Suwaidi', 'omar.al.suwaidi@example.com');
    await record(omar, 'document', 'Merchant assistant write-up', WRITE_UP, WRITE_UP);
    // The same text, lightly edited, under another kind and title.
    await record(omar, 'portal_submission', 'Portal answer', COPIED, COPIED);
    const groups = await as(ALEX, w1, (ctx) => evidence.listOriginGroups(ctx, omar));
    expect(groups).toHaveLength(1);
    completion = answer(LLM, [
      [1, 'designed the refusal path'],
      [2, 'designed the refusal path'],
    ]);
    await mapNow(omar);
    expect((await linked(omar, LLM)).map((i) => i.provenance)).toEqual(['claim', 'claim']);

    // Reference notes copied from the write-up are the same origin too, so they confirm nothing. The two unchanged
    // sources keep their links (AIV-P1-260): only the reference call is sent, as S1.
    const target = (await linked(omar, LLM))[0]?.id ?? '';
    await save({
      ...details(omar, target),
      claims: [{ itemId: target, answer: 'confirmed', notes: COPIED.slice(0, 2000) }],
    });
    await reference(omar, COPIED);
    completion = answer(LLM, [[1, 'designed the refusal path']]);
    await mapNow(omar);
    expect((await linked(omar, LLM)).map((i) => i.provenance).toSorted()).toEqual(['claim', 'claim', 'submitted']);
  });

  it('Scenario Outline: a merged pull request corroborates only when someone else merged it into a repository the candidate does not own', async () => {
    const arjun = await person('Arjun Menon', 'arjun.menon@example.com');
    const writeUp = await record(arjun, 'document', 'Queue library write-up', 'Rewrote the queue library retry path.');
    // AIV-P1-026's records: his supplied login on a read, and an upstream pull request merged by maintainer-b.
    const pullSource = await as(ALEX, w1, async (ctx) => {
      const { sourceId } = await evidence.requestRepositoryRead(ctx, {
        candidateId: arjun,
        url: 'https://github.com/arjun-menon-example/notes',
        githubLogin: 'arjun-menon-example',
        emails: [],
        synthetic: true,
      });
      await provenAccount(ctx.tx, w1, arjun, sourceId, 'arjun-menon-example', JOB, ALEX, NOW);
      const [row] = await ctx.tx.execute<{ source: string; item: string }>(sql`with s as (
          insert into evidence.source (id, workspace_id, candidate_id, kind, label, url, captured_at, checked_at,
            check_method, synthetic, created_at)
          values (gen_random_uuid(), ${w1}, ${arjun}, 'repository', 'queue', 'https://github.com/queue-org/queue',
            ${NOW.toISOString()}, ${NOW.toISOString()}, 'Merged pull request', true, ${NOW.toISOString()}) returning id),
        i as (insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, excerpt_span, provenance,
            strength, limit_statement, synthetic, created_at)
          select gen_random_uuid(), ${w1}, s.id, ${arjun}, 'Pull request #12 to queue-org/queue, merged by maintainer-b',
            'queue-org/queue#12', 'submitted', 'supporting', 'Shows that a pull request was merged.', true,
            ${new Date(NOW.getTime() + 60_000).toISOString()} from s returning id, source_id)
        select source_id as source, id as item from i`);
      if (!row) throw new Error('no pull request source');
      await ctx.tx.execute(sql`insert into evidence.merged_pull_request (workspace_id, item_id, candidate_id,
          repository, number, merged_at, merged_by, self_merged,author_login)
        values (${w1}, ${row.item}, ${arjun}, 'queue-org/queue', 12, ${NOW.toISOString()}, 'maintainer-b', false,'arjun-menon-example')`);
      return row.source;
    });
    completion = answer(DISTRIBUTED, [
      [1, 'Rewrote the queue library retry path.'],
      [2, 'Pull request #12 to queue-org/queue'],
    ]);
    await mapNow(arjun);
    const items = await linked(arjun, DISTRIBUTED);
    expect(items.map((i) => [i.sourceId, i.provenance])).toEqual(
      expect.arrayContaining([
        [writeUp.sourceId, 'corroborated'],
        [pullSource, 'corroborated'],
      ]),
    );
    expect(items).toHaveLength(2);

    // Self-merged: candidate-controlled evidence; the write-up alone is a claim (AIV-P1-087).
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.merged_pull_request set merged_by = 'arjun-menon-example', self_merged = true
        where candidate_id = ${arjun}`),
    );
    await mapNow(arjun);
    expect((await linked(arjun, DISTRIBUTED)).map((i) => i.provenance).toSorted()).toEqual(['claim', 'submitted']);
  });

  describe('a pre-check contradiction', () => {
    let daniel: string;
    let contradictionId: string;

    // SAFETY: mutation check: stored a withheld link as its withholding settled it, not as it settles once resolved -> this test failed
    it('Scenario: Conflicting numbers are flagged with both excerpts cited, and the backed score leaves them out', async () => {
      daniel = await person('Daniel Novak', 'daniel.novak@example.com');
      await record(daniel, 'document', 'Support assistant write-up', 'Raised 71% → 88% answer accuracy.');
      // A reference call: a write-up beside an interview note alone would back nothing either way (AIV-P1-087).
      await record(daniel, 'reference_call', 'Reference call', 'Her manager said answer accuracy was 80%.');
      completion = answer(ACCURACY, [
        [1, 'Raised 71% → 88% answer accuracy.', 4],
        [2, 'answer accuracy was 80%', 4],
      ]);
      await mapNow(daniel);
      const [writeUp] = await quoting(daniel, ACCURACY, 'Raised 71%');
      await save(details(daniel, writeUp?.id ?? ''));
      // Events by type: rows share one occurred_at, so their order is not meaningful.
      const outbox = async () =>
        Object.fromEntries(
          (await rows(w1, sql`select type, count(*)::int as n from evidence.outbox group by type`)).map((r) => [
            r['type'],
            r['n'],
          ]),
        );
      const before = await outbox();
      await mapNow(daniel);
      // Nothing moves a stage, rejects or contacts: the run's only event is EvidenceMapped.v1 for the assessment.
      const mapped = { ...before, 'EvidenceMapped.v1': (before['EvidenceMapped.v1'] ?? 0) + 1 };
      expect(await outbox()).toEqual(mapped);

      const items = await linked(daniel, ACCURACY);
      expect(items.map((i) => i.provenance)).toEqual(['contradictory', 'contradictory']);
      const comparisons = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, daniel, JOB));
      expect(comparisons).toMatchObject([{ competencyId: ACCURACY, outcome: 'contradiction', resolvedAt: null }]);
      const [contradiction] = comparisons;
      // Both excerpts are cited, by item id.
      expect([contradiction?.itemId, contradiction?.otherItemId].toSorted()).toEqual(items.map((i) => i.id).toSorted());
      contradictionId = contradiction?.id ?? '';

      const score = async () =>
        (
          await as(ALEX, w1, async (ctx) =>
            assessment.assessCandidate(ctx, {
              candidateId: daniel,
              jobId: JOB,
              rubric: {
                versionId: V1,
                competencies: [{ id: ACCURACY, weightPercent: 100, levelNeeded: 3, type: 'mandatory' }],
              },
              evidence: await evidence.listEvidenceForCandidate(ctx, daniel, JOB),
            }),
          )
        ).backedScore;
      expect(await score()).toBe(0);

      await expect(
        as(LINA, w1, (ctx) =>
          evidence.resolveContradiction(ctx, contradictionId, { note: 'x', limit: 'y', standingItemId: null }),
        ),
      ).rejects.toThrow(ForbiddenError);

      await as(ALEX, w1, (ctx) =>
        evidence.resolveContradiction(ctx, contradictionId, {
          note: 'Reference confirmed scale only roughly',
          limit: 'The user count comes from her own write-up; the reference confirmed the scale only roughly.',
          standingItemId: null,
        }),
      );
      expect(await score()).toBeGreaterThan(0);
      // The resolution writes one event, for the assessment, and nothing that moves a stage (AIV-P1-098).
      expect(await outbox()).toEqual({ ...mapped, 'ContradictionResolved.v1': 1 });
      const [event] = await rows(w1, sql`select payload from evidence.outbox where type = 'ContradictionResolved.v1'`);
      expect(event?.['payload']).toEqual({
        candidateId: daniel,
        jobId: JOB,
        rubricVersionId: V1,
        comparisonId: contradictionId,
      });
    });

    it('Scenario: Resolving a contradiction is logged with my name, the time and the note, and the limit reads it', async () => {
      expect(await audit.listFor(w1, { type: 'comparison', id: contradictionId })).toMatchObject([
        {
          action: 'evidence.contradiction_resolved',
          actor: { type: 'user', id: ALEX },
          occurredAt: expect.any(Date),
          note: 'Reference confirmed scale only roughly',
        },
      ]);
      const items = await linked(daniel, ACCURACY);
      expect(items.map((i) => [i.provenance, i.limit]).toSorted()).toEqual([
        ['corroborated', 'The user count comes from her own write-up; the reference confirmed the scale only roughly.'],
        ['submitted', 'The user count comes from her own write-up; the reference confirmed the scale only roughly.'],
      ]);
    });

    it('a re-map keeps the resolution while the same two excerpts contradict', async () => {
      await mapNow(daniel);
      const comparisons = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, daniel, JOB));
      expect(comparisons).toHaveLength(1);
      expect(comparisons[0]?.id).not.toBe(contradictionId);
      expect(comparisons[0]).toMatchObject({
        resolvedBy: ALEX,
        resolutionNote: 'Reference confirmed scale only roughly',
      });
      expect((await linked(daniel, ACCURACY)).map((i) => i.provenance).toSorted()).toEqual([
        'corroborated',
        'submitted',
      ]);
    });

    it('refuses an empty note and an unknown id', async () => {
      await expect(
        as(ALEX, w1, (ctx) =>
          evidence.resolveContradiction(ctx, contradictionId, { note: ' ', limit: 'y', standingItemId: null }),
        ),
      ).rejects.toThrow('Write a note');
      await expect(
        as(ALEX, w1, (ctx) =>
          evidence.resolveContradiction(ctx, '0190d4a2-0000-7000-8000-00000000dead', {
            note: 'n',
            limit: 'l',
            standingItemId: null,
          }),
        ),
      ).rejects.toThrow('No such contradiction');
    });

    // SAFETY: mutation check: stored no standing source on the resolution -> this test failed
    it('Scenario: Resolving a contradiction is a recorded decision: the source that stands counts, the other stays "Contradictory" (AIV-P2-063)', async () => {
      const [current] = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, daniel, JOB));
      const id = current?.id ?? '';
      const [first] = await linked(daniel, ACCURACY);
      const standing = first?.id ?? '';
      const resolve = (standingItemId: string | null) =>
        as(ALEX, w1, (ctx) =>
          evidence.resolveContradiction(ctx, id, {
            note: 'The write-up links the dashboard behind the count',
            limit: 'The reference did not see the dashboard.',
            standingItemId,
          }),
        );
      await expect(resolve('0190d4a2-0000-7000-8000-00000000dead')).rejects.toThrow(
        'Choose one of the two sources, or both',
      );
      const remaps = async () =>
        (
          await rows(w1, sql`select count(*)::int as n from evidence.outbox where type = 'EvidenceMappingRequested.v1'`)
        )[0]?.['n'];
      const remapsBefore = await remaps();
      await resolve(standing);
      const setAside = async () =>
        (await linked(daniel, ACCURACY)).filter((i) => i.provenance === 'contradictory').map((i) => i.sourceId);
      const [otherSource] = (await linked(daniel, ACCURACY)).filter((i) => i.id !== standing).map((i) => i.sourceId);
      expect(await setAside()).toEqual([otherSource]);
      expect((await audit.listFor(w1, { type: 'comparison', id })).at(-1)).toMatchObject({
        action: 'evidence.contradiction_resolved',
        actor: { type: 'user', id: ALEX },
        note: 'The write-up links the dashboard behind the count',
        after: { resolved: true, standingItemId: standing },
      });
      // The set-aside source no longer vouches for anything: the evidence is mapped again without it.
      expect(await remaps()).toBe((remapsBefore as number) + 1);
      // The re-map keeps which source stands (by source: its items are new).
      await mapNow(daniel);
      expect(await setAside()).toEqual([otherSource]);
      // Both stand again, as before.
      const [remapped] = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, daniel, JOB));
      await as(ALEX, w1, (ctx) =>
        evidence.resolveContradiction(ctx, remapped?.id ?? '', {
          note: 'Both hold',
          limit: 'The reference confirmed the scale only roughly.',
          standingItemId: null,
        }),
      );
      expect(await remaps()).toBe((remapsBefore as number) + 2);
      await mapNow(daniel);
      expect((await linked(daniel, ACCURACY)).map((i) => i.provenance).toSorted()).toEqual([
        'corroborated',
        'submitted',
      ]);
    });

    // SAFETY: mutation check: set the evidence.comparison tenant policy to USING (true) -> this test failed
    it('row-level security hides comparisons from another workspace with no repository filter', async () => {
      expect((await count(w1))[0]?.['n']).toBeGreaterThan(0);
      expect(await count(w2)).toEqual([{ n: 0 }]);
      await expect(
        as(ALEX, w2, (ctx) =>
          evidence.resolveContradiction(ctx, contradictionId, { note: 'n', limit: 'l', standingItemId: null }),
        ),
      ).rejects.toThrow('No such contradiction');
    });

    // SAFETY: mutation check: dropped the job resource from authorize in listComparisons -> this test failed
    it('an interviewer lists comparisons only for a job they are granted', async () => {
      await expect(as(LINA, w1, (ctx) => evidence.listComparisons(ctx, daniel, JOB))).rejects.toThrow(ForbiddenError);
      await withWorkspace(app, w1, (tx) =>
        tx.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
          values (gen_random_uuid(), ${w1}, ${LINA}, ${JOB}, ${ALEX})`),
      );
      expect(await as(LINA, w1, (ctx) => evidence.listComparisons(ctx, daniel, JOB))).toHaveLength(1);
    });
  });

  describe('an AI contradiction (AIV-P1-078)', () => {
    let sara: string;
    let contradictionId: string;

    it('Scenario: Worded numbers are judged by the model: "Contradictory", both excerpts cited, out of the backed score', async () => {
      sara = await person('Sara Al Qahtani', 'sara.worded@example.com');
      await record(
        sara,
        'document',
        'Merchant assistant write-up',
        'About 9,000 merchants use the assistant every week.',
      );
      await reference(sara, 'A few hundred merchants used it while I managed her.');
      completion = answer(LLM, [
        [1, 'About 9,000 merchants use the assistant', 4],
        [2, 'A few hundred merchants used it', 4],
      ]);
      comparison = flag('About 9,000 merchants', 'A few hundred merchants');
      await mapNow(sara);
      const [writeUp] = await quoting(sara, LLM, 'About 9,000 merchants');
      await save(details(sara, writeUp?.id ?? ''));
      const events = async () => (await rows(w1, sql`select count(*)::int as n from evidence.outbox`))[0]?.['n'];
      const before = await events();
      await mapNow(sara);
      // Only EvidenceMapped.v1: nothing moves a stage, rejects or contacts anyone.
      expect(await events()).toBe(Number(before) + 1);

      const items = await linked(sara, LLM);
      expect(items.map((i) => i.provenance)).toEqual(['contradictory', 'contradictory']);
      const comparisons = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, sara, JOB));
      expect(comparisons).toMatchObject([
        { competencyId: LLM, outcome: 'contradiction', method: 'ai', resolvedAt: null },
      ]);
      const [contradiction] = comparisons;
      expect([contradiction?.itemId, contradiction?.otherItemId].toSorted()).toEqual(items.map((i) => i.id).toSorted());
      contradictionId = contradiction?.id ?? '';
      expect(await backed(sara)).toBe(0);
    });

    it('stays open on a re-map whose answer leaves it out: only a person ends it', async () => {
      comparison = '{"contradictions":[]}';
      await mapNow(sara);
      expect(await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, sara, JOB))).toMatchObject([
        { outcome: 'contradiction', method: 'ai', resolvedAt: null },
      ]);
      expect((await linked(sara, LLM)).map((i) => i.provenance)).toEqual(['contradictory', 'contradictory']);
      contradictionId = (await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, sara, JOB)))[0]?.id ?? '';
    });

    // AIV-P2-063. SAFETY: mutation check: removed assertJobOpen from resolveContradiction -> this test failed (resolved, and audited)
    it('a contradiction on a closed job is not resolved: its scores are final, and nothing is written or audited', async () => {
      closedJob = JOB;
      const resolving = as(ALEX, w1, (ctx) =>
        evidence.resolveContradiction(ctx, contradictionId, {
          note: 'Checked',
          limit: 'A limit.',
          standingItemId: null,
        }),
      );
      await expect(resolving).rejects.toBeInstanceOf(JobClosedError);
      closedJob = null;
      expect(await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, sara, JOB))).toMatchObject([
        { resolvedAt: null },
      ]);
      expect(await audit.listFor(w1, { type: 'comparison', id: contradictionId })).toEqual([]);
    });

    it('Scenario: An AI contradiction is resolved like any other', async () => {
      const events = async () => (await rows(w1, sql`select count(*)::int as n from evidence.outbox`))[0]?.['n'];
      const before = await events();
      await as(ALEX, w1, (ctx) =>
        evidence.resolveContradiction(ctx, contradictionId, {
          note: 'Reference confirmed scale only roughly',
          limit: 'The merchant count is her own; the reference confirmed the scale only roughly.',
          standingItemId: null,
        }),
      );
      expect(await audit.listFor(w1, { type: 'comparison', id: contradictionId })).toMatchObject([
        {
          action: 'evidence.contradiction_resolved',
          actor: { type: 'user', id: ALEX },
          occurredAt: expect.any(Date),
          note: 'Reference confirmed scale only roughly',
        },
      ]);
      expect(await events()).toBe(Number(before) + 1);
      expect(await backed(sara)).toBeGreaterThan(0);
    });

    // SAFETY: mutation check: compareExcerpts (composition) flagged every pair of a rejected answer -> this test failed
    it('Scenario: An answer citing an excerpt that does not exist is rejected and no contradiction is stored', async () => {
      const yousef = await person('Youssef Aziz', 'youssef.aziz@example.com');
      await record(
        yousef,
        'document',
        'Merchant assistant write-up',
        'About 9,000 merchants use the assistant every week.',
      );
      await reference(yousef, 'A few hundred merchants used it while I managed him.');
      completion = answer(LLM, [
        [1, 'About 9,000 merchants use the assistant'],
        [2, 'A few hundred merchants used it'],
      ]);
      comparison = flag('About 9,000 merchants', 'A few hundred merchants').replace('"S2"', '"S3"');
      await mapNow(yousef);
      expect(await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, yousef, JOB))).toEqual([]);
      expect((await linked(yousef, LLM)).map((i) => i.provenance)).not.toContain('contradictory');
      comparison = '{"contradictions":[]}';
    });
  });
});

describe('Feature: A comparison the content filter refuses (AIV-P1-136)', () => {
  // SAFETY: mutation check: removed ContentFiltered from compareExcerpts' catch -> this test failed (the mapping threw)
  it('stores no contradiction and the mapping still completes', async () => {
    const huda = await person('Huda Al Mansoori', 'huda.refused@example.com');
    await record(
      huda,
      'document',
      'Merchant assistant write-up',
      'About 9,000 merchants use the assistant every week.',
    );
    await reference(huda, 'A few hundred merchants used it while I managed her.');
    completion = answer(LLM, [
      [1, 'About 9,000 merchants use the assistant', 4],
      [2, 'A few hundred merchants used it', 4],
    ]);
    comparisonRefused = true;
    try {
      await mapNow(huda);
    } finally {
      comparisonRefused = false;
    }
    expect(await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, huda, JOB))).toEqual([]);
    expect((await linked(huda, LLM)).map((i) => i.provenance)).not.toContain('contradictory');
  });
});

describe("Feature: Candidate-written sources cannot be proven on the model's word (AIV-P1-087)", () => {
  const COVER = 'I am an expert in production LLM systems and shipped a merchant assistant.';

  it('Scenario: A candidate-written source alone is a claim: a cover letter scores zero backed', async () => {
    const maria = await person('Maria Santos', 'maria.cover@example.com');
    await record(maria, 'document', 'Cover letter', COVER);
    completion = expert([[1, 'I am an expert in production LLM systems']]);
    await mapNow(maria);
    const items = await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, maria, JOB));
    const cited = items.filter((i) => i.competencies.some((c) => c.competencyId === LLM));
    expect(cited.map((i) => [i.provenance, i.strength, i.limit, i.competencies[0]?.level])).toEqual([
      [
        'claim',
        'supporting',
        "The candidate's own account: a claim until a second, independent source supports it.",
        4,
      ],
    ]);
    const result = await assessed(maria);
    // Zero backed; the claim widens only "up to M if claims hold" (level 4 where the job needs 3, at 100% weight).
    expect([result.backedScore, result.upperBound]).toEqual([0, 100]);
  });

  // SAFETY: mutation check: settleProvenance left an answer link "submitted" instead of a claim -> this test failed (the link was stored "submitted")
  it('Scenario: An answer link cites Authorship unclear and counts zero (AIV-P1-500)', async () => {
    const tarek = await person('Tarek Mansour', 'tarek.answer-link@example.com');
    const url = 'https://work.credalent.example/tarek/migration-write-up';
    await record(tarek, 'portal_submission', 'Sent for the evidence request', COVER, undefined, url);
    completion = expert([[1, 'I am an expert in production LLM systems']]);
    await mapNow(tarek);
    expect((await linked(tarek, LLM)).map((i) => [i.provenance, i.limit])).toEqual([
      ['claim', expect.stringMatching(/^Authorship unclear/)],
    ]);
    const result = await assessed(tarek);
    expect([result.backedScore, result.upperBound]).toEqual([0, 100]);
  });

  it('Scenario: A second independent source can still raise strength: a document and a repository, citing both', async () => {
    const priya = await person('Priya Nair', 'priya.second@example.com');
    const letter = await record(priya, 'document', 'Cover letter', COVER);
    // Her commits in a repository someone else owns, read with her login: 90 of 100 commits are hers. One under her
    // own login would be her own account, never a second origin (AIV-P1-183).
    const priyaRepo = await as(ALEX, w1, async (ctx) => {
      const { sourceId } = await evidence.requestRepositoryRead(ctx, {
        candidateId: priya,
        url: 'https://github.com/merchant-credalent-example/merchant-assistant',
        githubLogin: 'priya-credalent-example',
        emails: [],
        synthetic: true,
      });
      await ctx.tx.execute(sql`update evidence.repository_read set status = 'read', total_commits = 100,
        authored_commits = 90, login_matched=true, generated_only_commits = 0, generated_checked = 90, commits_truncated = false,
        files_inspected = 40 where source_id = ${sourceId}`);
      await ctx.tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt,
        provenance, strength, limit_statement, synthetic, created_at) values (gen_random_uuid(), ${w1}, ${sourceId},
        ${priya}, 'authored 90 of 100 commits', 'submitted', 'medium', 'Measured from the commit history.', true,
        ${new Date(NOW.getTime() + 60_000).toISOString()})`);
      return sourceId;
    });
    // Distributed systems: no skill signal to grade, so the repository link is not held to a grade (AIV-P1-072).
    completion = expert(
      [
        [1, 'shipped a merchant assistant'],
        [2, 'authored 90 of 100 commits'],
      ],
      DISTRIBUTED,
    );
    await mapNow(priya);
    const typed = (await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, priya, JOB))).filter((i) =>
      i.competencies.some((c) => c.competencyId === DISTRIBUTED),
    );
    expect(typed.find((i) => i.sourceId === letter.sourceId)?.provenance).toBe('claim');
    expect(typed.find((i) => i.sourceId === priyaRepo)).toMatchObject({
      strength: 'medium',
      limit: 'Authorship unclear: GitHub account not proven.',
    });
    await withWorkspace(app, w1, (tx) =>
      provenAccount(tx, w1, priya, priyaRepo, 'priya-credalent-example', JOB, ALEX, NOW),
    );
    await mapNow(priya);
    const items = await linked(priya, DISTRIBUTED);
    expect(items.map((i) => i.provenance)).toEqual(['corroborated', 'corroborated']);
    expect(items.map((i) => i.sourceId)).toContain(letter.sourceId);
    const [shown] = (await assessed(priya, DISTRIBUTED)).competencies;
    expect(shown?.proven.itemIds.toSorted()).toEqual(items.map((i) => i.id).toSorted());
  });

  // SAFETY: mutation check: settled a withheld link with nothing withheld (every open contradiction treated as resolved) -> this test failed
  it('resolving one contradiction never lets a source still in another open contradiction vouch', async () => {
    const hessa = await person('Hessa Al Mazrouei', 'hessa.two.contradictions@example.com');
    const write = await record(hessa, 'document', 'Team write-up', 'Led 12 engineers on the retrieval team.');
    await record(hessa, 'portal_submission', 'Portal answer', 'Led 5 engineers on the retrieval team.');
    await record(hessa, 'reference_call', 'Reference call', 'Her manager said answer accuracy was 80%.');
    await record(hessa, 'document', 'Accuracy write-up', 'Raised answer accuracy to 88%.');
    completion = answer(LLM, [
      [1, 'Led 12 engineers on the retrieval team.'],
      [2, 'Led 5 engineers on the retrieval team.'],
      [3, 'answer accuracy was 80%'],
      [4, 'Raised answer accuracy to 88%.'],
    ]);
    comparison = '{"contradictions":[]}';
    await mapNow(hessa);
    const comparisons = await as(ALEX, w1, (ctx) => evidence.listComparisons(ctx, hessa, JOB));
    expect(comparisons.filter((c) => c.outcome === 'contradiction')).toHaveLength(2);
    const items = await linked(hessa, LLM);
    const writeItem = items.find((i) => i.sourceId === write.sourceId)?.id;
    const teamPair = comparisons.find((c) => c.itemId === writeItem || c.otherItemId === writeItem);
    // Only the head-count contradiction is resolved; the reference call still contradicts the accuracy write-up.
    await as(ALEX, w1, (ctx) =>
      evidence.resolveContradiction(ctx, teamPair?.id ?? '', {
        note: 'The team grew from 5 to 12',
        limit: 'Head count from her own accounts only.',
        standingItemId: null,
      }),
    );
    expect((await linked(hessa, LLM)).find((i) => i.sourceId === write.sourceId)?.provenance).toBe('claim');
    expect(await backed(hessa)).toBe(0);
  });
});

describe('Feature: Candidate names and contact details never reach the model (AIV-P1-080)', () => {
  it('Scenario: mapping and comparison send placeholders; stored excerpts never hold the name, logs hold neither', async () => {
    const sara = await person('Sara Al Qahtani', 'sara.identifiers@example.com');
    const writeUp =
      "Sara's merchant assistant serves about 9,000 merchants; Al Qahtani wrote the scorer. Call +44 7700 900123.";
    await record(sara, 'document', 'Merchant assistant write-up', writeUp);
    await reference(sara, 'A few hundred merchants used it while I managed Sara (referee: omar@example.com).');
    // The model quotes and writes what it saw; the limit it writes carries the placeholder.
    completion = answer(LLM, [
      [1, '[CANDIDATE] merchant assistant serves about 9,000 merchants', 4],
      [2, 'A few hundred merchants used it', 4],
    ]).replaceAll('Shows the work described', '[CANDIDATE] shows the work described');
    comparison = '{"contradictions":[]}';
    asked.length = 0;
    const logs = [vi.spyOn(log, 'info'), vi.spyOn(log, 'warn'), vi.spyOn(log, 'error')];
    await mapNow(sara);
    const logged = JSON.stringify(logs.flatMap((spy) => spy.mock.calls));
    for (const spy of logs) spy.mockRestore();

    // One mapping request per source (AIV-P1-549), then the comparison.
    const [document, call, compare] = requests();
    expect(requests()).toHaveLength(3);
    expect(document).toContain(
      '[CANDIDATE] merchant assistant serves about 9,000 merchants; [CANDIDATE] wrote the scorer. Call [PHONE_1].',
    );
    expect(call).toContain('A few hundred merchants used it while I managed [CANDIDATE] (referee: [EMAIL_1]).');
    expect(compare).toContain('merchant assistant serves about 9,000 merchants');
    expect(requests().join(' ')).not.toMatch(/sara|qahtani|900123|omar@/i);
    expect(logged).not.toMatch(/sara|qahtani|900123|omar@|\[CANDIDATE\]/i);

    // Excerpts are the stored text without the name (AIV-P2-080); model text shown to a recruiter has the name put back.
    const items = await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, sara, JOB));
    const cited = items.filter((i) => i.competencies.some((c) => c.competencyId === LLM));
    expect(cited.map((i) => i.excerpt)).toContain('merchant assistant serves about 9,000 merchants');
    expect(cited.map((i) => i.excerpt).join(' ')).not.toMatch(/sara|qahtani|900123/i);
    expect(cited.map((i) => i.limit)).toContain('Sara Al Qahtani shows the work described, not its scale.');
    expect(JSON.stringify(cited)).not.toMatch(/\[(?:CANDIDATE|EMAIL_\d|PHONE_\d)\]/);
  });
});

// AIV-P1-183: repositories read through the worker job `evidence.repository.read` from GitHub's REST API recorded as
// msw fixtures on a synthetic host, then mapped: her own account never confirms itself.
const ghCommit = (sha: string, login: string) => ({
  sha,
  commit: {
    author: { name: 'Synthetic', email: 'someone@example.com', date: '2026-10-01T10:00:00Z' },
    committer: { name: 'GitHub', email: 'noreply@github.com', date: '2026-10-01T10:00:00Z' },
    message: 'Add the checkout suite',
  },
  author: { login, id: 1, type: 'User' },
  parents: [],
});

describe("Feature: The candidate's own repositories never corroborate each other (AIV-P1-183)", () => {
  const API = 'https://api.github.credalent.example';
  const github = setupServer(
    http.post(`${API}/app/installations/:id/access_tokens`, () =>
      HttpResponse.json({ token: 'ghs_synthetic_test_token', expires_at: '2026-11-20T10:00:00Z' }, { status: 201 }),
    ),
    http.get(`${API}/repos/:owner/:repo`, ({ params }) =>
      HttpResponse.json({
        full_name: `${String(params['owner'])}/${String(params['repo'])}`,
        owner: { login: params['owner'] },
        private: false,
        fork: false,
        default_branch: 'main',
        pushed_at: '2026-11-11T10:00:00Z',
      }),
    ),
    http.get(`${API}/repos/:owner/:repo/languages`, () => HttpResponse.json({ TypeScript: 9_000 })),
    http.get(`${API}/repos/:owner/:repo/git/trees/:ref`, () =>
      HttpResponse.json({ truncated: false, tree: [{ path: 'README.md', type: 'blob', size: 20 }] }),
    ),
    http.get(`${API}/repos/:owner/:repo/contents/*`, () =>
      HttpResponse.json({ type: 'file', encoding: 'base64', content: Buffer.from('A test suite.').toString('base64') }),
    ),
    http.get(`${API}/repos/:owner/:repo/commits`, ({ params }) =>
      HttpResponse.json(
        Array.from({ length: 8 }, (_, i) =>
          ghCommit(`${String(params['repo'])}-${i}`.padEnd(40, '0'), String(params['owner'])),
        ),
      ),
    ),
    http.get(`${API}/repos/:owner/:repo/commits/:sha`, ({ params }) =>
      HttpResponse.json({
        ...ghCommit(String(params['sha']), String(params['owner'])),
        files: [{ filename: 'tests/a.spec.ts' }],
      }),
    ),
    http.get(`${API}/search/issues`, () => HttpResponse.json({ total_count: 0, incomplete_results: false, items: [] })),
  );
  let readHandler: Handler<unknown>;

  /** Requests a read of each repository, runs `evidence.repository.read` on it, and returns the source ids in order. */
  const readAll = async (
    candidateId: string,
    login: string | null,
    urls: string[],
    via?: 'cv_profile',
    emails: string[] = [],
  ) => {
    const ids: string[] = [];
    for (const url of urls) {
      const { sourceId } = await as(ALEX, w1, (ctx) =>
        evidence.requestRepositoryRead(ctx, {
          candidateId,
          url,
          githubLogin: login,
          emails,
          synthetic: true,
          ...(via && { via }),
        }),
      );
      const envelope = newEnvelope(RepositoryReadRequestedV1, {
        workspaceId: w1,
        payload: { candidateId, sourceId },
        occurredAt: NOW,
      });
      await withWorkspace(app, w1, (tx) => handleIn(readHandler, tx, envelope.payload, envelope));
      ids.push(sourceId);
    }
    return ids;
  };
  const AUTHORED = 'authored 8 of 8 commits';
  const bothLinked = () =>
    answer(DISTRIBUTED, [
      [1, AUTHORED],
      [2, AUTHORED],
    ]);

  beforeAll(() => {
    // A throwaway key made per run: the token endpoint is msw, so nothing real is ever signed (AGENTS.md 1.11).
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    readHandler = createRepositoryReadHandler({
      github: {
        appId: '1000001',
        installationId: '2000002',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        apiUrl: API,
      },
      scheduler: { schedule: async () => '1', cancel: async () => undefined },
      now: () => NOW,
      approvedRubric: async () => null,
      rubricGuides: async () => new Map(),
      jobsForCandidate: async () => [],
    }) as Handler<unknown>;
    // Only once Testcontainers is up: msw patches Node's HTTP stack, which its Docker API calls go through.
    github.listen({ onUnhandledFrame: failUnmocked(API) });
  });
  afterAll(() => github.close());

  it("Scenario: Two repositories from the CV's GitHub profile are not independent, and a re-map after the change says so", async () => {
    const maria = await person('Maria Santos', 'maria.profile@example.com');
    const ids = await readAll(
      maria,
      null,
      [
        'https://github.com/maria-credalent-example/rag-notebook',
        'https://github.com/maria-credalent-example/qa-suite',
      ],
      'cv_profile',
    );
    // Even a historical read without profile provenance cannot independently corroborate on a typed login.
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.repository_read set via = null where candidate_id = ${maria}`),
    );
    completion = bothLinked();
    await mapNow(maria);
    expect((await linked(maria, DISTRIBUTED)).map((i) => i.provenance)).toEqual(['submitted', 'submitted']);

    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.repository_read set via = 'cv_profile' where candidate_id = ${maria}`),
    );
    await mapNow(maria);
    const items = await linked(maria, DISTRIBUTED);
    // "Sent by the candidate", not "Confirmed by a second source".
    expect(items.map((i) => [i.sourceId, i.provenance]).toSorted()).toEqual(
      ids.map((id) => [id, 'submitted']).toSorted(),
    );
    // A profile link is not proof of account control.
    const reads = (await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, maria, JOB))).filter(
      (i) => ids.includes(i.sourceId) && i.competencies.length === 0,
    );
    expect(reads).toHaveLength(2);
    for (const { limit } of reads) expect(limit).toMatch(/^Authorship unclear: GitHub account not proven\. /);
  });

  it('Scenario: Two repositories under the login she supplied are not independent', async () => {
    const hessa = await person('Hessa Al Mazrouei', 'hessa.own.repositories@example.com');
    await readAll(hessa, 'hessa-credalent-example', [
      'https://github.com/hessa-credalent-example/checkout-e2e',
      'https://github.com/hessa-credalent-example/load-suite',
    ]);
    completion = bothLinked();
    await mapNow(hessa);
    expect((await linked(hessa, DISTRIBUTED)).map((i) => i.provenance)).toEqual(['submitted', 'submitted']);
  });

  it('Scenario: A reference call still corroborates a "cv_profile" repository', async () => {
    const huda = await person('Huda Al Mansoori', 'huda.profile.reference@example.com');
    await readAll(huda, null, ['https://github.com/huda-credalent-example/form-parser'], 'cv_profile');
    await reference(huda, 'Her manager confirmed she wrote the form parser test suite.');
    completion = answer(DISTRIBUTED, [
      [1, AUTHORED],
      [2, 'she wrote the form parser test suite'],
    ]);
    await mapNow(huda);
    const [repository] = await quoting(huda, DISTRIBUTED, AUTHORED);
    await save(details(huda, repository?.id ?? ''));
    await mapNow(huda);
    expect((await linked(huda, DISTRIBUTED)).map((i) => i.provenance).toSorted()).toEqual([
      'corroborated',
      'submitted',
    ]);
  });

  // SAFETY: mutation check: dropped the cv_profile owners from pullRequestOrigins' logins -> this test failed (both corroborated)
  it("a repository the CV links directly, under the CV profile's own login, does not confirm a profile repository", async () => {
    const omar = await person('Omar Al Suwaidi', 'omar.profile.direct@example.com');
    await readAll(omar, null, ['https://github.com/omar-credalent-example/kyc-services'], 'cv_profile');
    // Her commits match by the email she gave, so this read is measured: before the fix it counted as independent.
    await readAll(omar, null, ['https://github.com/omar-credalent-example/kyc-load'], undefined, [
      'someone@example.com',
    ]);
    completion = bothLinked();
    await mapNow(omar);
    expect((await linked(omar, DISTRIBUTED)).map((i) => i.provenance)).toEqual(['submitted', 'submitted']);
  });
});
