import { describe, expect, it } from 'vitest';
import { exactReason, likelyReasons, nameKey } from './duplicates.ts';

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

describe('Scenario: Exact duplicates merge automatically', () => {
  it.each([
    [['cv_hash', 'email'], 'same_cv_file'],
    [['email'], 'same_email'],
    [['phone'], 'same_phone'],
  ] as const)('an arrival holding the other record’s %j is the same person: %s', (types, reason) =>
    expect(exactReason(types, 'Sneha Iyer', 'S. Iyer')).toBe(reason),
  );

  it('a shared GitHub login is exact only with the same name', () => {
    expect(exactReason(['github_login'], 'Sneha Iyer', 'sneha iyer')).toBe('same_name_and_github');
    expect(exactReason(['github_login'], 'Sneha Iyer', 'Priya Nair')).toBeNull();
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
