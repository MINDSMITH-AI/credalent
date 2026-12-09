import { describe, expect, it } from 'vitest';
import { heaviestTwo } from './apply.ts';

// AIV-P3-008: the form asks for links to the two competencies the job weighs most.
const c = (name: string, weightPercent: number) => ({
  name,
  candidateEvidence: `${name} you can show`,
  evidenceExpected: `${name} they did`,
  weightPercent,
});

describe('heaviestTwo', () => {
  it('Scenario Outline: the work section asks for the two heaviest competencies, in weight order', () => {
    const rubric = [
      c('Python service engineering', 15),
      c('LLM systems in production', 25),
      c('Clear technical writing', 10),
      c('Retrieval and evaluation', 20),
    ];
    expect(heaviestTwo(rubric)).toEqual([
      { name: 'LLM systems in production', candidateEvidence: 'LLM systems in production you can show' },
      { name: 'Retrieval and evaluation', candidateEvidence: 'Retrieval and evaluation you can show' },
    ]);
  });

  it('returns no weight, and keeps the rubric order between equal weights', () => {
    const picked = heaviestTwo([c('A', 20), c('B', 20), c('C', 20)]);
    expect(picked.map((p) => p.name)).toEqual(['A', 'B']);
    expect(JSON.stringify(picked)).not.toContain('weight');
    // AIV-P1-374: the recruiter's third-person wording never reaches the form.
    expect(JSON.stringify(picked)).not.toContain('they did');
  });

  it('gives what there is for a rubric with fewer than two competencies', () => {
    expect(heaviestTwo([c('A', 100)])).toHaveLength(1);
    expect(heaviestTwo([])).toEqual([]);
  });
});
