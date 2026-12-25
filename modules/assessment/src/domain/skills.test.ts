import { describe, it, expect } from 'vitest';
import type { ApprovedSkill } from '@credalent/jobs';
import { disputedSkills, resolveSkill, weight, scoreSkills, type SkillFinding } from './skills.ts';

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
  it('a skill named only by a shared term reads unresolved, with no credit', () => {
    const scored = scoreSkills('v', [python, docker], [], 'same', new Set(['platform:docker']));
    expect(scored?.rows.map((r) => [r.unresolved, r.level, r.claimed])).toEqual([
      [undefined, null, null],
      [true, null, null],
    ]);
    // A real claim on the same skill is shown as the claim it is, not hidden behind "unresolved".
    const claimed = scoreSkills('v', [python, docker], [claim], 'same', new Set(['platform:docker']));
    expect(claimed?.rows[1]).toMatchObject({ claimed: 4 });
    expect(claimed?.rows[1]).not.toHaveProperty('unresolved');
  });
  it('a skill a disputed source names says it is contradicted, and scores nothing from it (AIV-P1-564)', () => {
    const scored = scoreSkills('v', [python, docker], [], 'same', new Set(), {
      contradicted: new Set(['platform:docker']),
    });
    expect(scored?.rows.map((r) => [r.contradicted, r.level])).toEqual([
      [undefined, null],
      [true, null],
    ]);
  });
  // SAFETY: mutation check: read every item, not only those with openContradiction -> this test failed
  it('contradicts only what an open line names; the rest of its source is set aside, never unmentioned (AIV-P1-564)', () => {
    const lines = [
      { sourceId: 'cv', excerpt: 'Led a team of 12 engineers', openContradiction: true },
      { sourceId: 'cv', excerpt: 'Python', openContradiction: false },
      { sourceId: 'other', excerpt: 'Docker' },
    ];
    const marked = disputedSkills(lines, new Set(['cv']), [python, docker]);
    expect([[...marked.contradicted], [...marked.setAside]]).toEqual([[], ['platform:python']]);
    expect(scoreSkills('v', [python, docker], [], 'same', new Set(), marked)?.rows.map((r) => r.setAside)).toEqual([
      true,
      undefined,
    ]);
    const open = disputedSkills([{ sourceId: 'cv', excerpt: 'Ran Docker', openContradiction: true }], new Set(['cv']), [
      python,
      docker,
    ]);
    expect([...open.contradicted]).toEqual(['platform:docker']);
  });
  // SAFETY: mutation check: matched contradicted lines on every term, shared ones too -> this test failed
  it('a term two skills share contradicts neither, and neither reads unmentioned (AIV-P1-564)', () => {
    const shared = [python, docker].map((s) => ({ ...s, aliases: ['Spring'], ambiguous: ['Spring'] }));
    const marked = disputedSkills(
      [{ sourceId: 'cv', excerpt: 'Spring', openContradiction: true }],
      new Set(['cv']),
      shared,
    );
    expect([[...marked.contradicted], [...marked.setAside]]).toEqual([[], ['platform:python', 'platform:docker']]);
  });
  it('no requirements or no evidence has no invented score', () => {
    expect(scoreSkills('v', [], [], 'same')).toBeNull();
    expect(score()).toMatchObject({ backedScore: null, upperBound: null, covered: 0, confidence: null });
  });
  // SAFETY: mutation check: counted claims as submitted -> claims never contribute failed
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

// SAFETY: mutation check: removed origin check -> deduplicates related failed
it('deduplicates related origins and repeated excerpts, preserving all citations', () => {
  const original = { ...code, origin: 0, quoteKey: 'work' };
  const row = score(
    original,
    { ...original, itemId: 'second', quoteKey: 'work again' },
    { ...original, itemId: 'third', origin: 1 },
  )?.rows[0];
  expect(row?.evidenceCount).toBe(1);
  expect(row?.citations).toHaveLength(3);
});
// SAFETY: mutation check: removed independence guard -> only independent failed
it('only independent work for this skill and level can confirm a document', () => {
  const document = { ...code, origin: 1, quoteKey: 'diagram', document: true };
  const other = { ...code, itemId: 'repo', quoteKey: 'implementation', origin: 2, independent: true, commit: 'head' };
  for (const evidence of [
    { ...other, competencyId: 'platform:docker' },
    { ...other, independent: false },
    { ...other, level: 1 },
    { ...other, origin: 1 },
    { ...other, quoteKey: 'diagram' },
    { ...other, provenance: 'claim' as const },
  ]) {
    expect(score(document, evidence)?.rows[0]?.citations[0]?.backed).toBe(false);
  }
  expect(score(document, other)?.rows[0]?.citations[0]?.provenance).toBe('corroborated');
});
it('expert needs corroboration from a second repository and distinct work', () => {
  const first = {
    ...code,
    origin: 1,
    quoteKey: 'first',
    level: 5,
    strength: 'strong' as const,
    commit: 'a',
    independent: true,
  };
  expect(score(first)?.rows[0]?.level).toBe(4);
  expect(score(first, { ...first, itemId: 'other', origin: 2, quoteKey: 'second', commit: 'b' })).toMatchObject({
    confidence: 'High',
    covered: 1,
  });
});
