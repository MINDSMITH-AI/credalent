import type { CvStatusView, RereadPlan } from '@credalent/evidence';
import { z } from 'zod';

/** Which CV "Re-read CV and links" is for (AIV-P1-703): one stored CV, or the candidate's newest. Opaque ids only. */
export const rereadSchema = z.strictObject({
  candidateId: z.uuid(),
  jobId: z.uuid(),
  sourceId: z.uuid().optional(),
});
export type RereadTarget = z.infer<typeof rereadSchema>;
export const rereadKey = ({ candidateId, jobId, sourceId = '' }: RereadTarget) => `${candidateId}:${jobId}:${sourceId}`;

/** A CV that may be read again, and how its latest read stands on the server. */
export type RereadState = {
  target: RereadTarget;
  running: boolean;
  /** ISO time the latest read was asked for. */
  askedAt: string;
  /** New links it queued; null until it ends, and when it failed. */
  links: number | null;
  /** Its first full read waits for tomorrow's AI allowance: neither read nor failed. */
  waiting?: true;
  /** Only the CV is read (AIV-P2-160): the links are kept, not fetched. */
  held?: true;
};

type Cv = NonNullable<CvStatusView['cv']>;
/** Null when a read was never asked for, and for a CV the content filter refused: it would be refused again. */
export const rereadState = (
  target: RereadTarget,
  cv: Pick<Cv, 'status' | 'askedAt' | 'linksQueued'> | null | undefined,
  held?: boolean,
): RereadState | null =>
  cv?.askedAt && cv.status !== 'refused'
    ? {
        target,
        running: cv.status === 'pending',
        askedAt: cv.askedAt.toISOString(),
        links: cv.linksQueued ?? null,
        ...(cv.status === 'waiting' && { waiting: true as const }),
        ...(held && { held: true as const }),
      }
    : null;

/** What the preview says will be queued: evidence's plan, or why there is none. */
export type RereadPreview = 'counting' | RereadPlan | 'refused' | 'failed';
export type PreviewResult = { ok: true; links: RereadPlan } | { ok: false; error: 'refused' | 'failed' };
/** `askedAt` null: nothing was new, so nothing was asked. */
export type RereadResult = { ok: true; askedAt: string | null } | { ok: false; error: 'refused' | 'failed' };

/** What a person who confirmed a re-read is told; a number is the links it queued. */
export type RereadOutcome = 'running' | 'waiting' | 'refused' | 'failed' | number;
export function rereadOutcome(result: RereadResult, state: RereadState): RereadOutcome {
  if (!result.ok) return result.error;
  if (result.askedAt === null) return 0;
  // The page may still hold what the server said before the request.
  if (state.running || state.askedAt < result.askedAt) return 'running';
  return state.links ?? (state.waiting ? 'waiting' : 'failed');
}

/** What a list row or a CV card draws: the open preview, and what came of the last confirmed one. */
export type RereadView = {
  pending: boolean;
  /** The open preview's plan, for that CV only; undefined while its preview is closed. */
  planFor(target: RereadTarget): RereadPreview | undefined;
  outcomeFor(state: RereadState): RereadOutcome | null;
  onOpen(target: RereadTarget): void;
  onClose(): void;
  onConfirm(target: RereadTarget): Promise<void>;
};
