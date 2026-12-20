import { describe, expect, it } from 'vitest';
import { JobError } from './job.ts';
import {
  assertValidSkillRequirements,
  diffSkillUpgrade,
  snapshotOf,
  type ResolvedSkill,
  type SkillRequirement,
} from './rubric-skills.ts';

// AIV-P1-560: weight totals, skill-under-competency rules, no duplicate skill, the upgrade diff. Synthetic text only.

const skill = (patch: Partial<ResolvedSkill> & Pick<ResolvedSkill, 'key'>): ResolvedSkill => ({
  aliases: [],
  source: 'platform',
  name: patch.key,
  category: 'technical',
  levels: ['L1', 'L2', 'L3', 'L4', 'L5'],
  offered: true,
  state: 'published',
  links: [],
  ...patch,
});
const req = (patch: Partial<SkillRequirement> = {}): SkillRequirement => ({
  skillKey: 'vector_search',
  source: 'platform',
  competencies: ['Retrieval design'],
  levelNeeded: 4,
  type: 'mandatory',
  weightPercent: null,
  ...patch,
});
const known = [skill({ key: 'vector_search' }), skill({ key: 'reranking' }), skill({ key: 'old_one', offered: false })];
const COMPETENCIES = ['Retrieval design', 'Cost and reliability'];
const code = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    return e instanceof JobError ? e.code : 'other';
  }
  return null;
};
const check = (reqs: SkillRequirement[], kept: SkillRequirement[] = []) =>
  code(() => assertValidSkillRequirements(reqs, COMPETENCIES, known, kept));

const three = (a: number, b: number, c: number) => [
  req({ weightPercent: a }),
  req({ skillKey: 'reranking', weightPercent: b }),
  req({ skillKey: 'vector_search2', weightPercent: c }),
];

describe('skill requirements', () => {
  it('accepts none, and accepts unweighted ones', () => {
    expect(check([])).toBeNull();
    expect(check([req(), req({ skillKey: 'reranking' })])).toBeNull();
  });
  it('Scenario: Skill weights are separate: 50, 30, 20 pass; 60, 30, 20 are refused with the message', () => {
    const withThird = [...known, skill({ key: 'vector_search2' })];
    const run = (w: [number, number, number]) =>
      code(() => assertValidSkillRequirements(three(...w), COMPETENCIES, withThird));
    expect(run([50, 30, 20])).toBeNull();
    expect(run([60, 30, 20])).toBe('skill_weights_total');
    expect(new JobError('skill_weights_total').message).toBe('Skill weights must total 100');
  });
  it('refuses weights on some skills only, and a weight outside 1 to 100', () => {
    expect(check([req({ weightPercent: 100 }), req({ skillKey: 'reranking' })])).toBe('skill_weights_mixed');
    expect(check([req({ weightPercent: 0 })])).toBe('skill_weight');
  });
  it('needs at least one competency of this rubric, matched without case or extra spaces', () => {
    expect(check([req({ competencies: [] })])).toBe('skill_competency');
    expect(check([req({ competencies: ['Not in the rubric'] })])).toBe('skill_competency');
    expect(check([req({ competencies: ['retrieval   DESIGN', 'Cost and reliability'] })])).toBeNull();
  });
  it('refuses the same skill twice, a level outside 1 to 5 and an unknown skill', () => {
    expect(check([req(), req()])).toBe('skill_duplicate');
    expect(check([req({ levelNeeded: 6 })])).toBe('skill_level');
    expect(check([req({ skillKey: 'nope' })])).toBe('skill_unknown');
    expect(check([req({ source: 'workspace' })])).toBe('skill_unknown');
  });
  it('refuses more than 50 skills with its own code', () => {
    const many = Array.from({ length: 51 }, (_, i) => req({ skillKey: `s${i}` }));
    expect(check(many)).toBe('skill_limit');
  });
  it('keeps a retired skill only where the version already held it', () => {
    expect(check([req({ skillKey: 'old_one' })])).toBe('skill_unknown');
    expect(check([req({ skillKey: 'old_one' })], [req({ skillKey: 'old_one' })])).toBeNull();
  });
});

const approved = (name: string, levelText: string, patch: Partial<SkillRequirement> = {}) => ({
  ...req(patch),
  snapshot: { name, category: 'technical' as const, levelText, source: 'platform' as const },
});

const run = (required: ReturnType<typeof approved>[], after: ResolvedSkill[], before = new Set<string>()) =>
  diffSkillUpgrade({ required, competencies: COMPETENCIES, before, after });

describe('upgrade diff', () => {
  it('names a rename, a changed level text, a deprecation and a newly linked skill', () => {
    const changes = run(
      [
        approved('Vector search', 'L4'),
        approved('Reranking', 'old', { skillKey: 'reranking' }),
        approved('Gone', 'L4', { skillKey: 'gone' }),
      ],
      [
        skill({ key: 'vector_search', name: 'Vector retrieval' }),
        skill({ key: 'reranking', name: 'Reranking', levels: ['a', 'b', 'c', 'new', 'e'] }),
        skill({ key: 'gone', name: 'Gone', state: 'archived', offered: false }),
        skill({ key: 'fresh', name: 'Fresh', links: [{ packKey: null, competency: 'retrieval design' }] }),
        skill({ key: 'unlinked', name: 'Unlinked' }),
      ],
    );
    expect(changes).toEqual([
      { kind: 'renamed', key: 'vector_search', from: 'Vector search', to: 'Vector retrieval' },
      { kind: 'level_text', key: 'reranking', name: 'Reranking', level: 4 },
      { kind: 'deprecated', key: 'gone', name: 'Gone' },
      { kind: 'added', key: 'fresh', name: 'Fresh' },
    ]);
  });
  it('is empty when nothing moved, and an old skill is not added again', () => {
    const same = skill({ key: 'vector_search', name: 'Vector search' });
    expect(run([approved('Vector search', 'L4')], [same])).toEqual([]);
    expect(
      run([], [skill({ key: 'seen', links: [{ packKey: null, competency: 'Retrieval design' }] })], new Set(['seen'])),
    ).toEqual([]);
  });
  it('snapshots the name, category and the required level text', () => {
    expect(snapshotOf(skill({ key: 'vector_search', name: 'Vector search' }), 4)).toEqual({
      name: 'Vector search',
      category: 'technical',
      levelText: 'L4',
      source: 'platform',
    });
  });
});
