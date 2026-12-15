import type { AuthorshipCheck, AuthorshipCheckView } from '@credalent/evidence';
import type { RequestLine } from '@/features/job-evidence/domain/jobEvidence.ts';

// The Evidence page's "Authorship checks" (AIV-P1-106): one line per repository read, from what the reader stored.
// Pure. Nothing here reads or changes a score, stage, rank or visibility.

/** A ranked candidate of the Evidence page: who a repository read belongs to, and where their request stands. */
export type AuthorshipPerson = { personId: string; name: string | null; request?: RequestLine | undefined };

export type AuthorshipRow = {
  /** The read's source id: opaque, never shown. */
  key: string;
  candidateId: string;
  name: string | null;
  repository: string;
  check: AuthorshipCheck;
  /** The candidate's request on this job; absent for a member who may not read requests. */
  request: RequestLine | undefined;
};

export type AuthorshipChecksData = { status: 'ready'; rows: AuthorshipRow[] } | { status: 'error' };

/** The rows in ranking order, then as stored; a read of someone not in `people` is not shown. */
export function authorshipRows(views: readonly AuthorshipCheckView[], people: readonly AuthorshipPerson[]) {
  return people.flatMap((person) =>
    views
      .filter((view) => view.candidateId === person.personId)
      .map((view): AuthorshipRow => ({
        key: view.sourceId,
        candidateId: person.personId,
        name: person.name,
        repository: view.repository,
        check: view.check,
        request: person.request,
      })),
  );
}

/** A request already sent shows its stored state instead of an action; a draft was never sent, so the action stays. */
export const sentRequest = (request: RequestLine | undefined) =>
  request && request.status !== 'none' && request.status !== 'draft' ? request : null;

/**
 * Where "Ask them to walk through it live" belongs: a repository that cannot be read, or one with no commit matched to
 * the candidate (AIV-P1-459), so nothing of it counts until they show the work.
 */
export const offersLive = (row: AuthorshipRow) =>
  row.check.outcome === 'check_live' || row.check.outcome === 'unmatched';

/** The action itself: only where `offersLive`, and no request was sent. */
export const canAskLive = (row: AuthorshipRow) => offersLive(row) && sentRequest(row.request) === null;

/**
 * What a read says, in five kinds: work attributable to the candidate (own, shared or a small share), authorship
 * unclear, a repository that cannot be read, a fork, or a read still running. None of them says anyone was dishonest.
 */
export type AuthorshipCategory = 'attributable' | 'unclear' | 'unavailable' | 'fork' | 'checking';
const CATEGORY: Record<AuthorshipRow['check']['outcome'], AuthorshipCategory> = {
  own: 'attributable',
  shared: 'attributable',
  small: 'attributable',
  unclear: 'unclear',
  unmatched: 'unclear',
  check_live: 'unavailable',
  fork: 'fork',
  checking: 'checking',
};
export const category = (row: AuthorshipRow) => CATEGORY[row.check.outcome];

/** A read a person should look at: unclear, unavailable or a fork. */
export const needsReview = (row: AuthorshipRow) => ['unclear', 'unavailable', 'fork'].includes(category(row));

/** The reads by candidate, in the rows' order, with how many offer the live walkthrough still to ask for. */
export function authorshipGroups(rows: readonly AuthorshipRow[]) {
  const groups = new Map<
    string,
    { candidateId: string; name: string | null; rows: AuthorshipRow[]; actions: number }
  >();
  for (const row of rows) {
    const group = groups.get(row.candidateId) ?? { candidateId: row.candidateId, name: row.name, rows: [], actions: 0 };
    group.rows.push(row);
    if (canAskLive(row)) group.actions++;
    groups.set(row.candidateId, group);
  }
  return [...groups.values()];
}
