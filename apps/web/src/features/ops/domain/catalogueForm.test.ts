import { describe, expect, it } from 'vitest';
import type { DraftModel, JobTypeRow, PlatformCompetencyRow } from './catalogueEditor.ts';
import {
  checkCompetency,
  checkJobType,
  checkPack,
  checkPlatformCompetency,
  competencySave,
  isDirty,
  jobTypeSave,
  jobTypeValuesFor,
  newCompetencyValues,
  newJobTypeValues,
  newDefault,
  newPackValues,
  newPlatformCompetencyValues,
  offeredDefaults,
  packSave,
  platformCompetencySave,
  platformCompetencyValuesFor,
  toggleJobType,
  weightTotal,
} from './catalogueForm.ts';

// AIV-P1-568: what each form checks and sends. Synthetic catalogue text only.
const row = (key: string): JobTypeRow => ({
  key,
  label: key,
  evidence: 'Shipped work',
  starters: ['a', 'b', 'c', 'd'],
  defaults: [{ competency: 'ai_engineering', weightPercent: 100, levelNeeded: 4, type: 'mandatory' }],
  family: 'ai_data',
  status: 'live',
  dependents: 0,
});
const LEVELS5 = { 1: 'Follows', 2: 'Helps', 3: 'Owns', 4: 'Leads', 5: 'Shapes' };
const competency = (key: string, status: PlatformCompetencyRow['status']): PlatformCompetencyRow => ({
  key,
  name: key.replace('_', ' '),
  meaning: 'Builds reliable systems.',
  evidence: 'Shipped systems',
  levels: LEVELS5,
  indicators: ['Writes evals'],
  negativeIndicators: [],
  status,
  jobTypes: [],
  skills: [{ skill: 'python', name: 'Python', importance: 4, role: 'supporting' }],
});
const draft: DraftModel = {
  version: 2,
  revision: 3,
  jobTypes: [
    { key: 'sales', label: 'Sales' },
    { key: 'product_design', label: 'Product design' },
  ],
  jobTypeEntries: [row('sales'), row('product_design')],
  packs: [],
  skillEntries: [],
  competencyEntries: [
    competency('system_design', 'live'),
    competency('ai_engineering', 'live'),
    competency('old_craft', 'archived'),
    competency('new_idea', 'draft'),
    competency('legacy_ops', 'deprecated'),
  ],
  familyOptions: [{ key: 'ai_data', label: 'AI and data' }],
  changes: [],
  usage: { jobTypes: {}, packs: {}, competencies: {}, skills: {}, platformCompetencies: {}, families: {} },
};
const at = { packKey: 'insurance', position: null };
const filled = {
  ...newCompetencyValues(),
  name: 'Claims processing systems',
  meaning: 'Builds the systems that take a claim from notice to payment.',
  evidence: 'Claims workflow code and tests',
  levels: {
    1: 'Follows a runbook',
    2: 'Works alone with guidance',
    3: 'Owns a claims service',
    4: 'Leads the hard cases',
    5: 'Designs the claims platform',
  },
  indicators: [],
  negativeIndicators: [],
  appliesTo: ['sales'],
  reason: 'Added for the insurance kit',
};

describe('toggleJobType', () => {
  it('ticking a default suggestion also applies the job type; unticking applies-to drops it from core', () => {
    const core = toggleJobType(newCompetencyValues(), 'core', 'software_engineering');
    expect(core).toMatchObject({ appliesTo: ['software_engineering'], core: ['software_engineering'] });
    expect(toggleJobType(core, 'appliesTo', 'software_engineering')).toMatchObject({ appliesTo: [], core: [] });
    expect(toggleJobType(core, 'core', 'software_engineering')).toMatchObject({
      appliesTo: ['software_engineering'],
      core: [],
    });
  });
});

describe('the job type form (AIV-P1-683)', () => {
  const values = {
    ...newJobTypeValues(draft),
    key: 'security_engineering',
    label: 'Security',
    evidence: 'Threat models',
    reason: 'Added for security jobs',
    competencies: [
      { competency: 'system_design', weightPercent: 60, levelNeeded: 3, type: 'mandatory' as const },
      { competency: 'ai_engineering', weightPercent: 40, levelNeeded: 4, type: 'desirable' as const },
    ],
  };

  it('a new job type goes last with no defaults; an edited one starts where it is, with its defaults and family', () => {
    expect(newJobTypeValues(draft)).toMatchObject({ position: 3, competencies: [], family: '' });
    expect(jobTypeValuesFor(draft, row('product_design'))).toMatchObject({
      position: 2,
      family: 'ai_data',
      competencies: [{ competency: 'ai_engineering', weightPercent: 100 }],
    });
  });

  it('sends the defaults in table order, the position from 0 and an offered family; no family keeps the one it has', () => {
    const sent = jobTypeSave(draft, true, null, { ...values, key: ' security_engineering ', position: 1 });
    expect(sent).toMatchObject({ version: 2, revision: 3, adding: true, key: 'security_engineering', position: 0 });
    expect(sent.competencies.map((c) => c.competency)).toEqual(['system_design', 'ai_engineering']);
    expect(sent).not.toHaveProperty('family');
    expect(jobTypeSave(draft, true, null, { ...values, family: 'ai_data' })).toMatchObject({
      family: 'ai_data',
    });
    // A family that is no longer offered is not sent back to be refused.
    expect(jobTypeSave(draft, false, 'published', { ...values, family: 'retired' })).not.toHaveProperty('family');
  });

  // SAFETY: mutation check: removed the total check from checkJobType -> 'weights that do not total 100 …' failed
  it('weights that do not total 100 are a problem; 100 is fine; no competency at all is its own problem', () => {
    const at95 = values.competencies.map((c, i) => (i === 0 ? { ...c, weightPercent: 55 } : c));
    expect(weightTotal(at95)).toBe(95);
    expect(checkJobType(draft, true, null, { ...values, competencies: at95 }, true)).toEqual({ weights: true });
    expect(checkJobType(draft, true, null, values, true)).toEqual({});
    expect(checkJobType(draft, true, null, { ...values, competencies: [] }, false)).toEqual({ competencies: true });
  });

  it('the picker offers published and deprecated competencies not in the table, by name; a new row takes what is left', () => {
    expect(offeredDefaults(draft, [{ competency: 'system_design' }]).map((c) => c.key)).toEqual([
      'ai_engineering',
      'legacy_ops',
    ]);
    expect(newDefault('legacy_ops', [{ weightPercent: 70 }])).toEqual({
      competency: 'legacy_ops',
      weightPercent: 30,
      levelNeeded: 3,
      type: 'mandatory',
    });
    expect(newDefault('legacy_ops', [{ weightPercent: 100 }]).weightPercent).toBe(1);
  });
});

describe('the competency form (AIV-P1-683)', () => {
  const live = competency('ai_engineering', 'live');

  it('sends its fields, its linked skills and the indicators it had; a new one starts with none', () => {
    const sent = platformCompetencySave(draft, live, 'published', {
      ...platformCompetencyValuesFor(live),
      reason: 'Clearer levels after review',
    });
    expect(sent).toEqual({
      version: 2,
      revision: 3,
      adding: false,
      key: 'ai_engineering',
      name: 'ai engineering',
      meaning: 'Builds reliable systems.',
      evidence: 'Shipped systems',
      levels: LEVELS5,
      skills: [{ skill: 'python', importance: 4, role: 'supporting' }],
      indicators: ['Writes evals'],
      negativeIndicators: [],
      reason: 'Clearer levels after review',
    });
    expect(platformCompetencySave(draft, undefined, null, newPlatformCompetencyValues())).toMatchObject({
      adding: true,
      indicators: [],
      negativeIndicators: [],
    });
  });

  it('names an empty level row and needs the evidence', () => {
    const values = {
      ...platformCompetencyValuesFor(live),
      levels: { ...LEVELS5, 2: '' },
      evidence: '',
      reason: 'Clearer levels after review',
    };
    expect(checkPlatformCompetency(draft, live, 'published', values, true)).toEqual({
      evidence: true,
      'levels.2': true,
    });
  });
});

describe('Scenario: Errors say how to fix them', () => {
  it('an empty name is a problem on submit, and the first of them in the schema', () => {
    expect(checkPack(draft, null, null, { ...newPackValues(), key: 'insurance', label: '' }, false)).toEqual({
      label: true,
    });
    expect(checkCompetency(draft, at, null, { ...filled, name: '' }, true)).toEqual({ name: true });
  });

  // SAFETY: mutation check: removed withReason from checkCompetency -> this test failed
  it('publishing needs the reason; saving a draft does not', () => {
    const noReason = { ...filled, reason: '' };
    expect(checkCompetency(draft, at, null, noReason, true)).toEqual({ reason: true });
    expect(checkCompetency(draft, at, null, noReason, false)).toEqual({});
    expect(checkCompetency(draft, at, null, { ...noReason, reason: 'short' }, false)).toEqual({ reason: true });
  });

  it('names the level row that is empty, and asks for the evidence the schema lets through', () => {
    expect(
      checkCompetency(draft, at, null, { ...filled, levels: { ...filled.levels, 3: '' }, evidence: ' ' }, true),
    ).toEqual({
      'levels.3': true,
      evidence: true,
    });
  });
});

describe('Scenario: Save is the main save (AIV-P1-761)', () => {
  const pack = { ...newPackValues(), key: 'insurance', label: 'Insurance', reason: 'Starting the kit now' };

  it('a new entry is never sent as a draft', () => {
    expect(packSave(draft, null, null, pack)).toMatchObject({ reason: 'Starting the kit now' });
    expect(packSave(draft, null, null, pack)).not.toHaveProperty('draft');
  });

  it('saving a draft entry moves it to published in the same save', () => {
    expect(competencySave(draft, { packKey: 'insurance', position: 0 }, 'draft', filled)).toMatchObject({
      draft: false,
    });
    expect(competencySave(draft, { packKey: 'insurance', position: 0 }, 'published', filled)).not.toHaveProperty(
      'draft',
    );
  });

  it('an empty reason is not sent, so it is never an invalid one', () => {
    expect(packSave(draft, null, null, { ...pack, reason: '  ', duplicateReason: '' })).not.toHaveProperty('reason');
  });
});

describe('isDirty', () => {
  it('is true once the form differs from the record, and false again when it matches', () => {
    expect(isDirty(newPackValues(), newPackValues())).toBe(false);
    expect(isDirty(newPackValues(), { ...newPackValues(), label: 'x' })).toBe(true);
  });
});
