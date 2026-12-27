import { describe, expect, it } from 'vitest';
import { aCompany, emptyBook } from '../testBook.ts';
import { pilotView } from './pilot.ts';

describe('pilotView', () => {
  it('counts the days to the decision: 26 December to 15 January is 20', () => {
    expect(pilotView(emptyBook({ decisionOn: '2027-01-15' })).daysLeft).toBe(20);
    expect(pilotView(emptyBook({ decisionOn: '2026-12-26' })).daysLeft).toBe(0);
    expect(pilotView(emptyBook({ decisionOn: '2026-12-25' })).daysLeft).toBe(-1);
    expect(pilotView(emptyBook()).daysLeft).toBeNull();
  });

  it('works with an empty book', () => {
    expect(pilotView(emptyBook())).toMatchObject({ total: 0, rows: [], page: 0, pages: 1 });
  });

  it('shows active companies only, the ones using it most first, 10 a page', () => {
    const companies = [
      ...Array.from({ length: 40 }, (_, i) => aCompany(`c${String(i).padStart(2, '0')}`)),
      aCompany('busy', { activeDays: 7 }),
      aCompany('unknown', { activeDays: null }),
      aCompany('suspended', { active: false }),
    ];
    const book = emptyBook({ companies });
    expect(pilotView(book)).toMatchObject({ total: 42, pages: 5, page: 0 });
    expect(pilotView(book).rows).toHaveLength(10);
    expect(pilotView(book).rows[0]?.id).toBe('busy');
    expect(pilotView(book, { page: '5' }).rows.map((r) => r.id)).toEqual(['c39', 'unknown']);
    // A page past the end or a bad one still shows a page.
    expect(pilotView(book, { page: '99' }).page).toBe(4);
    expect(pilotView(book, { page: 'x' }).page).toBe(0);
  });
});
