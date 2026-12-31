import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from '@credalent/observability';
import { cited } from './citations';
import {
  AI_CALL_COUNTERS,
  AiUnavailable,
  BudgetExceeded,
  ContentFiltered,
  createAiClient,
  MAX_SOURCE_CHARS,
  memoryTokenBudget,
  recordFallback,
  SourceTooLong,
  templateVersionOf,
  type AiLedgerEntry,
} from './client';
import type { AiProvider } from './providers';
import type { AiService } from './service';

// Feature: AI calls are counted where the operator console can read them (AIV-P2-252). Synthetic data only.

const workspaceId = '0190d4a2-0000-7000-8000-000000000001';
const READY = JSON.stringify({ ready: true });
type Step =
  { text?: string; input?: number; output?: number; cached?: number | undefined } | { status: number; body?: string };

/** A model that plays `steps` in order, one per attempt, with exactly the tokens each names. */
function scripted(steps: Step[]): AiProvider {
  const left = [...steps];
  return {
    languageModel: (deployment) =>
      new MockLanguageModelV4({
        provider: 'fake',
        modelId: deployment,
        doGenerate: async () => {
          const step = left.shift() ?? {};
          if ('status' in step)
            throw new APICallError({
              message: `fake ${step.status}`,
              url: 'https://fake.credalent.example',
              requestBodyValues: {},
              statusCode: step.status,
              ...(step.body !== undefined && { responseBody: step.body }),
            });
          const { text = READY, input = 100, output = 10 } = step;
          return {
            content: [{ type: 'text', text }],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
              inputTokens: {
                total: input,
                noCache: undefined,
                cacheRead: 'cached' in step ? step.cached : 0,
                cacheWrite: 0,
              },
              outputTokens: { total: output, text: output, reasoning: 0 },
            },
            warnings: [],
          };
        },
      }),
  };
}

function setup(steps: Step[], options: Partial<Parameters<typeof createAiClient>[0]> = {}) {
  const entries: AiLedgerEntry[] = [];
  const ai = createAiClient({
    provider: scripted(steps),
    budget: memoryTokenBudget(),
    ledger: { record: async (entry) => void entries.push(entry) },
    now: () => Date.parse('2027-01-05T23:59:00Z'),
    sleep: async () => {},
    ...options,
  });
  return { ai, entries };
}

const draft = {
  task: 'jobs.draftCompetencies',
  workspaceId,
  promptVersion: 'test.ready@1',
  system: 'You check readiness.',
  prompt: 'Draft competencies for a data engineer.',
  schema: z.object({ ready: z.boolean() }),
  sources: [],
} as const;
const zero = Object.fromEntries(AI_CALL_COUNTERS.map((counter) => [counter, 0]));
const key = {
  workspaceId,
  day: '2027-01-05',
  task: 'jobs.draftCompetencies',
  templateVersion: templateVersionOf('test.ready@1'),
  deployment: 'gpt-main',
};

const S1 = { id: 'S1', kind: 'job_description', text: 'Owns the payments data platform.' } as const;
const listed = {
  ...draft,
  schema: z.object({ items: z.array(cited(z.object({ text: z.string() }))) }),
  sources: [S1],
};
const items = (...quotes: string[]) =>
  JSON.stringify({ items: quotes.map((quote) => ({ text: 'x', citations: [{ sourceId: 'S1', quote }] })) });

/** The Python AI service's answer: its own usage, with no cached count. */
const answering: AiService = async () => ({ output: READY, usage: { inputTokens: 900, outputTokens: 100 } });

afterEach(() => vi.restoreAllMocks());

describe('Scenario: One request adds one count', () => {
  it('writes one entry with the request, its answer, its tokens and its list-price estimate', async () => {
    const { ai, entries } = setup([{ input: 4000, cached: 3000, output: 500 }]);
    await ai.generateStructured({ ...draft, catalogueVersion: 7 });
    // The template version has no catalogue part: 4,000 input with 3,000 cached and 500 output on gpt-main is 1,500 micro-dollars.
    expect(entries).toEqual([
      {
        ...zero,
        ...key,
        requests: 1,
        answers: 1,
        answered: 1,
        inputTokens: 4000,
        cachedInputTokens: 3000,
        cacheReportedInputTokens: 4000,
        outputTokens: 500,
        costMicros: 1500,
      },
    ]);
  });

  it('holds only counters and the five things they are summed by: no job, person or text', async () => {
    const { ai, entries } = setup([{}]);
    await ai.generateStructured({ ...draft, jobId: '0190d4a2-0000-7000-8000-0000000000b1' });
    expect(Object.keys(entries[0] ?? {}).toSorted()).toEqual([...AI_CALL_COUNTERS, ...Object.keys(key)].toSorted());
    expect(JSON.stringify(entries)).not.toMatch(/0000000000b1|data engineer|readiness/);
  });

  // SAFETY: mutation check: took the day when the entry is written -> this test failed
  it('files a request that ends after midnight UTC under the day it began, as the budget charges it', async () => {
    const now = vi
      .fn<() => number>()
      .mockReturnValueOnce(Date.parse('2027-01-05T23:59:59Z'))
      .mockReturnValue(Date.parse('2027-01-06T00:00:30Z'));
    const { ai, entries } = setup([{}], { now });
    await ai.generateStructured(draft);
    expect(entries[0]?.day).toBe('2027-01-05');
  });

  it('counts a cached count of zero as reported, and one not reported as not', async () => {
    const reported = setup([{ input: 800, cached: 0 }]);
    await reported.ai.generateStructured(draft);
    expect(reported.entries[0]).toMatchObject({
      inputTokens: 800,
      cachedInputTokens: 0,
      cacheReportedInputTokens: 800,
    });

    const silent = setup([{ input: 800, cached: undefined }]);
    await silent.ai.generateStructured(draft);
    expect(silent.entries[0]).toMatchObject({ inputTokens: 800, cachedInputTokens: 0, cacheReportedInputTokens: 0 });
  });

  it('names the deployment that ran: gpt-light for a light task where it exists', async () => {
    const { ai, entries } = setup([{}], { light: true });
    await ai.generateStructured({ ...draft, task: 'jobs.detectDomain' });
    expect(entries[0]).toMatchObject({ task: 'jobs.detectDomain', deployment: 'gpt-light', answered: 1 });
  });

  it("counts the Python AI service's answer, which reports no cached count", async () => {
    const { ai, entries } = setup([], { service: answering });
    await ai.generateStructured({
      ...draft,
      task: 'assistant.answer',
      identifiers: { names: ['Sara Al Qahtani'], emails: [], phones: [] },
    });
    expect(entries[0]).toMatchObject({
      task: 'assistant.answer',
      answers: 1,
      answered: 1,
      inputTokens: 900,
      cachedInputTokens: 0,
      cacheReportedInputTokens: 0,
      outputTokens: 100,
    });
  });

  it("counts the candidate's live-task helper under its own template version", async () => {
    const { ai, entries } = setup([{ text: JSON.stringify({ reply: 'Do not honour.' }), input: 300, output: 20 }]);
    await ai.assistLiveTask({
      workspaceId,
      scenario: 'Declines rose.',
      turns: [],
      prompt: 'What does code 05 mean?',
      identifiers: { names: ['Rana Malik'], emails: [], phones: [] },
    });
    expect(entries).toEqual([
      expect.objectContaining({
        task: 'interviews.liveTaskAssist',
        templateVersion: 'interviews.liveTaskAssist@1',
        deployment: 'gpt-main',
        requests: 1,
        answers: 1,
        answered: 1,
        inputTokens: 300,
        outputTokens: 20,
      }),
    ]);
  });
});

describe('Scenario Outline: Every outcome is counted', () => {
  const refused = JSON.stringify({ error: { code: 'content_filter', innererror: { content_filter_result: {} } } });
  it.each([
    ['the first answer fails the schema', () => setup([{ text: '{}' }, {}]), draft, undefined, 'rejectedSchema'],
    [
      'the first answer cites a quote not in its source',
      () => setup([{ text: items('Owns the fraud platform.') }, { text: items('Owns the payments data platform.') }]),
      listed,
      undefined,
      'rejectedCitation',
    ],
    [
      "Azure's content filter refuses the text",
      () => setup([{ status: 400, body: refused }]),
      draft,
      ContentFiltered,
      'contentFiltered',
    ],
    [
      'the daily token budget is spent',
      () => setup([], { budget: memoryTokenBudget(0) }),
      draft,
      BudgetExceeded,
      'budgetRefused',
    ],
    [
      'the model cannot be reached after three tries',
      () => setup([{ status: 503 }, { status: 503 }, { status: 503 }]),
      draft,
      AiUnavailable,
      'unavailable',
    ],
    [
      'a source is too long, so nothing is sent',
      () => setup([]),
      { ...draft, sources: [{ ...S1, text: 'x'.repeat(MAX_SOURCE_CHARS + 1) }] },
      SourceTooLong,
      'tooLong',
    ],
  ] as const)('%s', async (_, make, request, error, counter) => {
    const { ai, entries } = make();
    const asked = ai.generateStructured(request as typeof draft);
    if (error) await expect(asked).rejects.toBeInstanceOf(error);
    else await asked;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ requests: 1, [counter]: 1 });
    // One ending each: no other way a request can end is counted beside it.
    const endings = ['contentFiltered', 'budgetRefused', 'unavailable', 'tooLong'] as const;
    expect(endings.filter((ending) => entries[0]?.[ending])).toEqual(error ? [counter] : []);
    // A request that got no answer spent nothing.
    if (error) expect(entries[0]).toMatchObject({ answers: 0, answered: 0, inputTokens: 0, costMicros: 0 });
  });

  it('counts both rejected answers of a request that is never accepted, and no accepted answer', async () => {
    const { ai, entries } = setup([{ text: '{}' }, { text: '{}' }]);
    await expect(ai.generateStructured(draft)).rejects.toThrow();
    expect(entries).toEqual([
      expect.objectContaining({ requests: 1, answers: 2, answered: 0, rejectedSchema: 2, secondAsks: 1 }),
    ]);
  });

  it('counts the list elements dropped for a quote not in its source', async () => {
    const { ai, entries } = setup([{ text: items('Owns the payments data platform.', 'Owns the fraud platform.') }]);
    await ai.generateStructured({ ...listed, dropInvalidCitations: true });
    expect(entries[0]).toMatchObject({ answered: 1, droppedCitations: 1, rejectedCitation: 0 });
  });
});

describe('Scenario: A rejected answer is paid for and counted', () => {
  // SAFETY: mutation check: stopped counting an answer in call (counts.answers never raised) -> this test failed
  it('holds 1 request, 2 answers, 1 answered and 1 second ask, with the tokens and cost of both', async () => {
    const { ai, entries } = setup([
      { text: '{}', input: 1000, cached: 0, output: 50 },
      { input: 1200, cached: 1000, output: 60 },
    ]);
    await ai.generateStructured(draft);
    expect(entries).toEqual([
      {
        ...zero,
        ...key,
        requests: 1,
        answers: 2,
        answered: 1,
        rejectedSchema: 1,
        secondAsks: 1,
        inputTokens: 2200,
        cachedInputTokens: 1000,
        cacheReportedInputTokens: 2200,
        outputTokens: 110,
        // (1,000 x 0.40 + 50 x 1.60) + (200 x 0.40 + 1,000 x 0.10 + 60 x 1.60) micro-dollars.
        costMicros: 480 + 276,
      },
    ]);
  });
});

describe('Scenario: A template shown in place of an answer', () => {
  it('counts a fallback for its task, with no version or deployment, in the ledger of the process', async () => {
    const { entries } = setup([]);
    await recordFallback('assessment.explainRanking', workspaceId, '0190d4a2-0000-7000-8000-0000000000b1');
    expect(entries).toEqual([
      {
        ...zero,
        workspaceId,
        day: new Date().toISOString().slice(0, 10),
        task: 'assessment.explainRanking',
        templateVersion: 'none',
        deployment: 'none',
        fallbacks: 1,
      },
    ]);
  });
});

describe('Scenario: The ledger cannot be written', () => {
  // SAFETY: mutation check: removed the catch from writeLedger -> this test and the next failed
  it('still answers and charges the budget, and logs the task alone', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
    const budget = memoryTokenBudget();
    const { ai } = setup([{ input: 700, output: 30 }], {
      budget,
      ledger: {
        record: async () => {
          throw new Error(`insert into workspaces.ai_call_day failed: params ${workspaceId}, Draft competencies`);
        },
      },
    });
    await expect(ai.generateStructured(draft)).resolves.toEqual({ ready: true });
    expect((await budget.spentToday(workspaceId, '2027-01-05')).spent).toBe(730);
    expect(warn.mock.calls).toEqual([[{ 'credalent.ai.task': 'jobs.draftCompetencies' }, 'ai ledger write failed']]);
  });

  it('does not turn a failed request into another error', async () => {
    vi.spyOn(log, 'warn').mockImplementation(() => {});
    const { ai } = setup([], {
      budget: memoryTokenBudget(0),
      ledger: { record: () => Promise.reject(new Error('down')) },
    });
    await expect(ai.generateStructured(draft)).rejects.toBeInstanceOf(BudgetExceeded);
  });

  it('writes nothing, and fails nothing, for a client built without a ledger', async () => {
    const ai = createAiClient({ provider: scripted([{}]), budget: memoryTokenBudget() });
    await expect(ai.generateStructured(draft)).resolves.toEqual({ ready: true });
  });
});
