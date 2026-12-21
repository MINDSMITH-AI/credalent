import { describe, it, expect } from 'vitest';
import type { ApprovedSkill } from '@credalent/jobs';
import { resolveSkill, weight, scoreSkills, type SkillFinding } from './skills.ts';

const python: ApprovedSkill = {
  skillKey: 'python',
  source: 'platform',
  name: 'Python',
  aliases: [],
  ambiguous: [],
  levels: ['Basic', 'Developing', 'Proficient', 'Advanced', 'Expert'],
  levelNeeded: 4,
  type: 'mandatory',
  weightPercent: 60,
  links: [],
  competencies: ['Backend', 'Deployment'],
};
const docker: ApprovedSkill = { ...python, skillKey: 'docker', name: 'Docker', weightPercent: 40 };
const code: SkillFinding = {
  itemId: 'item',
  competencyId: 'platform:python',
  confidence: 0.9,
  level: 2,
  strength: 'medium',
  provenance: 'submitted',
  start: 0,
  end: 12,
};
const claim: SkillFinding = {
  ...code,
  itemId: 'cv',
  competencyId: 'platform:docker',
  level: 4,
  provenance: 'claim',
  strength: 'claim',
  cvLine: 'line',
};
const score = (...items: SkillFinding[]) => scoreSkills('v', [python, docker], items, 'same');
describe('Policy 3 skill assessment', () => {
  it('normalises pinned aliases without confusing related tools or resolving a shared alias', () => {
    const pinned = ['Azure OpenAI', 'LangChain', 'LangChain.js', 'Spring Framework', 'Spring Boot'].map((name, i) => ({
      ...python,
      name,
      skillKey: String(i),
      aliases: i === 0 ? ['AOAI'] : i > 2 ? ['Spring'] : [],
    }));
    expect(['aoai', 'LangChain', 'LangChain.js', 'Spring', 'unknown'].map((n) => resolveSkill(n, pinned))).toEqual([
      'platform:0',
      'platform:1',
      'platform:2',
      null,
      null,
    ]);
  });
  it.each([
    ['fundamental', 4],
    ['supporting', 2],
  ] as const)('%s weights a shared skill once', (role, expected) => {
    const link = { competency: 'Backend', importance: 4, role };
    expect(weight({ ...python, weightPercent: null, links: [link, { ...link, competency: 'Deployment' }] })).toBe(
      expected,
    );
  });
  it('no requirements or no evidence has no invented score', () => {
    expect(scoreSkills('v', [], [], 'same')).toBeNull();
    expect(score()).toMatchObject({ backedScore: null, upperBound: null, covered: 0, confidence: null });
  });
  it('claims never contribute to backed proficiency at any level', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const cv = { ...claim, level };
      expect(score(cv)).toMatchObject({ backedScore: 0, covered: 0 });
      expect(score(code, cv)?.backedScore).toBe(30);
    }
    expect(score(claim)?.rows[1]).toMatchObject({ level: null, status: 'unverified', claimed: 4 });
  });
  it('shared Python work contributes once, distinct from mapping confidence', () => {
    const a = score(code, { ...code, itemId: 'copy' }, claim);
    expect(a).toMatchObject({ covered: 1, backedScore: 30, upperBound: 70 });
    expect(a?.rows[0]).toMatchObject({ level: 2, levelText: 'Developing', required: 4, status: 'below' });
    expect(score({ ...code, confidence: 0.2 })?.backedScore).toBe(30);
    expect(a).toEqual(score(code, { ...code, itemId: 'copy' }, claim));
  });
  it('one CV line widens only one requirement', () => {
    expect(score(claim, { ...claim, competencyId: code.competencyId })?.upperBound).toBe(60);
  });
});
