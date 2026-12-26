import { zonedToUtc } from '@credalent/i18n/zone';

/**
 * "Tomorrow at 09:00" (AIV-P2-075): 09:00 on the next calendar day in the workspace's time zone, as a UTC instant.
 * Always tomorrow, also before 09:00 today, because that is what the option says. `now` is the injected clock.
 */
export function tomorrowMorning(now: Date, timeZone: string): Date {
  // en-CA writes the zone's calendar day as YYYY-MM-DD.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  const tomorrow = new Date(Date.parse(`${today}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  const at = zonedToUtc(tomorrow, '09:00', timeZone);
  if (!at) throw new Error('tomorrowMorning: no calendar day for the time zone');
  return at;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The calendar day, weekday (0 is Sunday) and hour of `at` in the zone. */
function local(at: Date, timeZone: string) {
  // en-CA writes the day as YYYY-MM-DD.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at));
  return { day, hour, weekday: new Date(`${day}T00:00:00.000Z`).getUTCDay() };
}

// shortcut: the weekend is Saturday and Sunday everywhere and public holidays are work days (AIV-P2-182); read the
// workspace's work week and a holiday calendar when a workspace asks.
const workDay = (weekday: number) => weekday !== 0 && weekday !== 6;

/** The first work-day 09:00 in the zone strictly after `after` (AIV-P2-183). */
export function nextMorning(after: Date, timeZone: string): Date {
  const start = Date.parse(`${local(after, timeZone).day}T00:00:00.000Z`);
  for (let add = 0; add < 8; add++) {
    const day = new Date(start + add * DAY_MS);
    const at = workDay(day.getUTCDay()) && zonedToUtc(day.toISOString().slice(0, 10), '09:00', timeZone);
    if (at && at > after) return at;
  }
  throw new Error('nextMorning: no calendar day for the time zone');
}

/** Quiet time (AIV-P2-182): 19:00 to 08:00, and weekends. `at` when it is not, otherwise the next work-day 09:00. */
export function quietUntil(at: Date, timeZone: string): Date {
  const { weekday, hour } = local(at, timeZone);
  return workDay(weekday) && hour >= 8 && hour < 19 ? at : nextMorning(at, timeZone);
}

/** 09:00 of `at`'s calendar day in the zone: "today's" summary goes once from then. */
export function morningOf(at: Date, timeZone: string): Date {
  const nine = zonedToUtc(local(at, timeZone).day, '09:00', timeZone);
  if (!nine) throw new Error('morningOf: no calendar day for the time zone');
  return nine;
}

/** The hours a "needs you" email may leave in: a work day from 09:00 to 19:00, also after the worker was down. */
export function workingHours(at: Date, timeZone: string): boolean {
  const { weekday, hour } = local(at, timeZone);
  return workDay(weekday) && hour >= 9 && hour < 19;
}
