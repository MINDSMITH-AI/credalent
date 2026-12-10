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
