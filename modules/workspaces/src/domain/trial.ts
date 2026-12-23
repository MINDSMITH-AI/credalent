// A workspace's trial (AIV-P5-057). Pure. The end is a day, read against the clock: no job ends a trial (ADR-023 point 4).
import type { StoredWorkspaceStatus, WorkspaceStatus } from './workspace.ts';

export const TRIAL_EXTENSIONS = [7, 14] as const;
export type TrialExtension = (typeof TRIAL_EXTENSIONS)[number];
/** All extensions of one trial together. */
export const MAX_TRIAL_EXTENSION_DAYS = 30;

const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/** The trial is on through its end day (UTC) and has ended from the day after. */
export const trialEnded = (trialEndsOn: string | null, now: Date): boolean =>
  trialEndsOn !== null && utcDay(now) > trialEndsOn;

export const effectiveStatus = (
  workspace: { status: StoredWorkspaceStatus | WorkspaceStatus; trialEndsOn: string | null },
  now: Date,
): WorkspaceStatus =>
  workspace.status === 'active' && trialEnded(workspace.trialEndsOn, now) ? 'trial_ended' : workspace.status;

/** The new end day: `days` after the current one, or after today for a trial that has already ended. */
export const extendedTrialEnd = (trialEndsOn: string, days: number, now: Date): string => {
  const from = trialEndsOn > utcDay(now) ? trialEndsOn : utcDay(now);
  return utcDay(new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000));
};

export const canExtend = (extendedDays: number, days: number): boolean =>
  extendedDays + days <= MAX_TRIAL_EXTENSION_DAYS;
