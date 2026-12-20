import { describe, expect, it } from 'vitest';
import { matchMentions } from './mentions.ts';

// AIV-P2-159 "What matches". Synthetic text only.
const one = (skills: string[], cv: string, name = 'Delivery', evidenceExpected = 'A document') =>
  matchMentions([{ id: 'c1', name, evidenceExpected, skills }], [cv])[0]?.mention;

describe('matchMentions', () => {
  it.each([
    [['Playwright'], 'playwright', 'mentioned'],
    [['Kubernetes', 'K8s'], 'K8s', 'mentioned'],
    [['Java'], 'JavaScript', 'not_mentioned'],
    [['C'], 'C++', 'not_mentioned'],
    [['C'], 'C#', 'not_mentioned'],
    [['C++'], 'Wrote C++.', 'mentioned'],
    [['REST Assured'], 'API checks with rest-assured', 'mentioned'],
  ])('%j against "%s" is %s', (skills, cv, mention) => {
    expect(one(skills, cv)).toBe(mention);
  });

  it("looks for the skills the competency's own wording asks for", () => {
    expect(one([], 'Built suites in Cypress', 'Test automation', 'A repository')).toBe('mentioned');
    expect(one([], 'Built suites', 'Test automation', 'A repository')).toBe('not_mentioned');
  });

  it('cannot tell with no term, and a multi-word term never spans two claims', () => {
    expect(one([], 'Led a team')).toBe('cannot_tell');
    expect(
      matchMentions(
        [{ id: 'c1', name: 'Delivery', evidenceExpected: '', skills: ['REST Assured'] }],
        ['REST', 'Assured'],
      )[0]?.mention,
    ).toBe('not_mentioned');
  });
});
