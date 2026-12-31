// The addresses and phones a CV writes, read by code. Every pattern is bounded, so it stays linear in the text's length.
// shortcut: referee words are English only, as most pilot CVs are; add Arabic ones with Arabic CVs (AIV-P5-007).

const EMAIL = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})+/gu;
/** Longer is no address, and the lookup refuses it. */
const EMAIL_MAX = 320;
// International form only: the candidate record keeps no other.
const PHONE = /(?<![\p{L}\p{N}])\+ ?\d(?:[ ().-]{0,2}\d){6,14}(?!\d)/gu;
/** How far before an address a word for a referee still names whose it is. */
const BESIDE = 200;
// "Supervisor" and "line manager" are job titles too, so they name someone else only as a label, with a colon.
export const REFEREE =
  /\b(?:(?:referees?|references?|(?:referred|recommended|supervised|managed|prepared|submitted) by|reports? to|reporting to)\b|(?:supervisors?|line manager)\s{0,3}:)/iu;

/** Every address in the text, lower case, each once. */
export const emailsIn = (text: string): string[] => [
  ...new Set((text.match(EMAIL) ?? []).map((email) => email.toLowerCase()).filter((e) => e.length <= EMAIL_MAX)),
];

export const withoutEmails = (text: string): string => text.replace(EMAIL, ' ');

/** Whether the address stands under or beside a word for a referee, anywhere it is written. */
export function besideReferee(text: string, email: string): boolean {
  const lower = text.toLowerCase();
  for (let at = lower.indexOf(email); at !== -1; at = lower.indexOf(email, at + email.length))
    if (REFEREE.test(lower.slice(Math.max(0, at - BESIDE), at + email.length + 40))) return true;
  return false;
}

/** Words that only say what a contact is. */
const LABELS = /\b(?:e-?mail|mail|phone|mobile|tel|telephone|cell|contact|whatsapp)\b/giu;
const LINK = /\b(?:https?:\/\/|www\.)\S+/giu;
/** Lines read for the name, as `nameFromCv` reads them. */
const OPENING_LINES = 8;
const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}]+/gu, '');
/** The value when there is only one: of two, nothing says which is theirs. */
const one = (values: readonly string[]) => (values.length === 1 ? [...values] : []);
/** What a line says beside its contacts. */
const besideContacts = (line: string) =>
  lettersOf(withoutEmails(line).replace(PHONE, ' ').replace(LINK, ' ').replace(LABELS, ' '));

/**
 * Whether the address spells the name: its letters are the name's words and initials, at least two of them ("m.santos",
 * "maria.santos"). One word alone is not enough, as a referee may share a first name.
 */
function spells(email: string, name: string): boolean {
  const local = lettersOf(email.split('@')[0] ?? '');
  const words = name
    .split(/[\s.-]+/)
    .map(lettersOf)
    .filter(Boolean);
  const pieces = [...new Set([...words, ...words.map((w) => w.slice(0, 1))])];
  const reached = new Set([0]);
  for (let at = 0; at < local.length; at++)
    if (reached.has(at)) for (const piece of pieces) if (local.startsWith(piece, at)) reached.add(at + piece.length);
  return reached.has(local.length) && !words.includes(local) && words.some((w) => w.length > 2 && local.includes(w));
}

/** The line that is the name and nothing else but contacts, with the lines of contacts alone right under it. */
function openingOf(lines: readonly string[], name: string): readonly string[] {
  const from = lines.slice(0, OPENING_LINES).findIndex((line) => besideContacts(line) === lettersOf(name));
  if (from < 0) return [];
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((line) => besideContacts(line) !== '');
  return [lines[from] ?? '', ...(to < 0 ? rest : rest.slice(0, to))];
}

/**
 * The applicant's own email and phone, for a held person whose CV no model has read (AIV-P2-251), only on positive
 * evidence: an address that spells their name, away from a referee, or the one contact in the CV's opening under that
 * name. Otherwise none, and the model adds it once a person picks them.
 * SAFETY: the first address on record is where every email to the candidate goes (AGENTS.md 1.2), so a referee's or an
 * employer's must never be taken for theirs. Text aimed at the AI or hidden in the file (`excluded`) gives none.
 */
export function contactInCv(
  text: string,
  name: string,
  excluded: readonly { start: number; end: number }[],
): { emails: string[]; phones: string[] } {
  // Blanked, not cut: the lines stay lines.
  const shown = excluded.reduce(
    (left, { start, end }) => left.slice(0, start) + left.slice(start, end).replace(/[^\n]/g, ' ') + left.slice(end),
    text,
  );
  const opening = lettersOf(name)
    ? openingOf(
        shown.split('\n').filter((line) => line.trim()),
        name,
      ).join('\n')
    : '';
  // SAFETY: mutation check: any address away from a referee taken -> cvContact.test.ts "someone else's" failed
  const spelt = emailsIn(shown).filter((email) => spells(email, name));
  return {
    emails: one(spelt.length ? spelt.filter((email) => !besideReferee(shown, email)) : emailsIn(opening)),
    // SAFETY: mutation check: phones read from the whole text -> cvContact.test.ts "someone else's" failed
    phones: one([...new Set(opening.match(PHONE) ?? [])]),
  };
}
