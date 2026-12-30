import { CV_SKILL_LIMIT } from './cv.ts';
import { describe, expect, it } from 'vitest';
import { matchMentions, noRelatedSkills } from './mentions.ts';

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

const must = (id: string, name: string, skills: string[]) => ({ id, name, evidenceExpected: '', skills });
// SAFETY: mutation check: `shared` always false -> "a skill linked to most must-haves" failed (all "mentioned")
describe('a skill linked to most must-haves', () => {
  const guide = [
    must('c1', 'Strong Python programming skills', ['Python', 'PyTorch']),
    must('c2', 'Fine-tuning small models', ['Python', 'PyTorch', 'LoRA']),
    must('c3', 'Explaining results to managers', ['Python', 'PyTorch']),
  ];
  const mentions = (cv: string, of = guide) => matchMentions(of, [cv]).map((m) => m.mention);

  it('counts only for the must-have whose own words name it, and cannot tell for the rest', () => {
    expect(mentions('Excel reports and some Python')).toEqual(['mentioned', 'cannot_tell', 'cannot_tell']);
    expect(mentions('Tuned a model with LoRA in Python')).toEqual(['mentioned', 'mentioned', 'cannot_tell']);
    expect(mentions('Excel reports')).toEqual(['not_mentioned', 'not_mentioned', 'not_mentioned']);
  });

  it('one must-have without it changes nothing', () => {
    const four = [...guide, must('c4', 'Arabic language data', ['Arabic'])];
    expect(mentions('Excel reports and some Python', four)).toEqual([
      'mentioned',
      'cannot_tell',
      'cannot_tell',
      'not_mentioned',
    ]);
  });

  it('two of three is most', () => {
    const three = [...guide.slice(1), must('c4', 'Arabic language data', ['Arabic'])];
    expect(mentions('Excel reports and some Python', three)).toEqual(['cannot_tell', 'cannot_tell', 'not_mentioned']);
  });

  it('still counts with fewer than three must-haves', () => {
    expect(mentions('Some Python', guide.slice(1))).toEqual(['mentioned', 'mentioned']);
  });

  it('still keeps the person: it is a related skill', () => {
    expect(noRelatedSkills(guide, [{ excerpt: 'PyTorch', limit: CV_SKILL_LIMIT }])).toBe(false);
  });
});

const skill = (excerpt: string) => ({ excerpt, limit: CV_SKILL_LIMIT });
const line = (excerpt: string) => ({ excerpt, limit: 'CV statement only.' });

describe('AIV-P2-155: no related skills', () => {
  const guide = [{ id: 'c1', name: 'Test automation', evidenceExpected: 'Playwright tests', skills: [] }];
  it('leaves out only listed skills with nothing related anywhere in the evidence', () => {
    expect(noRelatedSkills(guide, [skill('Figma')])).toBe(true);
    expect(noRelatedSkills(guide, [skill('Figma'), line('Wrote Playwright suites.')])).toBe(false);
    expect(noRelatedSkills(guide, [skill('Playwright')])).toBe(false);
  });

  it('leaves nobody out with no listed skill, or a guide that names no skill', () => {
    expect(noRelatedSkills(guide, [line('Led a team.')])).toBe(false);
    expect(noRelatedSkills(guide, [])).toBe(false);
    const wordless = [{ id: 'c2', name: 'Communication', evidenceExpected: 'A document', skills: [] }];
    expect(noRelatedSkills(wordless, [skill('Figma')])).toBe(false);
  });
});
