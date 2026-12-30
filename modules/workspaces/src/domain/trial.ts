// A workspace's trial (AIV-P5-057). Pure. The end is a day, read against the clock: no job ends a trial (ADR-023 point 4).
// An ended trial pauses nothing (owner, 23 Dec 2026): the workspace reads the default plan, like any with no subscription
// (the entitlement check's work, AIV-P5-042), and the console shows "Trial ended".
import { gulfDay } from '@credalent/i18n/gulf-day';

/** The trial an operator starts with a new workspace (AIV-P5-056): 14 days after today, 3 places. */
export const TRIAL_LENGTH_DAYS = 14;
export const TRIAL_SEATS = 3;

export const TRIAL_EXTENSIONS = [7, 14] as const;
export type TrialExtension = (typeof TRIAL_EXTENSIONS)[number];
/** All extensions of one trial together. */
export const MAX_TRIAL_EXTENSION_DAYS = 30;

/** Plain date arithmetic: the time zone is already settled by the day passed in. */
const daysAfter = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The trial is on through its end day (Gulf) and has ended from the day after. */
export const trialEnded = (trialEndsOn: string | null, now: Date): boolean =>
  trialEndsOn !== null && gulfDay(now) > trialEndsOn;

/** The new end day: `days` after the current one, or after today for a trial that has already ended. */
export const extendedTrialEnd = (trialEndsOn: string, days: number, now: Date): string => {
  const today = gulfDay(now);
  return daysAfter(trialEndsOn > today ? trialEndsOn : today, days);
};

export const newTrialEnd = (now: Date): string => daysAfter(gulfDay(now), TRIAL_LENGTH_DAYS);

/** Whole Gulf days from today to the trial's last day; negative once it has ended. */
export const trialDaysLeft = (trialEndsOn: string, now: Date): number =>
  (Date.parse(`${trialEndsOn}T00:00:00Z`) - Date.parse(`${gulfDay(now)}T00:00:00Z`)) / 86_400_000;

export const canExtend = (extendedDays: number, days: number): boolean =>
  extendedDays + days <= MAX_TRIAL_EXTENSION_DAYS;
