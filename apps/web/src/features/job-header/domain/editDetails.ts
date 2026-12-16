import { DEADLINE_KINDS, type DeadlineKind, type NextDeadline } from '@credalent/jobs';

export { SENIORITY_LEVELS, SENIORITY_TRACKS } from '@credalent/jobs';
import { z } from 'zod';
import { jobDetailsFields } from '@/features/job-new/domain/jobNew.ts';

/**
 * Editing a job's title, description and location (AIV-P1-207): the add-a-job rules; the server action uses it too.
 * With its next deadline (AIV-P2-018): a day (`YYYY-MM-DD`, '' for none) and what is due on it. With the days public
 * applications open and close (AIV-P3-017), '' for none; the jobs module checks their order.
 */
export const daySchema = z.union([z.literal(''), z.iso.date()]).optional();
export const editDetailsSchema = z.object({
  jobId: z.uuid(),
  ...jobDetailsFields,
  deadlineOn: daySchema,
  deadlineKind: z.enum(DEADLINE_KINDS).optional(),
  applicationsOpenOn: daySchema,
  applicationsCloseOn: daySchema,
  // AIV-P1-556: left out keeps the job's; the jobs module checks the level is the track's.
  seniorityTrack: z.string().optional(),
  seniorityLevel: z.string().optional(),
});

/** The fields as the form holds them; an empty location or deadline day is ''. */
export type DetailsValues = {
  title: string;
  description: string;
  location: string;
  deadlineOn: string;
  deadlineKind: DeadlineKind;
  applicationsOpenOn: string;
  applicationsCloseOn: string;
  /** '' is not set (AIV-P1-556). */
  seniorityTrack: string;
  seniorityLevel: string;
};

/** The seniority the form sent: left out keeps the job's, no track clears it (AIV-P1-556). */
export const seniorityOf = (track: string | undefined, level: string | undefined) =>
  track === undefined ? undefined : track ? { track, level: level ?? '' } : null;

/** An application day the form sent: left out keeps the job's, '' clears it (AIV-P3-017). */
export const dayOf = (value: string | undefined): string | null | undefined =>
  value === undefined ? undefined : value || null;

/** The deadline the form sent: left out keeps the job's, '' clears it. */
export const deadlineOf = ({
  deadlineOn,
  deadlineKind,
}: Pick<z.infer<typeof editDetailsSchema>, 'deadlineOn' | 'deadlineKind'>): NextDeadline | null | undefined =>
  deadlineOn === undefined
    ? undefined
    : deadlineOn === ''
      ? null
      : { on: deadlineOn, kind: deadlineKind ?? 'shortlist' };

export type EditDetailsResult =
  | {
      ok: true;
    }
  | { ok: false; error: 'invalid' | 'failed' | 'daysOrder' | 'seniority' };

/** What the edit dialog shows and does; the controller hook builds it and the component renders it. */
export type EditDetailsView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: DetailsValues;
  onChange: (field: keyof DetailsValues, value: string) => void;
  /** Shown once a save was tried with no title. */
  titleError: boolean;
  pending: boolean;
  /**
   * Why the last save failed: refused (`saveForbidden`, the 403 page's digest), a close day before the open day
   * (`daysOrder`), or anything else.
   */
  failed: 'saveForbidden' | 'daysOrder' | 'seniority' | 'failed' | null;
  onSave: () => Promise<void>;
};
