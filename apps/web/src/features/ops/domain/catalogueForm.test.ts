import { describe, expect, it } from 'vitest';
import type { DraftModel, JobTypeRow } from './catalogueEditor.ts';
import {
  checkCompetency,
  checkJobType,
  checkPack,
  competencySave,
  isDirty,
  jobTypeSave,
  jobTypeValuesFor,
  newCompetencyValues,
  newJobTypeValues,
  newPackValues,
  packSave,
  toggleJobType,
} from './catalogueForm.ts';

// AIV-P1-568: what each form checks and sends. Synthetic catalogue text only.
const row = (key: string): JobTypeRow => ({
  key,
  label: key,
  evidence: 'Shipped work',
  starters: ['a', 'b', 'c', 'd'],
  status: 'live',
  dependents: 0,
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
  regionEntries: [],
  hintEntries: [],
  skillEntries: [],
  familyOptions: [],
  changes: [],
  usage: { jobTypes: {}, packs: {}, competencies: {} },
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

describe('the job type form', () => {
  it('a new job type goes last; an edited one starts where it is', () => {
    expect(newJobTypeValues(draft)).toMatchObject({ position: 3, starters: ['', '', '', ''] });
    expect(jobTypeValuesFor(draft, row('product_design'))).toMatchObject({ position: 2 });
    expect(
      jobTypeSave(
        draft,
        true,
        null,
        { ...newJobTypeValues(draft), key: ' security_engineering ', position: 1 },
        'publish',
      ),
    ).toMatchObject({ version: 2, revision: 3, adding: true, key: 'security_engineering', position: 0 });
  });

  it('needs exactly four starters, and says which field to fix', () => {
    const values = {
      ...newJobTypeValues(draft),
      key: 'security_engineering',
      label: 'Security',
      evidence: 'x',
      reason: 'Added it' + '.'.repeat(8),
    };
    expect(checkJobType(draft, true, null, { ...values, starters: ['a', 'b', 'c', ''] }, 'publish')).toEqual({
      starters: true,
    });
    expect(checkJobType(draft, true, null, { ...values, starters: ['a', 'b', 'c', 'd'] }, 'publish')).toEqual({});
  });
});

describe('Scenario: Errors say how to fix them', () => {
  it('an empty name is a problem on submit, and the first of them in the schema', () => {
    expect(checkPack(draft, null, null, { ...newPackValues(), key: 'insurance', label: '' }, 'draft')).toEqual({
      label: true,
    });
    expect(checkCompetency(draft, at, null, { ...filled, name: '' }, 'publish')).toEqual({ name: true });
  });

  it('publishing needs the reason; saving a draft does not', () => {
    const noReason = { ...filled, reason: '' };
    expect(checkCompetency(draft, at, null, noReason, 'publish')).toEqual({ reason: true });
    expect(checkCompetency(draft, at, null, noReason, 'draft')).toEqual({});
    expect(checkCompetency(draft, at, null, { ...noReason, reason: 'short' }, 'draft')).toEqual({ reason: true });
  });

  it('names the level row that is empty, and asks for the evidence the schema lets through', () => {
    expect(
      checkCompetency(draft, at, null, { ...filled, levels: { ...filled.levels, 3: '' }, evidence: ' ' }, 'publish'),
    ).toEqual({
      'levels.3': true,
      evidence: true,
    });
  });
});

describe('Scenario: Add as draft', () => {
  const pack = { ...newPackValues(), key: 'insurance', label: 'Insurance', reason: 'Starting the kit now' };

  it('an add as draft sends draft: true; a published add sends nothing', () => {
    expect(packSave(draft, null, null, pack, 'draft')).toMatchObject({ draft: true, reason: 'Starting the kit now' });
    expect(packSave(draft, null, null, pack, 'publish')).not.toHaveProperty('draft');
  });

  it('saving a draft entry keeps it a draft; publishing it moves it to published in the same save', () => {
    expect(competencySave(draft, { packKey: 'insurance', position: 0 }, 'draft', filled, 'draft')).toMatchObject({
      draft: true,
    });
    expect(competencySave(draft, { packKey: 'insurance', position: 0 }, 'draft', filled, 'publish')).toMatchObject({
      draft: false,
    });
    expect(
      competencySave(draft, { packKey: 'insurance', position: 0 }, 'published', filled, 'publish'),
    ).not.toHaveProperty('draft');
  });

  it('an empty reason is not sent, so it is never an invalid one', () => {
    expect(packSave(draft, null, null, { ...pack, reason: '  ', duplicateReason: '' }, 'draft')).not.toHaveProperty(
      'reason',
    );
  });
});

describe('isDirty', () => {
  it('is true once the form differs from the record, and false again when it matches', () => {
    expect(isDirty(newPackValues(), newPackValues())).toBe(false);
    expect(isDirty(newPackValues(), { ...newPackValues(), label: 'x' })).toBe(true);
  });
});
