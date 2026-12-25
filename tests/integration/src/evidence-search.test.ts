import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAiClient, fakeProvider, type AiProvider } from '@credalent/ai';
import { createSearchIndex, ownerIdsInTx } from '@credalent/ai/search';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { PersonErasureRequestedV1, UNNAMED_APPLICANT } from '@credalent/candidates';
import {
  approveErasure,
  createCandidates,
  displayNamesInWorkspace,
  readPersonAsSystem,
  recordDeletionRequest,
  workspaceNamesAsSystem,
} from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createConsumer, type Delivery, type Handler } from '@credalent/db/consumer';
import type { Envelope } from '@credalent/db/outbox';
import type { EvidenceContract, EvidenceSearchInput, RecordEvidenceInput } from '@credalent/evidence';
import {
  createEvidence,
  createEvidenceSearchHandler,
  createSearchOrphanCleanup,
  personErasure,
} from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import type { Role, WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaceDirectory, createWorkspaces } from '@credalent/workspaces/composition';
import { MockEmbeddingModelV4 } from 'ai/test';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPersonErasureHandlers } from '../../../apps/backend/worker/src/erasure.ts';
import { receiveConfirmed } from './confirmedBatch.ts';
import { deferred, untilLockWait } from './lockWait.ts';

// AIV-P1-162 acceptance scenarios: evidence indexed by the worker job `evidence.search.index` (through the real
// consumer, from the EvidenceRecorded.v1 row the write committed) and found through the evidence contract, on
// PostgreSQL with pgvector as the non-owner aivera_app role. The fake model's embedding is one dimension per word and
// per word's first four letters (packages/ai providers.ts), a deterministic stand-in for meaning. The member's jobs and
// applicants are read as the top-bar search reads them (apps/web features/search). Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin of Meridian Talent, records the evidence
const HASSAN = '0190d4a2-0000-7000-8000-0000000062aa'; // hiring owner granted Senior AI Engineer
const RASHID = '0190d4a2-0000-7000-8000-0000000062bb'; // hiring owner granted only QA Automation Engineer
const NOOR = '0190d4a2-0000-7000-8000-0000000062cc'; // interviewer granted no job
const OMAR = '0190d4a2-0000-7000-8000-0000000062dd'; // admin of Gulf Talent Partners
const NOW = new Date('2026-11-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let index: ReturnType<typeof createSearchIndex>;
let meridian: string;
let gulf: string;
let sae: string;
let sara: string;
let hessa: string;
let harness: string; // Sara's llm-eval-harness item
let costClaim: string; // Sara's CV claim of a 40% cost cut
let hessaItem: string;
let gulfItem: string;

// What the fake model is sent and how it fails; each test sets what it needs.
const embedded: string[] = [];
let modelDown = false;
let budgetSpent = false;
/** When set, the fake model waits on it (and says it has started) so a test can act while an embedding is in flight. */
let embedGate: { started: () => void; release: Promise<void> } | null = null;
const provider: AiProvider = {
  ...fakeProvider(),
  embeddingModel: (deployment) => {
    const model = fakeProvider().embeddingModel(deployment) as MockEmbeddingModelV4;
    return new MockEmbeddingModelV4({
      provider: 'fake',
      modelId: deployment,
      doEmbed: async (options) => {
        if (modelDown) throw new Error('model unavailable');
        embedded.push(...options.values);
        if (embedGate) {
          embedGate.started();
          await embedGate.release;
        }
        return model.doEmbed(options);
      },
    });
  },
};
const ai = createAiClient({
  provider,
  budget: {
    spentToday: async () => ({ spent: budgetSpent ? 2_000_000 : 0, limit: 2_000_000 }),
    add: async () => {},
  },
  sleep: async () => {},
});

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

/** What the top-bar search sends: the member's applications on the jobs they see. */
async function applicationsOf(ctx: WorkspaceContext): Promise<EvidenceSearchInput['applications']> {
  const applications = [];
  for (const job of await jobs.listJobs(ctx))
    for (const a of await intake.listApplicationsForJob(ctx, job.id))
      applications.push({ candidateId: a.personId, jobId: job.id });
  return applications;
}
const searchAs = (userId: string, workspaceId: string, query: string) =>
  as(userId, workspaceId, async (ctx) =>
    evidence.searchEvidence(ctx, { query, applications: await applicationsOf(ctx) }),
  );
const hitIds = (result: Awaited<ReturnType<typeof searchAs>>) =>
  result.status === 'found' ? result.hits.map((h) => h.itemId) : [];

/** The EvidenceRecorded.v1 row a write committed, as the relay sends it. */
async function recordedEvent(workspaceId: string, sourceId: string): Promise<Envelope> {
  const [row] = await withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ id: string; type: string; payload: unknown; occurred_at: string | Date }>(
      sql`select id, type, payload, occurred_at from evidence.outbox where dedupe_key = ${`source:${sourceId}`}`,
    ),
  );
  if (!row) throw new Error('no EvidenceRecorded.v1 row');
  return {
    id: row.id,
    type: row.type,
    workspaceId,
    occurredAt: new Date(row.occurred_at).toISOString(),
    payload: row.payload,
    correlationId: null,
  };
}

const consumer = () =>
  createConsumer({
    db: app,
    queue: 'evidence',
    handlers: [createEvidenceSearchHandler({ db: app, ai, readPerson: readPersonAsSystem, now: () => NOW })],
    now: () => NOW,
    // No back-off wait in tests: an abandoned delivery settles at once.
    signal: AbortSignal.abort(),
  });

/** Delivers the event as Service Bus would, and says how the consumer settled it. */
async function deliver(envelope: Envelope, deliveryCount = 1, to = consumer()) {
  let settled = '';
  const delivery: Delivery = {
    body: envelope,
    deliveryCount,
    complete: async () => void (settled = 'complete'),
    abandon: async () => void (settled = 'abandon'),
    deadLetter: async (reason) => void (settled = `deadLetter: ${reason}`),
  };
  await to.handle(delivery);
  return settled;
}

const chunksOf = (workspaceId: string, itemId: string) =>
  withWorkspace(app, workspaceId, async (tx) =>
    Number(
      (
        await tx.execute<{ n: number }>(
          sql`select count(*)::int as n from search.chunk where owner_module = 'evidence' and owner_id = ${itemId}`,
        )
      )[0]?.n,
    ),
  );

const item = (
  candidateId: string,
  source: { kind: RecordEvidenceInput['source']['kind']; label: string },
  excerpt: string,
  provenance: 'corroborated' | 'submitted' | 'claim' = 'submitted',
): RecordEvidenceInput => ({
  candidateId,
  source: {
    ...source,
    url: null,
    blobFileId: null,
    capturedAt: new Date('2026-11-10T08:00:00.000Z'),
    checkedAt: null,
    checkMethod: null,
  },
  items: [
    {
      excerpt,
      excerptSpan: null,
      provenance,
      strength: provenance === 'corroborated' ? 'strong' : 'supporting',
      limit: 'A synthetic limit.',
      competencies: [],
    },
  ],
  synthetic: true,
});

/** Records the item, then delivers its EvidenceRecorded.v1 to the index job; returns the item id. */
async function recordAndIndex(userId: string, workspaceId: string, input: RecordEvidenceInput) {
  const { sourceId, itemIds } = await as(userId, workspaceId, (ctx) => evidence.recordEvidence(ctx, input));
  const [id] = itemIds;
  if (!id) throw new Error('no item recorded');
  expect(await deliver(await recordedEvent(workspaceId, sourceId))).toBe('complete');
  return id;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  // Three: a delivery's transaction, the index's own writes and the search's read run on their own connections.
  app = createDb(urlFor('aivera_app'), { max: 3 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit, () => NOW);
  index = createSearchIndex({ db: app, ai, now: () => NOW });
  evidence = createEvidence(workspaces, audit, () => NOW, createCandidateJobResolver(jobs), undefined, {
    searchSimilar: index.searchSimilar,
    names: workspaceNamesAsSystem,
  });

  const newWorkspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await newWorkspace('Meridian Talent', AYESHA);
  gulf = await newWorkspace('Gulf Talent Partners', OMAR);
  for (const [userId, role] of [
    [HASSAN, 'hiring_owner'],
    [RASHID, 'hiring_owner'],
    [NOOR, 'interviewer'],
  ] as [string, Role][])
    await withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${userId}, ${role}, 'active')`,
      ),
    );
  const newJob = (userId: string, workspaceId: string, title: string, hiringOwnerUserId: string | null) =>
    as(
      userId,
      workspaceId,
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title,
            jobType: 'ai_llm_engineering',
            hiringOwnerUserId,
            description: `${title}, synthetic demo job.`,
            synthetic: true,
          })
        ).id,
    );
  const apply = async (userId: string, workspaceId: string, jobId: string, displayName: string, n: number) =>
    (
      await as(userId, workspaceId, (ctx) =>
        receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName,
            identifiers: [{ type: 'cv_hash', value: String(n).padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        }),
      )
    ).personId;
  sae = await newJob(AYESHA, meridian, 'Senior AI Engineer', HASSAN);
  const qa = await newJob(AYESHA, meridian, 'QA Automation Engineer', RASHID);
  sara = await apply(AYESHA, meridian, sae, 'Sara Al Qahtani', 1);
  hessa = await apply(AYESHA, meridian, qa, 'Hessa Al Mazrouei', 2);
  const gulfJob = await newJob(OMAR, gulf, 'Senior AI Engineer', null);
  const layla = await apply(OMAR, gulf, gulfJob, 'Layla Haddad', 3);

  // Background: Sara's evidence for "Senior AI Engineer", indexed by the worker.
  harness = await recordAndIndex(
    AYESHA,
    meridian,
    item(sara, { kind: 'repository', label: 'llm-eval-harness' }, 'authored 412 of 460 commits', 'corroborated'),
  );
  costClaim = await recordAndIndex(
    AYESHA,
    meridian,
    item(sara, { kind: 'cv', label: 'CV' }, 'Reduced cost per request by 40% with cached retrieval.', 'claim'),
  );
  hessaItem = await recordAndIndex(
    AYESHA,
    meridian,
    item(hessa, { kind: 'document', label: 'Test plan' }, 'An evaluation harness for flaky end-to-end suites.'),
  );
  gulfItem = await recordAndIndex(
    OMAR,
    gulf,
    item(layla, { kind: 'repository', label: 'evaluation-harness' }, 'An evaluation harness, all commits hers.'),
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Find evidence by meaning', () => {
  it('"evaluation harness" finds "llm-eval-harness" with "412 of 460 commits", its provenance, and the job it opens on', async () => {
    const found = await searchAs(AYESHA, meridian, 'evaluation harness');
    expect(found.status === 'found' && found.hits).toContainEqual({
      itemId: harness,
      candidateId: sara,
      jobId: sae,
      anchorItemId: null,
      label: 'llm-eval-harness',
      excerpt: 'authored 412 of 460 commits',
      provenance: 'corroborated',
    });
  });

  it("opens the card the job's profile shows: once the item is linked to the job, the result anchors on it", async () => {
    const anchorOf = async () => {
      const found = await searchAs(AYESHA, meridian, 'evaluation harness');
      return found.status === 'found' ? found.hits.find((h) => h.itemId === harness)?.anchorItemId : undefined;
    };
    // Not on any card yet: the result opens the profile alone.
    expect(await anchorOf()).toBeNull();
    await as(AYESHA, meridian, (ctx) =>
      evidence.linkToCompetency(ctx, harness, { jobId: sae, competencyId: crypto.randomUUID(), level: 4 }, 'Checked'),
    );
    expect(await anchorOf()).toBe(harness);
  });

  // SAFETY: mutation check: anchored on the source's first mapped item (no `quoting`) in anchorOf -> this test failed (the rewrite's card)
  it("a CV claim found by meaning opens the mapping run's card quoting that claim, not another line of the same CV", async () => {
    const lines = ['Led the retrieval rewrite for site search.', 'Halved the inference cost per request with caching.'];
    const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(ctx, {
        ...item(sara, { kind: 'cv', label: 'CV' }, 'unused', 'claim'),
        items: lines.map((excerpt) => ({
          excerpt,
          excerptSpan: 'page 1',
          provenance: 'claim' as const,
          strength: 'supporting' as const,
          limit: 'A claim until a document or a second source supports it.',
          competencies: [],
        })),
      }),
    );
    expect(await deliver(await recordedEvent(meridian, sourceId))).toBe('complete');
    // The job's mapping run, as the worker stores it (AIV-P1-027): its own items quoting each line, on the job's cards.
    const mapped = lines.map(() => crypto.randomUUID());
    await withWorkspace(app, meridian, async (tx) => {
      const run = crypto.randomUUID();
      await tx.execute(sql`insert into evidence.mapping
        (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
        values (${run}, ${meridian}, ${sara}, ${sae}, ${crypto.randomUUID()}, 'test@1', 'fake', '[]'::jsonb, ${NOW.toISOString()})`);
      for (const [n, excerpt] of lines.entries()) {
        await tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
            strength, limit_statement, synthetic, created_at, mapping_id)
          values (${mapped[n]}, ${meridian}, ${sourceId}, ${sara}, ${excerpt}, 'claim', 'supporting', 'A claim.', true,
            ${NOW.toISOString()}, ${run})`);
        await tx.execute(sql`insert into evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
          values (${meridian}, ${mapped[n]}, ${sae}, ${crypto.randomUUID()}, 3)`);
      }
    });
    const found = await searchAs(AYESHA, meridian, 'inference cost caching');
    const hit = found.status === 'found' ? found.hits.find((h) => h.itemId === itemIds[1]) : undefined;
    expect(hit?.anchorItemId).toBe(mapped[1]);
  });

  it('"zzzz" finds no evidence: the nearest unrelated item is no match', async () => {
    expect(await searchAs(AYESHA, meridian, 'zzzz')).toEqual({ status: 'found', hits: [] });
  });
});

describe('Scenario: A nonsense query finds nothing; every query word must match (AIV-P1-494)', () => {
  // SAFETY: mutation check: removed the matchesAllTerms test in searchEvidence -> this test failed (the nearest unrelated items returned)
  it('"harness zzqxv" shares one word with llm-eval-harness and still finds nothing; "harness" alone finds it', async () => {
    expect(await searchAs(AYESHA, meridian, 'harness zzqxv')).toEqual({ status: 'found', hits: [] });
    expect(hitIds(await searchAs(AYESHA, meridian, 'harness'))).toContain(harness);
  });

  it('a query that is only an HTML tag and a nonsense word finds nothing', async () => {
    expect(await searchAs(AYESHA, meridian, 'zzqxv<script>')).toEqual({ status: 'found', hits: [] });
  });
});

describe('Scenario: A claim is labelled a claim', () => {
  it('"cost reduction" finds the CV claim first, as a claim, and the search writes nothing', async () => {
    const counts = () =>
      withWorkspace(app, meridian, async (tx) => [
        ...(await tx.execute(sql`select (select count(*) from evidence.outbox)::int as events,
          (select count(*) from audit.entry)::int as audited, (select count(*) from evidence.item)::int as items`)),
      ]);
    const before = await counts();
    const found = await searchAs(AYESHA, meridian, 'cost reduction');
    expect(found.status === 'found' && found.hits[0]).toMatchObject({ itemId: costClaim, provenance: 'claim' });
    // No score, rank or stage can move: nothing is written, so nothing is published or audited.
    expect(await counts()).toEqual(before);
  });
});

describe('Scenario: Indexing runs after commit and sends no identifiers', () => {
  // SAFETY: mutation check: indexed `text` instead of the redactSources output in indexDocument -> this test failed (embedded "Sara Al Qahtani")
  it('indexes only once the write committed, with [CANDIDATE] and [EMAIL_1] in place of her name and email; logs ids only', async () => {
    const write = vi.spyOn(process.stdout, 'write');
    const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(
        ctx,
        item(
          sara,
          { kind: 'document', label: 'Reference letter' },
          'Sara Al Qahtani built our evaluation harness. Reach her at sara.alqahtani@example.com.',
        ),
      ),
    );
    const letter = itemIds[0] ?? '';
    // The write itself indexed nothing: indexing is the event's own delivery, after this commit.
    expect(await chunksOf(meridian, letter)).toBe(0);
    embedded.length = 0;
    expect(await deliver(await recordedEvent(meridian, sourceId))).toBe('complete');
    expect(await chunksOf(meridian, letter)).toBe(1);
    expect(embedded).toEqual(['Reference letter\n[CANDIDATE] built our evaluation harness. Reach her at [EMAIL_1].']);

    embedded.length = 0;
    await searchAs(AYESHA, meridian, 'Sara Al Qahtani evaluation harness');
    expect(embedded).toEqual(['[CANDIDATE] evaluation harness']);

    const logged = write.mock.calls.map(([line]) => String(line)).join('');
    write.mockRestore();
    expect(logged).toContain('evidence indexed for search');
    for (const value of ['Sara', 'Qahtani', 'harness', 'example.com', 'Reference letter'])
      expect(logged).not.toContain(value);
  });

  // SAFETY: mutation check: returned the identifiers of an unnamed person (no `!person.unnamed`) in createEvidenceSearchHandler -> this test failed (embedded "Rana Malik")
  it('sends nothing for an applicant not named yet, whose name could not be redacted', async () => {
    const { personId } = await as(AYESHA, meridian, (ctx) =>
      receiveConfirmed(intake, ctx, {
        jobId: sae,
        person: {
          displayName: UNNAMED_APPLICANT,
          identifiers: [{ type: 'cv_hash', value: '9'.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      }),
    );
    embedded.length = 0;
    const id = await recordAndIndex(
      AYESHA,
      meridian,
      item(personId, { kind: 'document', label: 'Write-up' }, 'Rana Malik wrote this evaluation harness.'),
    );
    expect(embedded).toEqual([]);
    expect(await chunksOf(meridian, id)).toBe(0);
  });
});

describe('Scenario: The model is unavailable', () => {
  it('indexing is retried later by the worker and search still serves existing vectors', async () => {
    const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(
        ctx,
        item(sara, { kind: 'document', label: 'Harness design notes' }, 'Why the harness replays questions.'),
      ),
    );
    const notes = itemIds[0] ?? '';
    const event = await recordedEvent(meridian, sourceId);
    modelDown = true;
    try {
      expect(await deliver(event)).toBe('abandon');
      expect(await chunksOf(meridian, notes)).toBe(0);
    } finally {
      modelDown = false;
    }
    expect(hitIds(await searchAs(AYESHA, meridian, 'evaluation harness'))).toContain(harness);
    // The redelivery indexes it.
    expect(await deliver(event, 2)).toBe('complete');
    expect(await chunksOf(meridian, notes)).toBe(1);
  });

  it('over the daily AI budget, the job ends without indexing and is not retried', async () => {
    const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(ctx, item(sara, { kind: 'document', label: 'Retro' }, 'Harness retro notes.')),
    );
    budgetSpent = true;
    try {
      expect(await deliver(await recordedEvent(meridian, sourceId))).toBe('complete');
    } finally {
      budgetSpent = false;
    }
    expect(await chunksOf(meridian, itemIds[0] ?? '')).toBe(0);
  });
});

describe('Scenario Outline: Jobs and candidates still show when evidence search cannot run', () => {
  it('the Evidence group is unavailable on AiUnavailable', async () => {
    modelDown = true;
    try {
      expect(await searchAs(AYESHA, meridian, 'Sara')).toEqual({ status: 'unavailable' });
    } finally {
      modelDown = false;
    }
  });

  it('the Evidence group is unavailable on BudgetExceeded', async () => {
    budgetSpent = true;
    try {
      expect(await searchAs(AYESHA, meridian, 'Sara')).toEqual({ status: 'unavailable' });
    } finally {
      budgetSpent = false;
    }
  });
});

describe('Scenario Outline: Evidence results only from jobs the member can see', () => {
  it('Hassan Barakat, hiring owner granted "Senior AI Engineer": the "llm-eval-harness" result is shown', async () => {
    expect(hitIds(await searchAs(HASSAN, meridian, 'evaluation harness'))).toContain(harness);
  });

  // SAFETY: mutation check: removed `if (!visible) continue` in searchEvidence -> this test failed (Sara's items returned to Rashid)
  it('Rashid Al Nuaimi, hiring owner granted only "QA Automation Engineer": no Evidence result from Sara is shown, even if asked for her', async () => {
    const found = await searchAs(RASHID, meridian, 'evaluation harness');
    expect(hitIds(found)).toContain(hessaItem);
    expect(found.status === 'found' && found.hits.every((h) => h.candidateId === hessa)).toBe(true);
    // A caller that names Sara's application anyway still gets none of hers: the contract authorises each candidate.
    const tampered = await as(RASHID, meridian, async (ctx) =>
      evidence.searchEvidence(ctx, {
        query: 'evaluation harness',
        applications: [...(await applicationsOf(ctx)), { candidateId: sara, jobId: sae }],
      }),
    );
    expect(tampered.status === 'found' && tampered.hits.map((h) => h.candidateId)).not.toContain(sara);
  });

  // SAFETY: mutation check: passed `names: []` instead of search.names in searchEvidence -> this test failed (sent "Sara Al Qahtani")
  it("redacts a name the member cannot see: Rashid's query naming Sara goes out as [CANDIDATE]", async () => {
    embedded.length = 0;
    await searchAs(RASHID, meridian, 'Sara Al Qahtani evaluation harness');
    expect(embedded).toEqual(['[CANDIDATE] evaluation harness']);
  });

  it('Noor Panel, an interviewer granted no job: nothing is found', async () => {
    expect(await searchAs(NOOR, meridian, 'evaluation harness')).toEqual({ status: 'found', hits: [] });
  });
});

describe('Scenario: Workspace isolation', () => {
  // Two layers (ADR-005): the repository's filter in searchSimilar, and row-level security on search.chunk, each enough
  // alone (search.test.ts proves the policy by itself).
  // SAFETY: mutation check: dropped eq(chunk.workspaceId, workspaceId) from searchSimilar -> passed (RLS); then also ALTER TABLE search.chunk DISABLE ROW LEVEL SECURITY -> this test failed (the Gulf item returned)
  it('only Meridian Talent evidence is returned, though Gulf Talent Partners indexed "evaluation harness" too', async () => {
    const found = await searchAs(AYESHA, meridian, 'evaluation harness');
    expect(hitIds(found).length).toBeGreaterThan(0);
    expect(hitIds(found)).not.toContain(gulfItem);
    const nearest = await index.searchSimilar(meridian, 'evaluation harness', { ownerModule: 'evidence', limit: 20 });
    expect(nearest.map((hit) => hit.ownerId)).not.toContain(gulfItem);
    const vectors = await withWorkspace(app, meridian, (tx) =>
      tx.execute<{ w: string }>(sql`select distinct workspace_id::text as w from search.chunk`),
    );
    expect([...vectors].map((r) => r.w)).toEqual([meridian]);
    expect(await chunksOf(gulf, gulfItem)).toBe(1);
  });
});

// AIV-P1-575: search vectors of deleted evidence are never written after the deletion, and the orphans left are removed.
const recordOnly = async (candidateId: string, label: string) => {
  const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
    evidence.recordEvidence(
      ctx,
      item(candidateId, { kind: 'document', label }, `${label} write-up of an evaluation harness.`),
    ),
  );
  return { id: itemIds[0] ?? '', event: await recordedEvent(meridian, sourceId) };
};
const deleteItem = (id: string) => admin.execute(sql`delete from evidence.item where id = ${id}`);
const lockAndDelete = (id: string, held: () => void, release: Promise<void>) =>
  withWorkspace(app, meridian, async (tx) => {
    await tx.execute(sql`select 1 from evidence.item where id = ${id} for update`);
    held();
    await release;
    await tx.execute(sql`delete from evidence.item where id = ${id}`);
  });

const orphanIn = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset, end_offset, text_hash, embedding, created_at)
        values (gen_random_uuid(), ${workspaceId}, 'evidence', gen_random_uuid(), 0, 0, 10, 'h', array_fill(0, array[3072])::halfvec, now())`,
    ),
  );
const vectorsIn = async (workspaceId: string) =>
  (await withWorkspace(app, workspaceId, (tx) => ownerIdsInTx(tx, workspaceId, 'evidence'))).length;

describe('Scenario: Deleted evidence leaves no search data behind', () => {
  // SAFETY: mutation check: removed the guard check from indexDocument's write transaction -> this test failed (a chunk stayed)
  it('an item deleted while its text is being embedded gets no vector, and the job ends without an error', async () => {
    const { id, event } = await recordOnly(sara, 'Embedding race');
    const started = deferred();
    const gate = deferred();
    embedGate = { started: started.resolve, release: gate.promise };
    const job = deliver(event);
    await started.promise;
    await deleteItem(id);
    embedGate = null;
    gate.resolve();
    expect(await job).toBe('complete');
    expect(await chunksOf(meridian, id)).toBe(0);
  });

  // SAFETY: mutation check: holdItems read the item with no `for key share` -> this test failed (a chunk stayed)
  it('a deletion that is under way (its item locked, not committed) makes the write wait, then write nothing', async () => {
    const { id, event } = await recordOnly(sara, 'Write race');
    const held = deferred();
    const release = deferred();
    const deleting = lockAndDelete(id, held.resolve, release.promise);
    await held.promise;
    const job = deliver(event);
    await untilLockWait(admin);
    release.resolve();
    await deleting;
    expect(await job).toBe('complete');
    expect(await chunksOf(meridian, id)).toBe(0);
  });

  // SAFETY: mutation check: removeOwnersInTx put back before the item delete in the erasure -> this test failed (a chunk stayed)
  it("erasing Sara while her item's vectors are being written leaves none of hers and keeps Hessa's", async () => {
    const { id } = await recordOnly(sara, 'Erasure race');
    const hessaBefore = await chunksOf(meridian, hessaItem);
    const itemsOf = async (candidateId: string) =>
      Number(
        (
          await admin.execute<{ n: number }>(
            sql`select count(*)::int as n from evidence.item where candidate_id = ${candidateId}`,
          )
        )[0]?.n,
      );
    const hessaItems = await itemsOf(hessa);
    const held = deferred();
    const release = deferred();
    // The write transaction holds the item (key share) and has not committed.
    const writing = index.indexDocument(
      meridian,
      'evidence',
      id,
      'Erasure race text',
      { names: [], emails: [], phones: [] },
      (tx) =>
        tx.execute(sql`select 1 from evidence.item where id = ${id} for key share`).then(async () => {
          held.resolve();
          await release.promise;
          return true;
        }),
    );
    await held.promise;
    const erasing = withWorkspace(app, meridian, (tx) => personErasure.erase(tx, meridian, sara));
    await untilLockWait(admin);
    release.resolve();
    await Promise.all([writing, erasing]);
    expect(await chunksOf(meridian, id)).toBe(0);
    expect(await chunksOf(meridian, hessaItem)).toBe(hessaBefore);
    expect(await itemsOf(sara)).toBe(0);
    expect(await itemsOf(hessa)).toBe(hessaItems);
  });

  // SAFETY: mutation check: removed the guard check from indexDocument's write transaction -> this test failed (a chunk stayed)
  it("erasing Sara while her item's text is being embedded leaves no vector, and the job ends without error", async () => {
    const { id, event } = await recordOnly(sara, 'Erasure embed race');
    const started = deferred();
    const gate = deferred();
    embedGate = { started: started.resolve, release: gate.promise };
    const job = deliver(event);
    await started.promise;
    await withWorkspace(app, meridian, (tx) => personErasure.erase(tx, meridian, sara));
    embedGate = null;
    gate.resolve();
    expect(await job).toBe('complete');
    expect(await chunksOf(meridian, id)).toBe(0);
  });

  // SAFETY: mutation check: removed the guard check from indexDocument's write transaction -> this test failed (a chunk stayed)
  it('an approved deletion request erased by the worker while her text is being embedded leaves no vector and no item', async () => {
    const anna = await as(
      AYESHA,
      meridian,
      async (ctx) =>
        (
          await createCandidates(workspaces).findOrCreatePerson(ctx, {
            displayName: 'Anna Schmidt',
            identifiers: [{ type: 'email', value: 'anna.schmidt@example.com' }],
            synthetic: true,
          })
        ).personId,
    );
    const { id, event } = await recordOnly(anna, 'Approved erasure race');
    const hessaBefore = await chunksOf(meridian, hessaItem);
    const started = deferred();
    const gate = deferred();
    embedGate = { started: started.resolve, release: gate.promise };
    const job = deliver(event);
    await started.promise;
    // The whole flow: her request, a person's approval, then the worker's participants on PersonErasureRequested.v1.
    await withWorkspace(app, meridian, async (tx) => {
      expect(await recordDeletionRequest(tx, meridian, anna, audit, NOW)).toBe('recorded');
      expect(await approveErasure(tx, meridian, anna, { type: 'user', id: AYESHA }, audit, NOW)).toBe('approved');
    });
    const [row] = await admin.execute<{ id: string; payload: unknown; occurred_at: Date }>(
      sql`select id, payload, occurred_at from candidates.outbox
        where type = ${PersonErasureRequestedV1.type} and workspace_id = ${meridian}`,
    );
    const erased = await deliver(
      {
        id: row?.id ?? '',
        type: PersonErasureRequestedV1.type,
        workspaceId: meridian,
        payload: row?.payload,
        occurredAt: new Date(row?.occurred_at ?? NOW).toISOString(),
        correlationId: null,
      },
      1,
      createConsumer({
        db: app,
        queue: 'worker',
        handlers: createPersonErasureHandlers({
          blobs: { delete: async () => {} },
          audit,
          now: () => NOW,
        }) as Handler<unknown>[],
        now: () => NOW,
        signal: AbortSignal.abort(),
      }),
    );
    expect(erased).toBe('complete');
    embedGate = null;
    gate.resolve();
    expect(await job).toBe('complete');
    expect(await chunksOf(meridian, id)).toBe(0);
    expect(await admin.execute(sql`select 1 from evidence.item where candidate_id = ${anna}`)).toHaveLength(0);
    expect(await chunksOf(meridian, hessaItem)).toBe(hessaBefore);
    expect(await admin.execute(sql`select 1 from evidence.item where id = ${hessaItem}`)).toHaveLength(1);
  });

  // Behaviour only, not a mutation-checked safety test: with the item read's and the hold's workspace filters and the
  // evidence tables' row-level security all removed together it still passed, so more than those layers stop it.
  it("an index job in Meridian that names an item of Gulf Talent Partners writes nothing and leaves Gulf's vector", async () => {
    const forged: Envelope = {
      id: crypto.randomUUID(),
      type: 'EvidenceRecorded.v1',
      workspaceId: meridian,
      occurredAt: NOW.toISOString(),
      payload: { candidateId: sara, sourceId: crypto.randomUUID(), itemIds: [gulfItem] },
      correlationId: null,
    };
    expect(await deliver(forged)).toBe('complete');
    expect(await chunksOf(meridian, gulfItem)).toBe(0);
    expect(await admin.execute(sql`select 1 from search.chunk where owner_id = ${gulfItem}`)).toHaveLength(1);
  });

  it('removes vectors whose item is gone in every workspace, suspended or not, keeps live ones, and removes nothing the second time', async () => {
    await orphanIn(meridian);
    await orphanIn(gulf);
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${gulf}`);
    // The worker command's wiring: every workspace the directory lists, whatever its status.
    const listed = (await createWorkspaceDirectory(app).listStatuses()).map((w) => w.id);
    expect(listed).toContain(gulf);
    const live = [await chunksOf(meridian, hessaItem), await chunksOf(gulf, gulfItem)];
    expect(live).toEqual([1, 1]);
    const cleanup = createSearchOrphanCleanup({ db: app, workspaceIds: async () => listed });
    // SAFETY: mutation check: the clean-up removed every owner, with no lookup of existing items -> this test failed (Hessa's chunk gone)
    expect(await cleanup()).toEqual({ workspaces: listed.length, vectors: 2 });
    expect([await chunksOf(meridian, hessaItem), await chunksOf(gulf, gulfItem)]).toEqual(live);
    expect(await cleanup()).toEqual({ workspaces: listed.length, vectors: 0 });
    await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
  });

  // SAFETY: mutation check: the item lookup read before the vector owners (swapped) -> this test failed (the new item's chunk was removed)
  it('an item recorded and indexed while the clean-up starts keeps its vectors', async () => {
    const [template] = await admin.execute<{ id: string }>(sql`select id from evidence.item where id = ${hessaItem}`);
    const fresh = crypto.randomUUID();
    const cleanup = createSearchOrphanCleanup({ db: app, workspaceIds: async () => [meridian] });
    let running: Promise<{ vectors: number }> | undefined;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`lock table search.chunk in access exclusive mode`);
      running = cleanup();
      await untilLockWait(app);
      // Committed after the clean-up has begun: the item and its chunk appear together.
      await tx.execute(
        sql`create temp table fresh_item on commit drop as select * from evidence.item where id = ${template?.id ?? ''}`,
      );
      await tx.execute(sql`update fresh_item set id = ${fresh}`);
      await tx.execute(sql`insert into evidence.item select * from fresh_item`);
      await tx.execute(
        sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset, end_offset, text_hash, embedding, created_at)
          values (gen_random_uuid(), ${meridian}, 'evidence', ${fresh}, 0, 0, 10, 'h', array_fill(0, array[3072])::halfvec, now())`,
      );
    });
    expect((await running)?.vectors).toBe(0);
    expect(await chunksOf(meridian, fresh)).toBe(1);
  });

  // SAFETY: mutation check: ALTER TABLE search.chunk DISABLE ROW LEVEL SECURITY -> this test failed (Meridian's owner was listed from Gulf's scope)
  it("a clean-up of Gulf Talent Partners only never reads or removes Meridian's orphan", async () => {
    await orphanIn(meridian);
    const before = await vectorsIn(meridian);
    // The repository's filter names Meridian, but the scope is Gulf's: row-level security alone returns nothing.
    expect(await withWorkspace(app, gulf, (tx) => ownerIdsInTx(tx, meridian, 'evidence'))).toEqual([]);
    expect(await createSearchOrphanCleanup({ db: app, workspaceIds: async () => [gulf] })()).toEqual({
      workspaces: 1,
      vectors: 0,
    });
    expect(await vectorsIn(meridian)).toBe(before);
  });
});
