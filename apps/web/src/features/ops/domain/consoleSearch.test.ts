import { describe, expect, it } from 'vitest';
import { classifyTerm } from './consoleSearch.ts';

describe('what a console search term is looked up as (AIV-P5-063)', () => {
  // SAFETY: mutation check: removed the CONTACT guard from classifyTerm -> every case here failed
  it.each([
    'candidate.one@example.com',
    '+971 50 000 0000',
    '0501234567',
    '(050) 123-4567',
    'call 050 123 4567',
    'a@',
    // Arabic, Persian and full-width digits, a slash, an en dash, a non-breaking hyphen and a full-width "@".
    '٠٥٠١٢٣٤٥٦٧',
    '۰۵۰۱۲۳۴۵۶۷',
    '０５０１２３４５６７',
    '050/123/4567',
    '050–123–4567',
    '050‑123‑4567',
    'candidate.one＠example.com',
  ])('an email address or a phone number is looked up as nothing: %s', (term) =>
    expect(classifyTerm(term)).toEqual({ kind: 'refused' }),
  );

  it.each([
    ['204', '204'],
    ['…204', '204'],
    ['...B1C2d3', 'b1c2d3'],
    ['gulf', null],
    ['ab', null],
    ['Gulf 24 Partners', null],
    ['Studio 2026 (example) 7', null],
    ['abc1234', null],
  ])('%s: an id ending of %s', (term, idEnding) =>
    expect(classifyTerm(` ${term} `)).toEqual({ kind: 'search', name: term, idEnding }),
  );

  it('nothing or one character is no search', () => {
    expect(classifyTerm('  ')).toEqual({ kind: 'empty' });
    expect(classifyTerm(' g ')).toEqual({ kind: 'empty' });
  });
});
