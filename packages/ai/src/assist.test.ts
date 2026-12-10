import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiUnavailable, BudgetExceeded, createAiClient, memoryTokenBudget } from './client';
import { SchemaMismatch } from './citations';
import { fakeProvider, type AiProvider } from './providers';
import { LIVE_TASK_ASSIST_SYSTEM } from './prompts/interviews.liveTaskAssist';

// Feature: the live task's AI helper (AIV-P2-056), ADR-006 point 4's named exception. Synthetic cast only
// (docs/00-product/personas.md): Rana Khoury's live task on Senior Product Manager, Payments.

const spans = new InMemorySpanExporter();
beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] }));
});
afterAll(() => {
  trace.disable();
  context.disable();
});
beforeEach(() => spans.reset());

const workspaceId = '0190d4a2-0000-7000-8000-000000000001';
const SCENARIO = 'Declines rose 4 points last week on one issuer. Say what you would check first.';
const REPLY = 'Group them as do-not-honour, insufficient funds and issuer unavailable.';
const ask = {
  workspaceId,
  scenario: SCENARIO,
  turns: [{ prompt: 'What does code 05 mean?', reply: 'Do not honour.' }],
  prompt: 'I am Rana Khoury. Group these decline codes by cause: 05, 51, 91',
  identifiers: { names: ['Rana Khoury'], emails: ['rana@example.com'], phones: [] },
};

/** A provider that records what each call sent and answers `completion`. */
function capturing(completion = JSON.stringify({ reply: REPLY })) {
  const sent: unknown[] = [];
  const base = fakeProvider({ completion });
  const provider: AiProvider = {
    ...base,
    languageModel: (deployment) =>
      new MockLanguageModelV4({
        provider: 'capture',
        modelId: deployment,
        doGenerate: async (options) => {
          sent.push(options.prompt);
          return (base.languageModel(deployment) as MockLanguageModelV4).doGenerate(options);
        },
      }),
  };
  return { sent, provider };
}

describe('Scenario: The assistant knows only the task', () => {
  it("sends the system prompt with the scenario, then this attempt's turns and the prompt, the name replaced", async () => {
    const { sent, provider } = capturing();
    const ai = createAiClient({ provider, budget: memoryTokenBudget() });
    const answer = await ai.assistLiveTask(ask);
    expect(answer.reply).toBe(REPLY);
    expect(answer.usage.inputTokens).toBeGreaterThan(0);
    // SAFETY: mutation check: appended a "Scoring guide:" block to the system prompt -> this test failed
    expect(sent).toEqual([
      [
        {
          role: 'system',
          content: `${LIVE_TASK_ASSIST_SYSTEM}\n\nThe task, as the interviewer wrote it:\n<task>\n${SCENARIO}\n</task>`,
        },
        { role: 'user', content: [{ type: 'text', text: 'What does code 05 mean?' }] },
        { role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ reply: 'Do not honour.' }) }] },
        {
          role: 'user',
          content: [{ type: 'text', text: 'I am [CANDIDATE]. Group these decline codes by cause: 05, 51, 91' }],
        },
      ],
    ]);
    expect(JSON.stringify(sent)).not.toContain('Rana');
  });
});

describe('Scenario: Prompts and replies never leave the database', () => {
  it('the spans carry the template, its version, the model, tokens and outcome, and no prompt or reply', async () => {
    const { provider } = capturing();
    const ai = createAiClient({ provider, budget: memoryTokenBudget() });
    await ai.assistLiveTask(ask);
    const finished = spans.getFinishedSpans();
    const assist = finished.find((s) => s.name === 'ai assist interviews.liveTaskAssist');
    expect(assist?.attributes).toMatchObject({
      'credalent.ai.task': 'interviews.liveTaskAssist',
      'credalent.ai.template_version': 'interviews.liveTaskAssist@1',
      'credalent.ai.deployment': 'gpt-main',
      'credalent.ai.outcome': 'ok',
    });
    const chat = finished.find((s) => s.name === 'ai chat interviews.liveTaskAssist');
    expect(chat?.attributes['gen_ai.usage.input_tokens']).toBeGreaterThan(0);
    const all = JSON.stringify(finished.map((s) => s.attributes));
    for (const text of ['decline codes', 'Do not honour', 'Group them', 'Rana', 'Declines rose'])
      expect(all).not.toContain(text);
  });

  it('a reply off its schema is rejected, with no output in the error', async () => {
    const ai = createAiClient({
      provider: capturing('{"answer": "Declines rose"}').provider,
      budget: memoryTokenBudget(),
    });
    const error = await ai.assistLiveTask(ask).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SchemaMismatch);
    expect(String((error as Error).message)).not.toContain('Declines');
  });
});

describe('Scenario: The cost cap stops model calls', () => {
  it('a workspace that spent its daily budget gets BudgetExceeded and no model call (fails closed)', async () => {
    const { sent, provider } = capturing();
    const budget = memoryTokenBudget(100);
    await budget.add(workspaceId, new Date().toISOString().slice(0, 10), 100);
    const ai = createAiClient({ provider, budget });
    await expect(ai.assistLiveTask(ask)).rejects.toBeInstanceOf(BudgetExceeded);
    expect(sent).toEqual([]);
  });

  it('a budget store that cannot be read makes no model call', async () => {
    const { sent, provider } = capturing();
    const ai = createAiClient({
      provider,
      budget: { spentToday: () => Promise.reject(new Error('down')), add: async () => undefined },
    });
    await expect(ai.assistLiveTask(ask)).rejects.toBeInstanceOf(AiUnavailable);
    expect(sent).toEqual([]);
  });
});
