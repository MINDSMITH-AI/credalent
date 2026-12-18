import { z } from 'zod';

/** Hiding or showing a job on the candidate site (AIV-P1-669); the server action validates it with the same schema. */
export const hideSchema = z.object({ jobId: z.uuid(), hidden: z.boolean() });

export type HideResult = { ok: true } | { ok: false; error: 'invalid' | 'failed' | 'namesClient' };

/** Where the job stands on the Jobs page, for the one line the popover says about it. */
export type Listing = 'listed' | 'hidden' | 'needsGuide' | 'namesClient' | 'notListed';

/**
 * Mirrors the jobs module's automatic listing (AIV-P1-668): an approved, open, not hidden job is listed unless its text
 * names its client (a client's job). The module keeps that reason only in the audit entry, so a client's job that is
 * approved, open, not hidden and not listed is read as that. Anything else not listed is a plain "not listed".
 */
export function listingOf(job: {
  approved: boolean;
  published: boolean;
  hidden: boolean;
  client: string | null;
}): Listing {
  if (job.hidden) return 'hidden';
  if (!job.approved) return 'needsGuide';
  if (job.published) return 'listed';
  return job.client ? 'namesClient' : 'notListed';
}

/** What the apply-link popover shows and does; the controller hook builds it and the component renders it. */
export type ApplyLinkView = {
  days: { applicationsOpenOn: string; applicationsCloseOn: string };
  onDay: (field: 'applicationsOpenOn' | 'applicationsCloseOn', value: string) => void;
  onSaveDays: () => Promise<void>;
  savingDays: boolean;
  /** A day was refused or the save failed: shown with an icon and a word; the entries stay. */
  daysFailed: 'daysOrder' | 'saveForbidden' | 'failed' | null;
  hidden: boolean;
  /** The switch is flipped at once and returns to the stored state when the server refuses. */
  onHiddenChange: (hidden: boolean) => Promise<void>;
  /** The switch was refused: `namesClient` when showing a client's job whose text now names the client. */
  hiddenFailed: 'failed' | 'namesClient' | null;
  copied: boolean | null;
  onCopy: () => Promise<void>;
};
