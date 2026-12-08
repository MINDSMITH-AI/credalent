// Pure helpers shared by server and client code; no message catalogue here, so a client component can import them.

/** Written for a person, never an IANA name: "Gulf time", "London time" (AIV-P1-353). */
export const zoneLabel = (timeZone: string) =>
  timeZone === 'Asia/Dubai' ? 'Gulf time' : `${(timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' ')} time`;

/** An empty field reads the same everywhere; pair it with "Not recorded" where words are needed. */
export const emptyValue = '—';
