import type { AuthorshipCheckView } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { authorshipRows, canAskLive, sentRequest, type AuthorshipRow } from './authorshipChecks.ts';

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
    expect(canAskLive(row('check_live', { status: 'draft', sentAt: null }))).toBe(true);
  });

  it('is replaced by the stored request state once one was sent', () => {
    const sent = { status: 'sent', sentAt: '2026-12-08T09:00:00.000Z' } as const;
    expect(canAskLive(row('check_live', sent))).toBe(false);
    expect(sentRequest(sent)).toEqual(sent);
  });

  // AIV-P1-459: a repository with no commit matched counts for nothing until the candidate shows the work live.
  it('is offered for a repository with no commit matched to the candidate', () => {
    expect(canAskLive(row('unmatched'))).toBe(true);
    expect(canAskLive(row('unmatched', { status: 'sent', sentAt: '2026-12-08T09:00:00.000Z' }))).toBe(false);
  });

  it('is never offered for any other outcome', () => {
    for (const outcome of ['own', 'unclear', 'shared', 'small', 'fork', 'checking'] as const)
      expect(canAskLive(row(outcome))).toBe(false);
  });
});
