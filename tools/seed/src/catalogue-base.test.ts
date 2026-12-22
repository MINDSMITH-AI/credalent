import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseMigration, baseProblems, readBase } from './catalogue-base.ts';

// AIV-P1-720: the base catalogue's data keeps its rules, and the committed migration is what the data generates.
const base = readBase();

describe('The base catalogue (AIV-P1-720)', () => {
  it('keeps every rule: keys, names, weights of 100, links, aliases, fairness', () => {
    expect(baseProblems(base)).toEqual([]);
  });

  it('reports what breaks a rule', () => {
    const [first] = base.jobTypes;
    if (!first) throw new Error('no job type');
    const [one, two] = Object.entries(base.skills);
    if (!one || !two) throw new Error('no skills');
    const [skill, skillData] = one;
    const broken = {
      ...base,
      jobTypes: [{ ...first, competencies: first.competencies.slice(1) }, ...base.jobTypes.slice(1)],
      skills: {
        ...base.skills,
        [skill]: { ...skillData, aliases: [two[1].name], description: 'Worked at Careem.' },
      },
    };
    const problems = baseProblems(broken);
    expect(problems).toContain(`job type ${first.key}: weights do not total 100`);
    expect(problems.some((p) => p.includes(`names both`))).toBe(true);
    expect(problems).toContain(`skill ${skill}: breaks the fairness rule (an employer or an origin)`);
  });

  it('is the migration committed in the jobs module', () => {
    const committed = readFileSync(
      join(
        import.meta.dirname,
        '..',
        '..',
        '..',
        'modules',
        'jobs',
        'src',
        'infrastructure',
        'migrations',
        '0049_catalogue_base.sql',
      ),
      'utf8',
    );
    expect(baseMigration(base)).toBe(committed);
  });
});
