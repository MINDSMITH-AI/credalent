import { describe, expect, it } from 'vitest';
import { addedLinkState } from './workLinks.ts';

describe('addedLinkState (AIV-P1-469)', () => {
  it.each([
    [undefined, 'reading'],
    [{ status: 'pending' as const }, 'reading'],
    [{ status: 'failed' as const }, 'reading'],
    [{ status: 'read' as const }, 'read'],
    [{ status: 'fork' as const }, 'fork'],
    [{ status: 'not_accessible' as const }, 'notRead'],
    [{ status: 'not_reachable' as const }, 'notRead'],
  ])('%o reads %s', (read, state) => {
    expect(addedLinkState(read)).toBe(state);
  });
});
