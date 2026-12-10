// When a published job takes public applications (AIV-P3-017). Pure: the caller passes the clock's time.

/** The two optional days on a job, `YYYY-MM-DD` in the applications' time zone; null is no limit on that side. */
export type ApplicationDays = { applicationsOpenOn: string | null; applicationsCloseOn: string | null };

export type ApplicationsState = 'not_open_yet' | 'open' | 'closed';

/** The days as an edit sets them: a day left out (or undefined) keeps the job's, null clears it. */
export type ApplicationDaysInput = { [K in keyof ApplicationDays]?: ApplicationDays[K] | undefined };

/**
 * The zone the days are counted in: the app's one zone (packages/i18n `defaultTimeZone`).
 * shortcut: one zone for every workspace, since the candidate site's reads have no workspace; store the zone on the
 * listing when a workspace outside the Gulf publishes jobs.
 */
export const APPLICATIONS_TIME_ZONE = 'Asia/Dubai';

/** The calendar day `at` falls on in `timeZone`, as `YYYY-MM-DD` (en-CA writes it that way). */
export const dayIn = (at: Date, timeZone: string): string => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

/**
 * The one rule every public read and write asks, at that moment: the open day counts from its start and the close day
 * to its end, in `timeZone`. No day on a side is no limit there. `open` and `paused` on the listing are checked apart.
 */
export function applicationsState(days: ApplicationDays, timeZone: string, at: Date): ApplicationsState {
  // ISO days compare as strings.
  const today = dayIn(at, timeZone);
  if (days.applicationsOpenOn !== null && today < days.applicationsOpenOn) return 'not_open_yet';
  if (days.applicationsCloseOn !== null && today > days.applicationsCloseOn) return 'closed';
  return 'open';
}

/**
 * What a person reads about the days at `at` ("Applications open 14 December 2026", "… close …", "… closed …"): the state
 * and the day it names, the open day before it and the close day after; null while open with no close day.
 */
export function applicationsNotice(days: ApplicationDays, at: Date): { state: ApplicationsState; day: string } | null {
  const state = applicationsState(days, APPLICATIONS_TIME_ZONE, at);
  const day = state === 'not_open_yet' ? days.applicationsOpenOn : days.applicationsCloseOn;
  return day === null ? null : { state, day };
}

/** A day as an instant inside it (noon UTC), for a date message to format as that same day in any listed zone. */
export const dayAsDate = (day: string): Date => new Date(`${day}T12:00:00Z`);
