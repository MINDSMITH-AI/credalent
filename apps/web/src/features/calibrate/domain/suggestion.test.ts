import { describe, expect, it } from 'vitest';
import { suggestionView } from './suggestion.ts';

// AIV-P2-072: assessment's suggestion as the page shows it. Synthetic cast only.
describe('suggestionView', () => {
  it('splits the weights into raised and lowered, and names the moved candidates', () => {
    const view = suggestionView(
      {
        status: 'suggested',
        rubricVersionId: 'v2',
        version: 2,
        weights: [
          { competencyId: 'product', name: 'Product judgement', from: 15, to: 20 },
          { competencyId: 'python', name: 'Python service engineering', from: 60, to: 55 },
        ],
        views: [{ candidateId: 'rana', userId: 'layla' }],
        drafted: 0,
        moves: [
          { candidateId: 'rana', from: 19, to: 8 },
          { candidateId: 'left', from: 4, to: 4 },
        ],
        topThreeSame: true,
      },
      new Map([['rana', 'Rana Malik']]),
      null,
    );
    expect(view).toMatchObject({
      raised: [{ name: 'Product judgement', from: 15, to: 20 }],
      lowered: [{ name: 'Python service engineering', points: 5 }],
      weights: [
        { competencyId: 'product', from: 15, to: 20 },
        { competencyId: 'python', from: 60, to: 55 },
      ],
      moves: [
        { name: 'Rana Malik', from: 19, to: 8 },
        { name: null, from: 4, to: 4 },
      ],
    });
  });

  it('names the hiring owner of a proposal, and nobody else', () => {
    expect(suggestionView({ status: 'proposed', version: 3, inForce: 2 }, new Map(), 'Head of Engineering')).toEqual({
      status: 'proposed',
      version: 3,
      inForce: 2,
      owner: 'Head of Engineering',
    });
    expect(suggestionView({ status: 'none', version: 2 }, new Map(), 'Head of Engineering')).toEqual({
      status: 'none',
    });
  });
});
