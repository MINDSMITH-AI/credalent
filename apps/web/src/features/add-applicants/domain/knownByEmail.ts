import { nameKey } from '@credalent/candidates';
import type { WholeText } from '@credalent/documents';

// Whether a new CV is someone already on record (AIV-P1-782). A CV may name a referee or an agency, so an address alone
// proves nothing: the CV must hold one address only, not beside a referee, no other CV of the upload may hold it, and
// the CV must open with the name on record. Anything less is a new candidate, as before.
// The text is a stranger's, on the app's own thread: every pattern here is bounded, so it stays linear in its length.
// shortcut: two namesakes whose CVs an agency sends in separate uploads, each with the agency's one address, are taken
// for one person, whom the row names before anything is added; compare the phones too if a pilot agency meets it.
// shortcut: "Supervisor Arjun Menon" with no colon, in a CV's opening, reads as its owner; the row names him before anything
// is added.
// shortcut: referee words are English only, as most pilot CVs are; add Arabic ones with Arabic CVs (AIV-P5-007).

const EMAIL = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})+/gu;
/** Longer is no address, and the lookup refuses it. */
const EMAIL_MAX = 320;
/** How far into the body or the header a CV names its owner. */
const OPENING = 200;
// "Supervisor" and "line manager" are job titles too, so they name someone else only as a label, with a colon.
const REFEREE =
  /\b(?:(?:referees?|references?|(?:referred|recommended|supervised|managed|prepared|submitted) by|reports? to|reporting to)\b|(?:supervisors?|line manager)\s{0,3}:)/iu;

/** Every address in the text, lower case, each once. */
export const emailsIn = (text: string): string[] => [
  ...new Set((text.match(EMAIL) ?? []).map((email) => email.toLowerCase()).filter((e) => e.length <= EMAIL_MAX)),
];

export const textOf = ({ body, boxes, margin }: WholeText) => [body, boxes, margin].join('\n');

/**
 * Whether this part of the CV opens with the name, as whole words in a row, ignoring case, accents, spaces and hyphens,
 * before any referee. Outside its addresses: "arjun.menon@" spells the name of whoever the address was matched to.
 */
export function opensWith(part: string, name: string): boolean {
  const wanted = nameKey(name);
  if (!wanted) return false;
  const start = part
    .trimStart()
    .slice(0, OPENING * 10)
    .replace(EMAIL, ' ');
  // A word cut at the end could read as a shorter name.
  const opening = start.length > OPENING ? start.slice(0, OPENING).replace(/[\p{L}\p{N}\p{M}]+$/u, '') : start;
  const words = (opening.split(REFEREE)[0] ?? '')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .map(nameKey)
    .filter(Boolean);
  return words.some((_, from) => {
    let run = '';
    for (let i = from; i < words.length && run.length < wanted.length; i++) run += words[i];
    return run === wanted;
  });
}

/** Whether the address stands under or beside a word for a referee, anywhere it is written. */
export function besideReferee(text: string, email: string): boolean {
  const lower = text.toLowerCase();
  for (let at = lower.indexOf(email); at !== -1; at = lower.indexOf(email, at + email.length))
    if (REFEREE.test(lower.slice(Math.max(0, at - OPENING), at + email.length + 40))) return true;
  return false;
}

/** Whether the CV, whose one address is `email`, is the CV of the person on record under it with this name. */
export const isOwner = (cv: WholeText, email: string, name: string) =>
  (opensWith(cv.body, name) || opensWith(cv.margin, name)) && // Each part by itself: a header is not under the words that end the body.
  ![cv.body, cv.boxes, cv.margin].some((part) => besideReferee(part, email));
