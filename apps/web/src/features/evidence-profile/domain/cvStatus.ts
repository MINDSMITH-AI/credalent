import type { CvStatusView } from '@credalent/evidence';
import type { FeatureLock } from '../../shell/domain/featureLock.ts';
import { z } from 'zod';

/**
 * Where a candidate's CV is on its way to a score (AIV-P1-165 §7), as the ranking row and the profile say it. Every
 * state has its own words and icon, so a CV is never left as "Not yet scored" with no reason.
 */
export type CvState =
  | 'reading'
  | 'waiting'
  | 'unreadable'
  | 'refused'
  /** Picked, read, and not assessed: the CV shows no name, so a person types it first (AIV-P2-251). */
  | 'needs_name'
  | 'failed'
  /** Waited too long for a read with no result (AIV-P1-705): "CV not read yet", never "could not be read". */
  | 'stuck'
  | 'assessing'
  | 'couldNotAssess'
  | 'notAssessedRefused'
  | 'noCv'
  | 'received'
  | 'afterApproval'
  | 'nothingFound'
  /** Held (AIV-P2-160): only the CV has been read; a person picks who is assessed. */
  | 'notAssessed'
  | 'budgetUsed'
  /** The plan's monthly evidence checks are used up: the check has not run (ADR-023 point 5). */
  | 'notInspected';

/**
 * What "Try again" re-runs: the CV's read (AIV-P1-134) or the candidate's failed assessment for the job; or what a
 * scored row's "Re-assess" re-runs: the candidate's assessment for the job. Opaque ids only.
 */
export const retrySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('cv'), sourceId: z.uuid(), jobId: z.uuid() }),
  z.strictObject({ kind: z.literal('mapping'), candidateId: z.uuid(), jobId: z.uuid() }),
  z.strictObject({ kind: z.literal('reassess'), candidateId: z.uuid(), jobId: z.uuid() }),
]);
export type RetryTarget = z.infer<typeof retrySchema>;
/** A lock (`quota_reached`, the key): the month's evidence checks are used up (AIV-P5-043); nothing was queued. */
export type RetryResult =
  { ok: true } | { ok: false; error: 'invalid' | 'refused' | 'failed' } | ({ ok: false } & FeatureLock);

/** What a CV's "Try again" shows: whether a retry is running, and a refusal or failure to say beside it. */
export type CvRetryView = {
  pending: boolean;
  /** The last retry's refusal or failure, for that CV only. */
  problemFor(target: RetryTarget): 'refused' | 'failed' | 'quota_reached' | null;
  /** A scored row's "Re-assess" went through: the row says so while the page refreshes for the new score. */
  queuedFor(target: RetryTarget): boolean;
  onRetry(target: RetryTarget): void;
};

/** One key per CV and job a retry is for, so a problem shows beside its own row only; the kind keeps a re-assess
 * apart from a failed assessment's retry for the same candidate and job. */
export const retryKey = (target: RetryTarget) =>
  target.kind === 'cv' ? target.sourceId : `${target.kind}:${target.candidateId}:${target.jobId}`;

/**
 * A not-yet-scored candidate's CV: its state and, for an admin or recruiter, what "Try again" or "Re-assess" re-runs,
 * and for a CV that could not be read the address of a message asking for another (AIV-P1-468).
 */
export type CvView = {
  state: CvState;
  retry: RetryTarget | null;
  anotherCv?: string;
  held?: true;
  /** `needs_name` and the name was typed since: only "Re-assess" is left to do (AIV-P1-800). */
  named?: true;
  /** `nothingFound` with lines read that could not be used (AIV-P1-782): said instead of "found nothing". */
  uncited?: number;
};

/** An applicant whose CV has no finished read yet, or none that worked (AIV-P1-705): shown waiting, with no number. */
const NOT_READ: readonly CvState[] = [
  'reading',
  'received',
  'waiting',
  'needs_name',
  'stuck',
  'unreadable',
  'refused',
  'failed',
];
export const notReadCv = (cv: CvView) => NOT_READ.includes(cv.state);

/** CVs that gave nothing to read (AIV-P1-468): never counted as read against the competencies. */
export const UNREAD: readonly CvState[] = ['unreadable', 'refused', 'failed'];

/**
 * Nothing a result citing nothing can rest on: no CV on record, or one that gave nothing to read. Someone assessed on
 * other evidence with no CV and nothing cited reads "not assessed yet" too: there is nothing of theirs to show for it.
 */
export const gaveNothing = (s: Pick<CvStatusView, 'cv' | 'mappingFailed'>) =>
  !s.mappingFailed && (!s.cv || (!s.cv.stuck && [...UNREAD, 'needs_name'].includes(s.cv.status)));

/**
 * The ranking's results that count as assessed (AIV-P1-776): a result citing nothing whose CV gave nothing to read, or
 * with no CV at all (AIV-P1-782), is not one, so that person reads as not assessed yet. A score stands however their
 * newest CV reads.
 */
export function assessedResults<R extends { candidateId: string; notYetScored: boolean }>(
  results: readonly R[],
  statuses: readonly (Pick<CvStatusView, 'cv' | 'mappingFailed'> & { candidateId?: string })[],
): R[] {
  const unread = new Set(statuses.flatMap((s) => (gaveNothing(s) ? [s.candidateId] : [])));
  return results.filter((r) => !r.notYetScored || !unread.has(r.candidateId));
}

/**
 * "3 of 4 read against the 8 competencies · 1 could not be read" (AIV-P1-468), the `ranking.simple.analysedDetail`
 * values: read is a candidate with an assessment result whose CV did give something to read; could not be read, one
 * whose CV gave nothing, result or not (AIV-P1-776). The job never says every CV was read when one was not.
 */
export function readTally(people: readonly { read: boolean; cv: CvState | null | undefined }[]) {
  const notRead = (p: (typeof people)[number]) => !!p.cv && UNREAD.includes(p.cv);
  const count = people.filter((p) => p.read && !notRead(p)).length;
  const unread = people.filter(notRead).length;
  return { count, total: people.length, unread, all: count === people.length && count > 0 ? 'yes' : 'no' } as const;
}

/** A CV "being assessed" while the month's checks are used up is waiting, not running (AIV-P5-043). */
// shortcut: a re-run already counted (a new guide) still runs, yet reads "Not inspected yet" with no live refresh until
// reload; ask per person (`usesEvidenceCheck`) if recruiters find it misleading.
export const waitingAtQuota = (view: CvView): CvView =>
  view.state === 'assessing' ? { ...view, state: 'notInspected' } : view;

/** States that end without anyone acting: the page refreshes itself while any CV is in one. */
export const IN_PROGRESS: readonly CvState[] = ['reading', 'assessing', 'received'];
// SAFETY: a held person's CV never makes a page poll or count as being assessed (AIV-P2-161).
export const inProgressCv = (cv: CvView) => !cv.held && IN_PROGRESS.includes(cv.state);

/** How often the ranking and a profile refresh while a CV is read or assessed. */
export const LIVE_REFRESH_MS = 5000;
/** How long a page keeps refreshing itself on its own; a reload starts it again (review finding X6). */
export const LIVE_REFRESH_LIMIT_MS = 15 * 60_000;
/**
 * How long a re-assessed row says it is assessed again (AIV-P1-260): a re-assess with no new evidence stores no new
 * score, so the row's score time never changes. Not measured on dev yet.
 */
export const REASSESS_WAIT_MS = 2 * 60_000;

/**
 * The state of a candidate not yet scored on the job's approved rubric. A failed mapping wins: the CV was read, so
 * its parse status no longer explains anything. A mapping the content filter refused offers no retry (AIV-P1-167): it
 * would be refused again, and the server refuses it too. `mayRetry` is the server's answer (admins and recruiters, on a
 * job that is not closed: AIV-P1-725).
 */
export function cvView(
  {
    candidateId,
    cv,
    mappingFailed,
    nothingFound,
    uncited,
    cvReceived,
    arrivalStuck,
    unnamed,
    held,
  }: CvStatusView & {
    cvReceived: boolean;
    /** The CV arrived too long ago for a read that never started (AIV-P1-705). */
    arrivalStuck?: boolean;
    /** No name on record: a CV that showed none would stop at the same place again, so no "Re-assess" yet. */
    unnamed?: boolean;
    held?: true | undefined;
  },
  job: { jobId: string; rubricApproved: boolean },
  mayRetry: boolean,
): CvView {
  const read: CvState =
    mappingFailed === 'refused'
      ? 'notAssessedRefused'
      : mappingFailed
        ? mappingFailed === 'budget'
          ? 'budgetUsed'
          : 'couldNotAssess'
        : !cv
          ? // SAFETY: an applicant with no file never reads as "being read", and a CV that arrived never reads as missing.
            // shortcut: an arrival the worker never took says "CV not read yet" with no "Try again" on every page,
            // as there is no source to retry; queue the arrival's CV again from intake when pilot data shows arrivals
            // with files and no CV source.
            cvReceived
            ? arrivalStuck
              ? 'stuck'
              : 'received'
            : 'noCv'
          : cv.status === 'pending'
            ? 'reading'
            : // Read while held (AIV-P2-251): the CV is read, whoever has still to be picked.
              cv.status === 'parsed' || cv.status === 'read'
              ? job.rubricApproved
                ? nothingFound
                  ? 'nothingFound'
                  : 'assessing'
                : 'afterApproval'
              : cv.stuck
                ? 'stuck'
                : cv.status;
  // Nothing runs for a held person, so no state may say or promise that it does.
  const state = held && ['assessing', 'afterApproval', 'nothingFound'].includes(read) ? 'notAssessed' : read;
  const retry: RetryTarget | null = !mayRetry
    ? null
    : (state === 'failed' || state === 'stuck') && cv
      ? { kind: 'cv', sourceId: cv.sourceId, jobId: job.jobId }
      : state === 'couldNotAssess' || state === 'budgetUsed'
        ? { kind: 'mapping', candidateId, jobId: job.jobId }
        : // A CV read with nothing found, or one with no text to read, is assessed again by a person's "Re-assess" (AIV-P1-468).
          (state === 'nothingFound' || state === 'unreadable' || (state === 'needs_name' && !unnamed)) &&
            job.rubricApproved &&
            !held
          ? { kind: 'reassess', candidateId, jobId: job.jobId }
          : null;
  return {
    state,
    retry,
    ...(state === 'needs_name' && !unnamed && { named: true as const }),
    ...(held && { held }),
    ...(state === 'nothingFound' && uncited && { uncited }),
  };
}
