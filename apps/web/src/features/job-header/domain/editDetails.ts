import { DEADLINE_KINDS, WORK_PATTERNS, type DeadlineKind, type NextDeadline } from '@credalent/jobs';
import { z } from 'zod';
import { FACT_FIELDS, type FactValues } from '@/features/job-new/domain/jobFacts.ts';
import { jobDetailsFields, TEXT_MAX } from '@/features/job-new/domain/jobNew.ts';

export { SENIORITY_LEVELS, SENIORITY_TRACKS, WORK_PATTERNS } from '@credalent/jobs';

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
  // AIV-P1-775: left out keeps the job's, '' is not stated.
  workPattern: z.union([z.literal(''), z.enum(WORK_PATTERNS)]).optional(),
  // AIV-P1-556: left out keeps the job's; the jobs module checks the level is the track's.
  seniorityTrack: z.string().optional(),
  seniorityLevel: z.string().optional(),
  // AIV-P1-687: the team and the job's other details; left out keeps the job's.
  team: z.string().trim().max(TEXT_MAX).optional(),
  ...(Object.fromEntries(FACT_FIELDS.map((f) => [f, z.string().optional()])) as Record<
    keyof FactValues,
    z.ZodOptional<z.ZodString>
  >),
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
  team: string;
  /** '' is not stated (AIV-P1-775). */
  workPattern: string;
} & FactValues;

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
  { ok: true } | { ok: false; error: 'invalid' | 'failed' | 'daysOrder' | 'seniority' | 'facts' };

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
  failed: 'saveForbidden' | 'daysOrder' | 'seniority' | 'facts' | 'failed' | null;
  onSave: () => Promise<void>;
};
