import { AiUnavailable, type AiClient } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import { aiOrUnavailable, getAi } from './ai';

// getAi's wiring only: the client echoes its options, the budget store names the pool it was given.
vi.mock('@credalent/ai', async (original) => ({
  ...(await original<typeof import('@credalent/ai')>()),
  providerFromEnv: () => ({}),
  aiServiceFromEnv: () => undefined,
  createAiClient: (options: unknown) => options,
}));
vi.mock('@credalent/workspaces/composition', () => ({
  createAiTokenBudget: (db: unknown) => ({ db }),
  createAiCallLedger: (db: unknown) => ({ db }),
}));
vi.mock('./env', () => ({ env: () => ({ AI_LIGHT_DEPLOYMENT: 'on' }) }));
vi.mock('./db', () => ({ getDb: () => 'main pool', getSideDb: () => 'side pool' }));

// AIV-P1-033: an app with no AI configured must reach the explanation's template, not an error page.
describe('aiOrUnavailable', () => {
  const input = {} as Parameters<AiClient['generateStructured']>[0];

  // SAFETY: mutation check: removed the try/catch around get() -> this test failed (a plain Error escaped, no template)
  it('turns a construction error into AiUnavailable and never repeats its text', async () => {
    const ai = aiOrUnavailable('assessment.explainRanking', () => {
      throw new Error('Invalid configuration, missing or invalid: AZURE_OPENAI_RESOURCE_NAME');
    });
    const error = await Promise.resolve()
      .then(() => ai.generateStructured(input))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiUnavailable);
    expect((error as Error).message).not.toContain('AZURE');
  });

  it('calls the client when it builds', async () => {
    const ai = aiOrUnavailable('assessment.explainRanking', () => ({ generateStructured: async () => 'ok' }) as never);
    expect(await ai.generateStructured(input)).toBe('ok');
  });
});

// AIV-P1-421: charging the budget never waits on the request's pool, which may be the one the request holds.
describe('getAi', () => {
  // SAFETY: mutation check: createAiTokenBudget(getDb()) again -> this test failed ('main pool')
  it('charges the token budget on the side pool', () => {
    expect((getAi() as unknown as { budget: { db: string } }).budget.db).toBe('side pool');
  });

  // AIV-P2-252: the ledger write shares the budget's pool, for the same reason.
  it('writes the AI ledger on the side pool', () => {
    expect((getAi() as unknown as { ledger: { db: string } }).ledger.db).toBe('side pool');
  });

  it('passes the light deployment switch from the validated environment', () => {
    expect((getAi() as unknown as { light: boolean }).light).toBe(true);
  });
});
