import { describe, expect, it } from 'vitest';
import { contactInCv } from './cvContact.ts';

// AIV-P2-251: the applicant's own contact, read by code. Synthetic cast, @example.com and unassigned numbers.
const of = (text: string) => contactInCv(text, []);
const MARIA = { emails: ['maria.santos@example.com'], phones: ['+971 50 000 0001'] };

describe('contactInCv', () => {
  it('reads the one email and phone of a CV, and never runs a phone into the next line', () => {
    expect(of('Maria Santos\nMaria.Santos@example.com | +971 50 000 0001\n2019 - 2021 Tester')).toEqual(MARIA);
  });

  it("leaves out a referee's, beside the applicant's own", () => {
    const work = 'Built payment test suites. '.repeat(12);
    expect(
      of(
        `Maria Santos\nmaria.santos@example.com\n+971 50 000 0001\n${work}\nReferences\nArjun Menon\narjun.menon@example.com\n+971 50 000 0002`,
      ),
    ).toEqual(MARIA);
    expect(of('Maria Santos\nReferee: arjun.menon@example.com')).toEqual({ emails: [], phones: [] });
  });

  it('takes none when it cannot tell which is theirs, or in text aimed at the AI or hidden', () => {
    expect(of('a.one@example.com or b.two@example.com').emails).toEqual([]);
    const text = 'maria.santos@example.com';
    expect(contactInCv(text, [{ start: 0, end: text.length }]).emails).toEqual([]);
  });

  it('does not take a date range or a metric for a phone', () => {
    expect(of('06.2020 - 08.2023, 120 340 560 ms, C++ 11').phones).toEqual([]);
  });

  it('reads a hostile text in linear time', () => {
    const from = performance.now();
    of(Array.from({ length: 20_000 }, (_, i) => `a${i}@b.co`).join(' '));
    of('+1 '.repeat(100_000));
    expect(performance.now() - from).toBeLessThan(1_000);
  });
});
