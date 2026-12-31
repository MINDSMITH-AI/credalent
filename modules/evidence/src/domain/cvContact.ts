// The addresses and phones a CV writes, and words for whose they are, for Add CVs and the mention check. A held arrival
// records no contact (AIV-P2-251): code cannot tell whose an address is, and the model reads it at the pick.
// Every pattern is bounded, so it stays linear in the text's length.
// shortcut: referee words are English only, as most pilot CVs are; add Arabic ones with Arabic CVs (AIV-P5-007).

const EMAIL = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})+/gu;
/** Longer is no address, and the lookup refuses it. */
const EMAIL_MAX = 320;
const PHONE = /(?<![\p{L}\p{N}])\+ ?\d(?:[ ().-]{0,2}\d){6,14}(?!\d)/gu;
/** How far before an address a word for a referee still names whose it is. */
const BESIDE = 200;
// "Supervisor" and "line manager" are job titles too, so they name someone else only as a label, with a colon.
export const REFEREE =
  /\b(?:(?:referees?|references?|(?:referred|recommended|supervised|managed|prepared|submitted) by|reports? to|reporting to|emergency contacts?|next of kin)\b|(?:supervisors?|line manager)\s{0,3}:)/iu;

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
const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}]+/gu, '');
/** What a line says beside its contacts. */
export const besideContacts = (line: string) =>
  lettersOf(withoutEmails(line).replace(PHONE, ' ').replace(LINK, ' ').replace(LABELS, ' '));
