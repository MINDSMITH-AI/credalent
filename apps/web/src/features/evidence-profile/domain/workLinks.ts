import type { WorkLinkRead } from '@credalent/evidence';

type LinkRead = Extract<WorkLinkRead, { kind: 'link' }>;

// AIV-P1-469: a link a member added by hand, as the profile lists it: "Linked by you on 12 Dec · Reading…", then the
// read's result. Pure: the read is matched to the link on the server.

/** Where the link's read stands; no read yet (its event still in the outbox) is reading too. */
export type AddedLinkState = 'reading' | 'read' | 'fork' | 'notRead';

// shortcut: a link read whose message was dead-lettered stays `pending`, so it says "Reading…" for good; show it as
// not read once the worker records a dead-lettered read (as cv_parse does past PARSE_GIVE_UP_MS).
export function addedLinkState(read: Pick<WorkLinkRead, 'status'> | undefined): AddedLinkState {
  if (!read || read.status === 'pending') return 'reading';
  if (read.status === 'read') return 'read';
  return read.status === 'fork' ? 'fork' : 'notRead';
}

/** One added link on the profile. `url` is null for a hiring owner or interviewer (AGENTS.md 1.9); `by` null once gone. */
export type AddedLink = {
  sourceId: string;
  url: string | null;
  by: string | null;
  mine: boolean;
  /** ISO. */
  at: string;
  state: AddedLinkState;
};

/**
 * A work link written in the CV that could not be read (AIV-P1-470): "Link listed, could not be read: {reason}". It counts
 * zero; `reason` is `unknown` for a read from before reasons were kept. `url` is null for a job-scoped member.
 */
export type CvLink = {
  sourceId: string;
  url: string | null;
  reason: NonNullable<LinkRead['failure']> | 'unknown';
  /** `portal`: a link the candidate sent as an answer (AIV-P1-500), listed the same way but not asked about again. */
  via: NonNullable<LinkRead['via']>;
};

/** The CV's links, and the links sent as answers, that could not be read, in the order they were queued (CV order). */
export function unreadCvLinks(reads: readonly WorkLinkRead[], seesLinks: boolean): CvLink[] {
  return reads.flatMap((read) =>
    read.kind === 'link' && (read.via === 'cv' || read.via === 'portal') && read.status === 'not_reachable'
      ? [
          {
            sourceId: read.sourceId,
            url: seesLinks ? read.url : null,
            reason: read.failure ?? 'unknown',
            via: read.via,
          },
        ]
      : [],
  );
}
