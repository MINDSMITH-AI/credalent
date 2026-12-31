import { describe, expect, it } from 'vitest';
import { contactInCv } from './cvContact.ts';

// AIV-P2-251: the applicant's own contact, read by code. Synthetic cast, @example.com and unassigned numbers.
const of = (text: string, name = 'Maria Santos') => contactInCv(text, name, []);
const NONE = { emails: [], phones: [] };
const MARIA = { emails: ['maria.santos@example.com'], phones: ['+971 50 000 0001'] };
const FILLER = 'He led the payments team there. '.repeat(10);

describe('contactInCv', () => {
  it.each([
    ['on the name’s own line', 'Maria Santos  maria.santos@example.com  +971 50 000 0001\nTester'],
    ['under it', 'MARIA SANTOS\nEmail: Maria.Santos@example.com | Mobile: +971 50 000 0001\n2019 - 2021 Tester'],
    ['on two lines', 'Maria Santos\n+971 50 000 0001\nmaria.santos@example.com\n\nTester'],
  ])('reads the email and phone of the opening, %s', (_, text) => {
    expect(of(text)).toEqual(MARIA);
  });

  it('takes whatever stands alone under the name, and nothing past the first other line', () => {
    expect(of('Maria Santos\nqa.maker@example.com\nTester').emails).toEqual(['qa.maker@example.com']);
    expect(of('Maria Santos\nTester\nmaria.santos@example.com')).toEqual(NONE);
    expect(of('Maria Santos\nDubai, UAE | maria.santos@example.com | +971 50 000 0001')).toEqual(NONE);
    expect(of('Tester at Dune.\nmaria.santos@example.com')).toEqual(NONE);
  });

  // The first address on record is the one every email to the candidate goes to.
  it.each([
    'Tester at Dune. Supervisor Arjun Menon, arjun.menon@example.com',
    'Line Manager Arjun Menon arjun.menon@example.com +971 50 000 0009',
    'Recommendation from Arjun Menon: arjun.menon@example.com',
    `REFERENCES\nArjun Menon\n${FILLER}\narjun.menon@example.com\n+971 50 000 0009`,
    'Dune Logistics LLC, info@dune.example',
    'maria.santos @ example.com\nCoach Lina lina@example.com',
    'المرجع: arjun.menon@example.com',
    'Referee: Maria Santos, maria.santos@example.com',
    'Manager Maria Haddad, maria@example.com, maria.haddad@example.com',
  ])("takes none of someone else's: %j", (line) => {
    expect(of(line)).toEqual(NONE);
    expect(of(`Maria Santos\n${line}`)).toEqual(NONE);
    expect(of(line, '')).toEqual(NONE);
  });

  it.each([
    ['Maria Santos', 'Emergency contact: Marco Santos, m.santos@example.com'],
    ['Omar Khan', 'Head of QA Khalid Khan k.khan@example.com'],
    ['Maria Santos', 'Emergency contact: Samuel Santos, s.santos@example.com'],
    ['Maria Santos', 'Team lead Mariam Haddad, mariam@example.com'],
    ['Ali Hassan', 'Manager: Alia Noor alia@example.com'],
    ['Mona Li', 'Monali Rao monali@example.com'],
    ['Maria Santos', `References\nArjun Menon\n${FILLER}\nMarco Santos m.santos@example.com`],
    ['Maria Santos', '\u0627\u0644\u0645\u0631\u062c\u0639: Marco Santos m.santos@example.com'],
    ['Maria Santos', 'Write to maria.santos@example.com'],
    ['Omar Khalid Hassan', 'Emergency contact: Khalid Hassan khalid.hassan@example.com'],
    ['Hassan Ali Hassan', 'Father: Ali Hassan, ali.hassan@example.com'],
    ['Maria Santos Cruz', 'Spouse: Santos Cruz santos.cruz@example.com'],
    ['Maria Santos Cruz', 'Manager Maria Cruz maria.cruz@example.com'],
  ])("someone else's never replaces the one under the name: %s, %j", (name, line) => {
    expect(of(`${name}\nqa.maker@example.com\nTester\n${line}`, name).emails).toEqual(['qa.maker@example.com']);
    expect(of(`${name}\nTester\n${line}`, name)).toEqual(NONE);
    // A place on the contact line, so the opening holds no address.
    expect(of(`${name}\nDubai, UAE | qa.maker@example.com | +971 50 000 0001\nTester\n${line}`, name)).toEqual(NONE);
  });

  it.each(['REFERENCES\nArjun Menon', 'Emergency contact\nArjun Menon'])(
    'takes none under the name when a column of someone else is read into it: %j',
    (before) => {
      expect(of(`${before}\nMaria Santos\narjun.menon@example.com\n+971 50 000 0009`)).toEqual(NONE);
    },
  );

  it('takes none when there are two to choose from, or in text aimed at the AI or hidden', () => {
    expect(of('Maria Santos\na.one@example.com b.two@example.com\n+971 50 000 0001 +971 50 000 0002')).toEqual(NONE);
    const text = 'Maria Santos\nmaria.santos@example.com';
    expect(contactInCv(text, 'Maria Santos', [{ start: 13, end: text.length }])).toEqual(NONE);
  });

  it('reads a hostile text in linear time', () => {
    const from = performance.now();
    of(Array.from({ length: 20_000 }, (_, i) => `a${i}@b.co`).join(' '));
    of(`${'m'.repeat(64)}@b.co `.repeat(5_000), 'M Mm Mmm Mmmm');
    of(`Maria Santos\n${'+1 '.repeat(100_000)}`);
    expect(performance.now() - from).toBeLessThan(1_000);
  });
});
