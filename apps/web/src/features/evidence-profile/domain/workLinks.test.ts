import { describe, expect, it } from 'vitest';
import { addedLinkState, unreadCvLinks } from './workLinks.ts';

describe('addedLinkState (AIV-P1-469)', () => {
  it.each([
    [undefined, 'reading'],
    [{ status: 'pending' as const }, 'reading'],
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
      link({ sourceId: 's6', via: 'portal', failure: 'refused_address' }),
      {
        sourceId: 's5',
        url: 'https://github.com/example-org/x',
        kind: 'repository' as const,
        status: 'not_accessible' as const,
      },
    ];
    expect(unreadCvLinks(reads, true)).toEqual([
      { sourceId: 's1', url: 'https://portfolio.credalent.example/tarek/gone', reason: 'not_found', via: 'cv' },
      { sourceId: 's4', url: 'https://portfolio.credalent.example/tarek/gone', reason: 'unknown', via: 'cv' },
      // A link sent as an answer that the reader refused is listed the same way (AIV-P1-500).
      {
        sourceId: 's6',
        url: 'https://portfolio.credalent.example/tarek/gone',
        reason: 'refused_address',
        via: 'portal',
      },
    ]);
    expect(unreadCvLinks(reads, false).map((l) => l.url)).toEqual([null, null, null]);
  });
});
