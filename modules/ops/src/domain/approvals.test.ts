import { describe, expect, it } from 'vitest';
import { APPROVAL_TTL_MS, expiresAt, inputHash } from './approvals.ts';

// AIV-P2-200: what binds a request to its input, and how long it stays open.
describe('inputHash', () => {
  it('is the same whatever the key order, at every depth', () => {
    expect(inputHash({ workspaceId: 'w1', change: 'suspend', nested: { a: 1, b: [1, { x: 1, y: 2 }] } })).toBe(
      inputHash({ nested: { b: [1, { y: 2, x: 1 }], a: 1 }, change: 'suspend', workspaceId: 'w1' }),
    );
  });

  it('differs for another workspace, another value or another list order', () => {
    const base = inputHash({ workspaceId: 'w1', keys: ['a', 'b'] });
    expect(inputHash({ workspaceId: 'w2', keys: ['a', 'b'] })).not.toBe(base);
    expect(inputHash({ workspaceId: 'w1', keys: ['b', 'a'] })).not.toBe(base);
  });
});

describe('expiresAt', () => {
  it('is 24 hours after the request was asked, on the clock passed in', () => {
    expect(APPROVAL_TTL_MS).toBe(86_400_000);
    expect(expiresAt(new Date('2026-12-26T09:00:00.000Z'))).toEqual(new Date('2026-12-27T09:00:00.000Z'));
  });
});
