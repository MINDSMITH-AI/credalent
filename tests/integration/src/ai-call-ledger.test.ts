import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  AI_CALL_COUNTERS as CLIENT_COUNTERS,
  createAiClient,
  type AiLedgerEntry,
  type AiProvider,
} from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { AI_CALL_COUNTERS } from '@credalent/workspaces';
import {
  createAiCallLedger,
  createAiCallReads,
  createAiTokenBudget,
  createWorkspaces,
} from '@credalent/workspaces/composition';
import { MockLanguageModelV4 } from 'ai/test';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

// AIV-P2-252: the AI ledger, `workspaces.ai_call_day`, against real PostgreSQL as the non-owner aivera_app role. Each
// "process" is its own connection pool and AI client. Synthetic data only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const NOON = Date.parse('2027-01-05T12:00:00Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let reader: Db;
const pools: Db[] = [];
let workspaces: ReturnType<typeof createWorkspaces>;
let MERIDIAN: string;
let GULF: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const pool = (max = 5) => {
  const db = createDb(urlFor('aivera_app'), { max });
  pools.push(db);
  return db;
};

/** A provider that reports exactly these tokens per call. */
const exact = (input: number, cached: number, output: number): AiProvider => ({
  languageModel: (deployment) =>
    new MockLanguageModelV4({
      provider: 'fake',
      modelId: deployment,
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ ready: true }) }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: input, noCache: undefined, cacheRead: cached, cacheWrite: 0 },
          outputTokens: { total: output, text: output, reasoning: 0 },
        },
        warnings: [],
      }),
    }),
});

/** One process: its own pool, the PostgreSQL budget and ledger, and a client on a fixed clock. */
const processWith = (provider: AiProvider, db = pool()) =>
  createAiClient({
    provider,
    budget: createAiTokenBudget(db),
    ledger: createAiCallLedger(db),
    now: () => NOON,
    sleep: async () => {},
  });

const request = (workspaceId: string, task: 'evidence.mapToCompetency' | 'jobs.draftCompetencies') =>
  ({
    task,
    workspaceId,
    promptVersion: `${task}@9`,
    catalogueVersion: 4,
    system: 'You check readiness.',
    prompt: 'Is the scoring guide ready?',
    schema: z.object({ ready: z.boolean() }),
    sources: [],
  }) as const;

/** A counter's column: `inputTokens` is `input_tokens`. */
const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

type Row = Record<string, string>;
/** The ledger rows of a workspace, read inside its own scoped transaction. */
const rows = (workspaceId: string) =>
  withWorkspace(reader, workspaceId, (tx) =>
    tx.execute<Row>(
      sql`select *, usage_day::text as usage_day from workspaces.ai_call_day where workspace_id = ${workspaceId} order by task`,
    ),
  ).then((found) => [...found]);

const entry = (workspaceId: string, counts: Partial<Record<(typeof AI_CALL_COUNTERS)[number], number>> = {}) =>
  ({
    ...(Object.fromEntries(AI_CALL_COUNTERS.map((counter) => [counter, 0])) as Record<
      (typeof AI_CALL_COUNTERS)[number],
      number
    >),
    workspaceId,
    day: '2027-01-05',
    task: 'jobs.draftCompetencies',
    templateVersion: 'jobs.draftCompetencies@9+citations@2+untrusted@1+retry@2',
    deployment: 'gpt-main',
    ...counts,
  }) satisfies AiLedgerEntry;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  reader = pool(1);
  workspaces = createWorkspaces(reader, createAudit(reader));
  const create = (name: string) =>
    workspaces.createWorkspace({ name, company: name, hiringFocus: 'Data', synthetic: true, creatorUserId: ALEX });
  MERIDIAN = (await create('Meridian Talent')).id;
  GULF = (await create('Gulf Talent Partners')).id;
});

afterAll(async () => {
  await Promise.all(pools.map((db) => db.$client.end()));
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  await admin.execute(sql`truncate workspaces.ai_call_day, workspaces.ai_token_usage`);
});

describe('Scenario: One request adds one count', () => {
  it('one answer of 4,000 input (3,000 cached) and 500 output tokens makes one row, and the budget is charged as before', async () => {
    await processWith(exact(4_000, 3_000, 500)).generateStructured(request(MERIDIAN, 'evidence.mapToCompetency'));

    const found = await rows(MERIDIAN);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      workspace_id: MERIDIAN,
      usage_day: '2027-01-05',
      task: 'evidence.mapToCompetency',
      // No "+catalogue@4": a catalogue edit is not a prompt release.
      template_version: 'evidence.mapToCompetency@9+citations@2+untrusted@1+retry@2',
      deployment: 'gpt-main',
      requests: '1',
      answers: '1',
      answered: '1',
      input_tokens: '4000',
      cached_input_tokens: '3000',
      cache_reported_input_tokens: '4000',
      output_tokens: '500',
      cost_micros: '1500',
      rejected_schema: '0',
      fallbacks: '0',
    });
    expect(await createAiTokenBudget(reader).spentToday(MERIDIAN, '2027-01-05')).toMatchObject({ spent: 4_500 });
  });

  // The two modules hold the list apart (no dependency between them): a counter added to one alone would be lost.
  it('stores every counter the client counts, each in its own column', async () => {
    expect([...AI_CALL_COUNTERS]).toEqual([...CLIENT_COUNTERS]);
    // Distinct values that pass the checks: cached (15) <= cache-reported (16) <= input (100).
    const counts = Object.fromEntries(
      AI_CALL_COUNTERS.map((counter, i) => [counter, counter === 'inputTokens' ? 100 : i + 1]),
    );
    const ledger = createAiCallLedger(reader);
    await ledger.record(entry(MERIDIAN, counts));
    await ledger.record(entry(MERIDIAN, counts));
    const [row] = await rows(MERIDIAN);
    expect(Object.fromEntries(AI_CALL_COUNTERS.map((counter) => [counter, Number(row?.[snake(counter)])]))).toEqual(
      Object.fromEntries(Object.entries(counts).map(([counter, value]) => [counter, value * 2])),
    );
  });
});

describe('Scenario: Many calls at once lose nothing', () => {
  // SAFETY: mutation check: replaced the upsert in addAiCalls with a select, then an update or an insert -> this test failed
  it('20 requests ending together in the web app and the worker make one row of 20 requests and all their tokens', async () => {
    const provider = exact(60, 20, 40);
    const [web, worker] = [processWith(provider, pool(10)), processWith(provider, pool(10))];
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        (i % 2 ? web : worker).generateStructured(request(MERIDIAN, 'jobs.draftCompetencies')),
      ),
    );
    const found = await rows(MERIDIAN);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      requests: '20',
      answers: '20',
      answered: '20',
      input_tokens: '1200',
      cached_input_tokens: '400',
      cache_reported_input_tokens: '1200',
      output_tokens: '800',
    });
  });

  it('keeps a row per task, template version, deployment and day', async () => {
    const ledger = createAiCallLedger(reader);
    await ledger.record(entry(MERIDIAN, { requests: 1 }));
    await ledger.record({ ...entry(MERIDIAN, { requests: 1 }), day: '2027-01-06' });
    await ledger.record({ ...entry(MERIDIAN, { requests: 1 }), deployment: 'gpt-light' });
    await ledger.record({ ...entry(MERIDIAN, { fallbacks: 1 }), templateVersion: 'none', deployment: 'none' });
    await ledger.record({ ...entry(MERIDIAN, { requests: 1 }), task: 'evidence.parseCv' });
    expect(await rows(MERIDIAN)).toHaveLength(5);
  });
});

describe('Scenario: The ledger cannot be written', () => {
  it('with the table unwritable the recruiter still gets the answer and the budget is still charged', async () => {
    await admin.execute(sql`revoke insert on workspaces.ai_call_day from aivera_app`);
    try {
      const answer = await processWith(exact(700, 0, 30)).generateStructured(
        request(MERIDIAN, 'jobs.draftCompetencies'),
      );
      expect(answer).toEqual({ ready: true });
      expect(await createAiTokenBudget(reader).spentToday(MERIDIAN, '2027-01-05')).toMatchObject({ spent: 730 });
      expect(await rows(MERIDIAN)).toEqual([]);
    } finally {
      await admin.execute(sql`grant insert on workspaces.ai_call_day to aivera_app`);
    }
  });
});

describe('Scenario: Nothing personal is stored', () => {
  it('the table has only the five things a row is summed by and the counters', async () => {
    const columns = await admin.execute<{ name: string; type: string }>(
      sql`select column_name as name, data_type as type from information_schema.columns
        where table_schema = 'workspaces' and table_name = 'ai_call_day' order by ordinal_position`,
    );
    expect([...columns]).toEqual([
      { name: 'workspace_id', type: 'uuid' },
      { name: 'usage_day', type: 'date' },
      { name: 'task', type: 'text' },
      { name: 'template_version', type: 'text' },
      { name: 'deployment', type: 'text' },
      ...AI_CALL_COUNTERS.map((counter) => ({ name: snake(counter), type: 'bigint' })),
    ]);
  });
});

describe('Scenario: Workspaces are isolated in two layers', () => {
  // SAFETY: mutation check: ALTER TABLE workspaces.ai_call_day NO FORCE ROW LEVEL SECURITY, then DISABLE ROW LEVEL SECURITY -> this test failed
  // (DISABLE is what it catches: aivera_app does not own the table. FORCE alone is proven by workspaces.test.ts, `forced: true`.)
  // SAFETY: mutation check: ALTER POLICY ai_call_day_tenant_isolation ... USING (true) WITH CHECK (true) -> this test failed
  it("a query without the repository filter returns the scope's rows only, none with no workspace set, and refuses a row for another", async () => {
    const ledger = createAiCallLedger(reader);
    await ledger.record(entry(MERIDIAN, { requests: 1 }));
    await ledger.record(entry(GULF, { requests: 2 }));
    const db = pool(1);
    const unfiltered = sql`select workspace_id, requests::int as requests from workspaces.ai_call_day`;

    expect([...(await withWorkspace(db, MERIDIAN, (tx) => tx.execute(unfiltered)))]).toEqual([
      { workspace_id: MERIDIAN, requests: 1 },
    ]);
    expect([...(await db.execute(unfiltered))]).toEqual([]);
    await expect(
      withWorkspace(db, MERIDIAN, (tx) =>
        tx.execute(
          sql`insert into workspaces.ai_call_day (workspace_id, usage_day, task, template_version, deployment) values (${GULF}, '2027-01-05', 'x', 'none', 'none')`,
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it.each([
    ['a negative counter', { requests: -1 }, 'ai_call_day_counts_check'],
    ['a negative cost', { costMicros: -1 }, 'ai_call_day_counts_check'],
    [
      'more cached than cache-reported input',
      { inputTokens: 10, cacheReportedInputTokens: 5, cachedInputTokens: 6 },
      'ai_call_day_cached_check',
    ],
    ['more cache-reported than input', { inputTokens: 10, cacheReportedInputTokens: 11 }, 'ai_call_day_cached_check'],
  ])('%s is refused by a check constraint', async (_, counts, constraint) => {
    await expect(createAiCallLedger(reader).record(entry(GULF, counts))).rejects.toMatchObject({ constraint });
  });
});

describe("Scenario: The operator console reads a workspace's ledger (AIV-P2-253)", () => {
  // SAFETY: mutation check: returned a candidate id with each row from readAiCalls -> this test failed
  it('returns the rows from a day on and the first day of each task and version, for that workspace alone', async () => {
    const ledger = createAiCallLedger(reader);
    await ledger.record({ ...entry(MERIDIAN, { requests: 3, costMicros: 900 }), day: '2026-12-01' });
    await ledger.record({ ...entry(MERIDIAN, { requests: 2, costMicros: 600 }), day: '2027-01-04' });
    await ledger.record({ ...entry(MERIDIAN, { requests: 1 }), task: 'evidence.parseCv', day: '2027-01-05' });
    await ledger.record(entry(GULF, { requests: 9 }));

    const use = await createAiCallReads(pool(1)).useFor(MERIDIAN, '2027-01-01');
    expect(use.rows.map((row) => [row.day, row.task, row.requests, row.costMicros]).toSorted()).toEqual([
      ['2027-01-04', 'jobs.draftCompetencies', 2, 600],
      ['2027-01-05', 'evidence.parseCv', 1, 0],
    ]);
    // The first day looks past the window: a version's release is when it was first counted at all.
    expect(use.firstDays.toSorted((a, b) => a.task.localeCompare(b.task))).toEqual([
      { task: 'evidence.parseCv', templateVersion: entry(MERIDIAN).templateVersion, firstDay: '2027-01-05' },
      { task: 'jobs.draftCompetencies', templateVersion: entry(MERIDIAN).templateVersion, firstDay: '2026-12-01' },
    ]);
    // Counters and what they are summed by: nothing else comes back.
    expect(Object.keys(use.rows[0] ?? {}).toSorted()).toEqual(
      [...AI_CALL_COUNTERS, 'workspaceId', 'day', 'task', 'templateVersion', 'deployment'].toSorted(),
    );
    expect(use.rows.every((row) => row.workspaceId === MERIDIAN)).toBe(true);
  });
});

describe('Scenario: The ledger goes with its workspace', () => {
  // SAFETY: mutation check: removed the aiCallDay delete from deleteWorkspace -> this test failed
  it('purging a synthetic workspace deletes its ledger rows and no other', async () => {
    const gone = await workspaces.createWorkspace({
      name: 'Harbour Staffing',
      company: 'Harbour Staffing',
      hiringFocus: 'Data',
      synthetic: true,
      creatorUserId: ALEX,
    });
    const ledger = createAiCallLedger(reader);
    await ledger.record(entry(gone.id, { requests: 3 }));
    await ledger.record(entry(GULF, { requests: 1 }));

    await workspaces.withWorkspace({ userId: ALEX }, gone.id, (ctx) => workspaces.purgeSyntheticWorkspace(ctx));

    const left = await admin.execute<{ workspace_id: string }>(sql`select workspace_id from workspaces.ai_call_day`);
    expect([...left]).toEqual([{ workspace_id: GULF }]);
  });
});
