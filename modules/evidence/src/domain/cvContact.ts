import { overlaps } from './cv.ts';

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

/**
 * The applicant's own email and phone as code can tell them, for a held person whose CV no model has read (AIV-P2-251):
 * the only one the CV writes away from a referee, none when it writes several. Text aimed at the AI or hidden in the file
 * (`excluded`) gives none. The model's own reading adds the rest once the person is picked.
 */
export function contactInCv(
  text: string,
  excluded: readonly { start: number; end: number }[],
): { emails: string[]; phones: string[] } {
  const only = (pattern: RegExp) => {
    const seen = [...text.matchAll(pattern)]
      .filter((m) => !excluded.some((x) => overlaps(x, { start: m.index, end: m.index + m[0].length })))
      .map((m) => m[0].toLowerCase());
    const distinct = [...new Set(seen)];
    // More than a few are never one applicant's, and each check below reads the whole text.
    if (distinct.length > 10) return [];
    const own = distinct.filter((value) => !besideReferee(text, value));
    return own.length === 1 ? own : [];
  };
  return { emails: only(EMAIL).filter((e) => e.length <= EMAIL_MAX), phones: only(PHONE) };
}
