import { describe, expect, it, vi } from 'vitest';
import { candidateInbox, type CandidateStore } from './candidate.ts';

const sync = async (enabled: boolean) => {
  const insert = vi.fn(async () => {});
  const store = { all: async () => [], rule: async () => ({ enabled, wordingId: null }), insert };
  await candidateInbox(store as unknown as CandidateStore, 'account', () => new Date(0)).sync([
    {
      key: 'received:a',
      version: '1',
      subject: 'received',
      kind: 'good_to_know',
      refId: 'a',
      applicationId: 'a',
      at: new Date(0),
    },
  ]);
  return insert.mock.calls.length;
};

describe("a candidate's automatic rules", () => {
  // SAFETY: mutation check: removed `if (!enabled) continue` -> this test failed
  it('a rule turned off adds no row', async () => {
    expect([await sync(true), await sync(false)]).toEqual([1, 0]);
  });
});
