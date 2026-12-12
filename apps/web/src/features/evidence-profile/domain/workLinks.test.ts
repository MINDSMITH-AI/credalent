import { describe, expect, it } from 'vitest';
import { addedLinkState, unreadCvLinks } from './workLinks.ts';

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

const link = (over: object) => ({
  sourceId: 's1',
  url: 'https://portfolio.credalent.example/tarek/gone',
  kind: 'link' as const,
  status: 'not_reachable' as const,
  via: 'cv' as const,
  failure: 'not_found' as const,
  ...over,
});

describe('unreadCvLinks (AIV-P1-470)', () => {
  it('lists only the CV links that could not be read, with the reason; the URL for admins and recruiters only', () => {
    const reads = [
      link({}),
      link({ sourceId: 's2', status: 'read', failure: null }),
      link({ sourceId: 's3', via: null }),
      link({ sourceId: 's4', failure: null }),
      {
        sourceId: 's5',
        url: 'https://github.com/example-org/x',
        kind: 'repository' as const,
        status: 'not_accessible' as const,
      },
    ];
    expect(unreadCvLinks(reads, true)).toEqual([
      { sourceId: 's1', url: 'https://portfolio.credalent.example/tarek/gone', reason: 'not_found' },
      { sourceId: 's4', url: 'https://portfolio.credalent.example/tarek/gone', reason: 'unknown' },
    ]);
    expect(unreadCvLinks(reads, false).map((l) => l.url)).toEqual([null, null]);
  });
});
