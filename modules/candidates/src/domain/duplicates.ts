// When two person records are the same candidate (AIV-P1-018). Pure: the merge use cases decide what to do with it.
import { UNNAMED_APPLICANT, type IdentifierType, type Person } from './person.ts';

/**
 * A name reduced for comparison: accents and case dropped, and every space, hyphen and dot removed, so
 * "Omar Al Suwaidi", "Omar Alsuwaidi" and "omar al-suwaidi" compare equal. Arabic and other scripts keep their letters.
 * Empty for a person not named yet, who never matches by name.
 */
export const nameKey = (name: string) =>
  name === UNNAMED_APPLICANT
    ? ''
    : name
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLocaleLowerCase('en')
        .replace(/[^\p{L}\p{N}]/gu, '');

const sameName = (a: string, b: string) => {
  const key = nameKey(a);
  return key !== '' && key === nameKey(b);
};

/** How surely an identifier says who an arrival is, the surest first. */
const STRENGTH = ['cv_hash', 'email', 'phone', 'github_login'] as const satisfies readonly IdentifierType[];

/**
 * The one person an arrival is filed under when its identifiers match several (AIV-P1-789): the holder of the surest one,
 * a GitHub login only when the names match as well; else the first. Two records are never joined here: that is a person's
 * to confirm. Only the other email or phone is kept as contact, so two people matched by two CV files, or by a GitHub
 * login under another name, would not be offered as a possible duplicate; no caller sends either today.
 */
export function strongestMatch<M extends { person: Pick<Person, 'displayName'>; types: readonly IdentifierType[] }>(
  matches: readonly M[],
  arrivalName: string,
): M | undefined {
  for (const type of STRENGTH) {
    const found = matches.find(
      (m) => m.types.includes(type) && (type !== 'github_login' || sameName(arrivalName, m.person.displayName)),
    );
    if (found) return found;
  }
  return matches[0];
}

const shares = (x: string[], y: string[]) => x.some((v) => y.includes(v));

/** Why two records may be one person: a recruiter decides. In the order a recruiter weighs them: contact first. */
const LIKELY_REASONS = ['same_email', 'same_phone', 'same_name'] as const;
export type LikelyReason = (typeof LIKELY_REASONS)[number];

/**
 * Every reason two records are likely the same person, contact first (AIV-P1-474): an email or a phone on both, and the
 * same name; empty when they share none. Two people never share an identifier (they would be one person already), so
 * a shared address means at least one came from a CV, which is unverified (AIV-P1-025): a person confirms it, nothing
 * merges on it.
 */
export function likelyReasons(
  a: Pick<Person, 'displayName' | 'emails' | 'phones'>,
  b: Pick<Person, 'displayName' | 'emails' | 'phones'>,
): LikelyReason[] {
  const found: Record<LikelyReason, boolean> = {
    same_email: shares(a.emails, b.emails),
    same_phone: shares(a.phones, b.phones),
    same_name: sameName(a.displayName, b.displayName),
  };
  return LIKELY_REASONS.filter((reason) => found[reason]);
}
