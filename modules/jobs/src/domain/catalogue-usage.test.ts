import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '../infrastructure/catalogue-v1.fixture.ts';
import { competencyUseKey, dependents, mergeUse, type WorkspaceUse } from './catalogue-usage.ts';

const use = (jobTypes: Record<string, number>, packs: Record<string, number> = {}): WorkspaceUse => ({
  jobTypes,
  packs,
  competencies: {},
  skills: {},
  platformCompetencies: {},
});

describe('Scenario: Usage shows counts, not names', () => {
  it('adds up workspaces and jobs per definition and skips a workspace with none', () => {
    const total = mergeUse(
      [use({ sales: 3, data_ml: 1 }), use({ sales: 24 }), use({ sales: 0 }), use({})],
      CATALOGUE_V1,
    );
    expect(total.jobTypes).toEqual({ sales: { workspaces: 2, jobs: 27 }, data_ml: { workspaces: 1, jobs: 1 } });
  });

  // SAFETY: mutation check: returned the merged competencies unfiltered -> this test failed (the workspace's wording came out)
  it("leaves out any competency name that is not the catalogue's own, so a workspace's wording never leaves", () => {
    const pack = CATALOGUE_V1.packs[0];
    const own = pack?.competencies[0];
    if (!pack || !own) throw new Error('no competency');
    const total = mergeUse(
      [
        {
          ...use({}),
          competencies: {
            [competencyUseKey(pack.key, own.name)]: 2,
            [competencyUseKey(pack.key, 'Our bespoke payroll quirks')]: 5,
          },
        },
      ],
      CATALOGUE_V1,
    );
    expect(Object.keys(total.competencies)).toEqual([competencyUseKey(pack.key, own.name)]);
    expect(JSON.stringify(total)).not.toContain('bespoke');
  });

  it('counts skills by key, other competencies by their name and families by their job types (AIV-P2-244)', () => {
    const competency = { key: 'code_review', name: 'Code review' } as (typeof CATALOGUE_V1.competencies)[number];
    const jobType = CATALOGUE_V1.jobTypes.find((t) => t.key === 'sales') as (typeof CATALOGUE_V1.jobTypes)[number];
    const catalogue = {
      ...CATALOGUE_V1,
      families: [{ key: 'commercial', label: { en: 'Commercial' }, state: 'archived' as const }],
      jobTypes: [{ ...jobType, family: 'commercial' }],
      competencies: [competency],
      skills: [{ key: 'kubernetes' } as (typeof CATALOGUE_V1.skills)[number]],
    };
    const total = mergeUse(
      [
        { ...use({ sales: 2 }), skills: { kubernetes: 3, gone: 1 }, platformCompetencies: { 'code review': 1 } },
        { ...use({ sales: 1 }), skills: {}, platformCompetencies: { 'our own wording': 4 } },
      ],
      catalogue,
    );
    expect(total.skills).toEqual({ kubernetes: { workspaces: 1, jobs: 3 } });
    expect(total.platformCompetencies).toEqual({ code_review: { workspaces: 1, jobs: 1 } });
    expect(total.families).toEqual({ commercial: { workspaces: 2, jobs: 3 } });
  });

  it('keys a competency by pack and its name without case or extra spaces', () => {
    expect(competencyUseKey('healthcare', ' Prompt  Engineering ')).toBe(
      competencyUseKey('healthcare', 'prompt engineering'),
    );
  });
});

describe('definitions that depend on another', () => {
  it('counts the competencies and hints that apply to a job type, a pack, a region, leaving archived ones out', () => {
    const pack = CATALOGUE_V1.packs.find((p) => p.key === 'payments_fintech');
    if (!pack) throw new Error('no pack');
    expect(dependents(CATALOGUE_V1, { kind: 'pack', key: 'payments_fintech' })).toBe(
      pack.competencies.length + pack.hints.length,
    );
    const archived = {
      ...CATALOGUE_V1,
      packs: CATALOGUE_V1.packs.map((p) =>
        p.key === 'payments_fintech'
          ? { ...p, competencies: p.competencies.map((c) => ({ ...c, state: 'archived' as const })) }
          : p,
      ),
    };
    expect(dependents(archived, { kind: 'pack', key: 'payments_fintech' })).toBe(pack.hints.length);
    expect(dependents(CATALOGUE_V1, { kind: 'jobType', key: 'software_engineering' })).toBeGreaterThan(0);
    expect(dependents(CATALOGUE_V1, { kind: 'region', key: 'ksa' })).toBeGreaterThan(0);
    expect(dependents(CATALOGUE_V1, { kind: 'region', key: 'nowhere' })).toBe(0);
  });
});
