import { nameKey } from '@credalent/candidates';

// Whether a new CV is someone already on record (AIV-P1-782). A CV may name a referee or an agency, so an address alone
// proves nothing: the CV must hold one address only, no other CV of the upload may hold it, and the CV must also carry
// the name on record. Anything less is a new candidate, as before.

const EMAIL = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

/** Every address in the text, lower case, each once. */
export const emailsIn = (text: string): string[] => [
  ...new Set((text.match(EMAIL) ?? []).map((email) => email.toLowerCase())),
];

/**
 * Whether the text holds the name as whole words in a row, ignoring case, accents, spaces and hyphens. Outside its
 * addresses: "arjun.menon@" spells the name of whoever the address was already matched to.
 */
export function namesPerson(text: string, name: string): boolean {
  const wanted = nameKey(name);
  if (!wanted) return false;
  const words = text
    .replace(EMAIL, ' ')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .map(nameKey);
  return words.some((_, start) => {
    let run = '';
    for (let i = start; i < words.length && run.length < wanted.length; i++) run += words[i];
    return run === wanted;
  });
}

/** Of these CVs, the address each may be known by: its only one, held by no other CV (the same file twice is one CV). */
export function soleEmails<T extends { sha256: string; emails: readonly string[] }>(cvs: readonly T[]): Map<T, string> {
  const holders = new Map<string, Set<string>>();
  for (const { sha256, emails } of cvs)
    for (const email of emails) holders.set(email, (holders.get(email) ?? new Set()).add(sha256));
  return new Map(
    cvs.flatMap((cv) => {
      const [email, ...more] = cv.emails;
      return email && more.length === 0 && holders.get(email)?.size === 1 ? [[cv, email] as const] : [];
    }),
  );
}
