import { describe, expect, it } from 'vitest';
import { britishSpelling, oneCompetencyPerLine } from './draftTidy.ts';

// AIV-P1-485: British spelling and one competency for one line. Synthetic text only.

const cite = (start: number, end: number) => ({ sourceId: 'description', quote: 'q', start, end });
const item = (
  name: string,
  weight: number,
  type: 'mandatory' | 'desirable',
  ...citations: ReturnType<typeof cite>[]
) => ({
  name,
  evidenceExpected: 'Work to inspect',
  weight,
  level: 3,
  type,
  citations,
});

describe('Scenario: British spelling', () => {
  it('writes the listed words in British spelling, keeping their capital', () => {
    expect(britishSpelling('Organization design and Authorization, prioritizing organizations')).toBe(
      'Organisation design and Authorisation, prioritising organisations',
    );
  });
});

describe('Scenario: One line backs one competency', () => {
  // SAFETY: mutation check: sameSpan made to return false -> the merge test failed (two competencies counted one line)
  it('joins items citing one line whose names share a word, adding weight', () => {
    const { items, merged } = oneCompetencyPerLine([
      item('Incident response', 20, 'desirable', cite(0, 40)),
      item('Incident postmortems', 10, 'mandatory', cite(0, 40)),
      item('Hiring', 10, 'mandatory', cite(0, 40)),
      item('Incident review', 10, 'mandatory', cite(50, 90)),
    ]);
    expect(merged).toBe(1);
    expect(items.map((i) => [i.name, i.weight, i.type])).toEqual([
      ['Incident response', 30, 'mandatory'],
      ['Hiring', 10, 'mandatory'],
      ['Incident review', 10, 'mandatory'],
    ]);
  });
});
