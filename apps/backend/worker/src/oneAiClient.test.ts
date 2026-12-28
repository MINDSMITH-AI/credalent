import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// AIV-P1-423: the circuit breaker lives in the client, so two clients trip alone and the model gets more retries than
// intended. main.ts starts a process when imported, so this reads it.
// SAFETY: mutation check: one handler given its own createAiClient again -> this test failed.
describe('the worker builds one AI client', () => {
  it('has the shared one and the catalogue eval, which spends its own budget', () => {
    const source = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    expect(source.match(/createAiClient\(\{/g)).toHaveLength(2);
  });
});
