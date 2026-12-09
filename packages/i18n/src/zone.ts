// Pure helpers shared by server and client code; the zone words come from the English catalogue (a client component can import them).
import en from '../messages/en.json' with { type: 'json' };

/** Written for a person, never an IANA name: "Gulf time", "London time" (AIV-P1-353). The words live in en.json. */
// shortcut: a workspace carries no time zone yet, so every caller passes defaultTimeZone's label as {zone}; read the workspace's own zone when the setting ships (a time message already takes it, nothing else changes).
// shortcut: English words only, until Arabic ships (AIV-P5-007): then read the locale's catalogue.
export const zoneLabel = (timeZone: string) =>
  timeZone === 'Asia/Dubai'
    ? en.zone.gulf
    : timeZone === 'UTC'
      ? en.zone.utc
      : en.zone.city.replace('{city}', (timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' '));

/**
 * A day typed in the "fullDate" token's format ("8 December 2026", a short month name too) as an ISO day, or null when
 * it is not one (AIV-P1-353: the console's day fields show that format and read it back).
 */
// shortcut: English month names only, until Arabic ships (AIV-P5-007).
export function parseFullDate(text: string): string | null {
  const [, d, month, y] = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i.exec(text.trim()) ?? [];
  const names = Array.from({ length: 12 }, (_, m) =>
    new Intl.DateTimeFormat('en-AE', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, m, 15)).toLowerCase(),
  );
  const m = names.findIndex(
    (name) => !!month && (name === month.toLowerCase() || name.slice(0, 3) === month.toLowerCase()),
  );
  if (!d || !y || m < 0) return null;
  const day = new Date(Date.UTC(Number(y), m, Number(d)));
  return day.getUTCDate() === Number(d) ? day.toISOString().slice(0, 10) : null;
}

/** An empty field reads the same everywhere; pair it with "Not recorded" where words are needed. */
export const emptyValue = '—';
