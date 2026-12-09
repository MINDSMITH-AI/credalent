// Pure helpers shared by server and client code; the zone words come from the English catalogue (a client component can import them).
import en from '../messages/en.json' with { type: 'json' };

/** Written for a person, never an IANA name: "Gulf time", "London time" (AIV-P1-353). The words live in en.json. */
// shortcut: a workspace carries no time zone yet, so every caller passes defaultTimeZone's label as {zone}; read the workspace's own zone when the setting ships (a time message already takes it, nothing else changes).
// shortcut: English words only, until Arabic ships (AIV-P5-007): then read the locale's catalogue.
export const zoneLabel = (timeZone: string) =>
  timeZone === 'Asia/Dubai'
    ? en.zone.gulf
    : en.zone.city.replace('{city}', (timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' '));

/** An empty field reads the same everywhere; pair it with "Not recorded" where words are needed. */
export const emptyValue = '—';
