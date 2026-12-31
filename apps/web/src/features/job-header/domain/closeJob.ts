import { z } from 'zod';
import type { FeatureLock } from '../../shell/domain/featureLock.ts';
import { daySchema } from './editDetails.ts';
import { REASON_MAX } from './hiringOwner.ts';

/** Closing or reopening a job (AIV-P1-206); the server action validates it with the same schema. */
export const closeJobSchema = z.object({
  jobId: z.uuid(),
  reopen: z.boolean(),
  reason: z.string().trim().min(1).max(REASON_MAX),
  /** Reopening only (AIV-P1-725): the day applications close, '' for no limit; the jobs module refuses a past one. */
  applicationsCloseOn: daySchema,
});

export type CloseJobResult =
  { ok: true } | { ok: false; error: 'invalid' | 'failed' | 'dayPast' | 'daysOrder' } | ({ ok: false } & FeatureLock);

/** The applications on the job still without a final answer (AIV-P1-785), as opaque ids. */
export type Undecided = { applicationIds: string[] };

/** Where reopening puts the job on the candidate site (AIV-P1-785); null while that site is closed (pilot mode). */
export type PublicAgain = 'listed' | 'client' | 'hidden' | 'needsGuide' | null;

/** What the close (or reopen) dialog shows and does; the controller hook builds it and the component renders it. */
export type CloseJobView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** Closing only (AIV-P1-785): who still has no answer; `loading` until read, `failed` when it could not be. */
  undecided: Undecided | 'loading' | 'failed';
  /** Shown once a confirm was tried with no reason. */
  reasonError: boolean;
  /** Reopening only (AIV-P1-725): the day applications close, '' for no limit, and why the last one was refused. */
  closeOn: string;
  onCloseOnChange: (day: string) => void;
  dayError: 'dayPast' | 'daysOrder' | null;
  /** The last reopen was refused at the live jobs limit (AIV-P5-070): the card says so. */
  atLimit: boolean;
  /** Resolves false (nothing changed) with no reason or a refused day; rejects when the change was not saved. */
  onConfirm: () => Promise<boolean>;
};
