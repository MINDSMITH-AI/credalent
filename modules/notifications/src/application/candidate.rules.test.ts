import { describe, expect, it, vi } from 'vitest';
import { candidateEvents } from '../domain/candidate.ts';
import { candidateInbox, type CandidateStore } from './candidate.ts';

const sync = async (enabled: boolean, enabledAt: Date | null = null) => {
  const insert = vi.fn(async () => {});
  const store = { all: async () => [], rule: async () => ({ enabled, wordingId: null, enabledAt }), insert };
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

  it('a rule turned on again lists nothing that happened meanwhile', async () => {
    expect([await sync(true, new Date(1)), await sync(true, new Date(0))]).toEqual([0, 1]);
  });
});

it('lists an operator message as its own row, good to know (AIV-P2-190)', () => {
  const at = new Date(0);
  expect(candidateEvents([], [], [{ id: 'm', kind: 'act_now', sentAt: at }])).toMatchObject([
    { subject: 'message', refId: 'm', at },
  ]);
});
