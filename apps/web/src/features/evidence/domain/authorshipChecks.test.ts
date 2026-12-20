import type { AuthorshipCheckView } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import {
  authorshipGroups,
  authorshipRows,
  canAskLive,
  category,
  needsReview,
  sentRequest,
  type AuthorshipRow,
} from './authorshipChecks.ts';

// AIV-P1-106. Synthetic cast (docs/00-product/personas.md).
const view = (candidateId: string, sourceId: string, outcome: 'own' | 'check_live'): AuthorshipCheckView => ({
  candidateId,
  sourceId,
  repository: `repo-${sourceId}`,
  check: { outcome, counts: null },
});

describe('authorshipRows', () => {
  it('follows the ranking order, then the stored order, and leaves out anyone not ranked', () => {
    const rows = authorshipRows(
      [view('arjun', 's1', 'own'), view('sara', 's2', 'own'), view('sara', 's3', 'own'), view('other', 's4', 'own')],
      [
        { personId: 'sara', name: 'Sara Al Qahtani' },
        { personId: 'arjun', name: 'Arjun Menon' },
      ],
    );
    expect(rows.map((r) => r.key)).toEqual(['s2', 's3', 's1']);
    expect(rows[0]?.name).toBe('Sara Al Qahtani');
  });
});

const row = (outcome: AuthorshipRow['check']['outcome'], request?: AuthorshipRow['request']): AuthorshipRow => ({
  key: 's',
  candidateId: 'c',
  name: 'Daniel Novak',
  repository: 'support-search',
  check: { outcome, counts: null },
  request,
});

describe('the walk-through action', () => {
  it('is offered for a private or deleted repository with no request sent, and for a draft', () => {
    expect(canAskLive(row('check_live'))).toBe(true);
    expect(canAskLive(row('check_live', { status: 'none' }))).toBe(true);
    expect(canAskLive(row('check_live', { status: 'draft', sentAt: null, state: 'draft' }))).toBe(true);
  });

  it('is replaced by the stored request state once one was sent', () => {
    const sent = { status: 'sent', sentAt: '2026-12-08T09:00:00.000Z', state: 'sentByEmail' } as const;
    expect(canAskLive(row('check_live', sent))).toBe(false);
    expect(sentRequest(sent)).toEqual(sent);
  });

  // AIV-P1-459: a repository with no commit matched counts for nothing until the candidate shows the work live.
  it('is offered for a repository with no commit matched to the candidate', () => {
    expect(canAskLive(row('unmatched'))).toBe(true);
    expect(
      canAskLive(row('unmatched', { status: 'sent', sentAt: '2026-12-08T09:00:00.000Z', state: 'sentByEmail' })),
    ).toBe(false);
  });

  it('is never offered for any other outcome', () => {
    for (const outcome of ['own', 'unclear', 'shared', 'small', 'fork', 'checking'] as const)
      expect(canAskLive(row(outcome))).toBe(false);
  });
});

const at = (candidateId: string, outcome: AuthorshipRow['check']['outcome'], request?: AuthorshipRow['request']) => ({
  ...row(outcome, request),
  candidateId,
});

describe('authorshipGroups', () => {
  it('groups the reads by candidate in order, counting the walkthroughs still to ask for', () => {
    const groups = authorshipGroups([
      at('maria', 'unmatched'),
      at('daniel', 'check_live', { status: 'sent', sentAt: null, state: 'sentByEmail' }),
      at('maria', 'check_live'),
      at('maria', 'own'),
    ]);
    expect(groups.map((g) => [g.candidateId, g.rows.length, g.actions])).toEqual([
      ['maria', 3, 2],
      ['daniel', 1, 0],
    ]);
  });

  it('names five kinds of read, and only unclear, unavailable and forked ones need review', () => {
    const outcomes = ['own', 'shared', 'small', 'unclear', 'unmatched', 'check_live', 'fork', 'checking'] as const;
    expect(outcomes.map((o) => category(row(o)))).toEqual([
      'attributable',
      'attributable',
      'attributable',
      'unclear',
      'unclear',
      'unavailable',
      'fork',
      'checking',
    ]);
    expect(outcomes.filter((o) => needsReview(row(o)))).toEqual(['unclear', 'unmatched', 'check_live', 'fork']);
  });
});
