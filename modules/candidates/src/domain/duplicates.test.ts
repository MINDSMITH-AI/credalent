import { describe, expect, it } from 'vitest';
import type { IdentifierType } from './person.ts';
import { likelyReasons, nameKey, strongestMatch } from './duplicates.ts';

// AIV-P1-018 match rules. Synthetic cast only (docs/00-product/personas.md).
const person = (displayName: string, emails: string[] = [], phones: string[] = []) => ({ displayName, emails, phones });

describe('nameKey', () => {
  it.each([
    ['Omar Al Suwaidi', 'omaralsuwaidi'],
    ['Omar Alsuwaidi', 'omaralsuwaidi'],
    ['omar al-suwaidi.', 'omaralsuwaidi'],
    ['Zoë  Müller', 'zoemuller'],
    ['هند السويدي', 'هندالسويدي'],
    ['Unnamed applicant', ''],
  ])('%s -> %s', (name, key) => expect(nameKey(name)).toBe(key));
});

const match = (id: string, type: IdentifierType, displayName = 'Rana Malik') => ({
  person: { id, displayName },
  types: [type],
});

describe('strongestMatch: whom an arrival that matches two people is filed under (AIV-P1-789)', () => {
  // SAFETY: mutation check: swapped 'email' and 'phone' in STRENGTH -> "email over phone" failed
  it.each([
    ['cv_hash', 'email'],
    ['cv_hash', 'phone'],
    ['cv_hash', 'github_login'],
    ['email', 'phone'],
    ['email', 'github_login'],
    ['phone', 'github_login'],
  ] as const)('%s over %s, whichever record is older', (stronger, weaker) => {
    const [a, b] = [match('a', stronger), match('b', weaker)];
    expect(strongestMatch([a, b], 'Rana Malik')).toBe(a);
    expect(strongestMatch([b, a], 'Rana Malik')).toBe(a);
  });

  it('a GitHub login under another name comes last, and is still used when it is all there is', () => {
    const other = match('a', 'github_login', 'Priya Nair');
    const same = match('b', 'github_login', 'rana malik');
    expect(strongestMatch([other, same], 'Rana Malik')).toBe(same);
    expect(strongestMatch([other], 'Rana Malik')).toBe(other);
    expect(strongestMatch([], 'Rana Malik')).toBeUndefined();
  });
});

describe('Scenario: A likely duplicate needs a person', () => {
  it('"Omar Al Suwaidi" and "Omar Alsuwaidi" are likely the same person by name', () => {
    expect(likelyReasons(person('Omar Al Suwaidi'), person('Omar Alsuwaidi'))).toEqual(['same_name']);
  });

  it('different names and contact, or two people not named yet, are not duplicates', () => {
    expect(likelyReasons(person('Omar Al Suwaidi'), person('Omar Haddad'))).toEqual([]);
    expect(likelyReasons(person('Unnamed applicant'), person('Unnamed applicant'))).toEqual([]);
  });
});

// AIV-P1-474: a CV's address never merges on its own, but it is named as the reason, with every other reason.
describe('Scenario Outline: The reasons are returned together, contact first', () => {
  const rana = person('Rana Khoury', ['rana.khoury@example.com'], ['+447700900102']);

  // SAFETY: mutation check: dropped the email comparison from likelyReasons -> "the email and name" failed (['same_name'])
  it.each([
    ['the email and name', person('Rana Khoury', ['rana.khoury@example.com']), ['same_email', 'same_name']],
    ['the phone only', person('R. Khoury', ['rk@example.com'], ['+447700900102']), ['same_phone']],
    ['the name only', person('Rana  Khoury', ['other@example.com'], ['+447700900999']), ['same_name']],
    [
      'the email, phone and name',
      person('Rana Khoury', ['rana.khoury@example.com'], ['+447700900102']),
      ['same_email', 'same_phone', 'same_name'],
    ],
  ])('an earlier record sharing %s: %j', (_shared, earlier, reasons) => {
    expect(likelyReasons(rana, earlier)).toEqual(reasons);
  });

  it('Scenario: Different names with nothing shared are not paired: Arjun Menon and Kristine Dela Cruz', () => {
    expect(
      likelyReasons(
        person('Arjun Menon', ['arjun.menon@example.com'], ['+447700900202']),
        person('Kristine Dela Cruz', ['kristine.delacruz@example.com'], ['+447700900301']),
      ),
    ).toEqual([]);
  });
});
