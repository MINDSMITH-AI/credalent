import { describe, expect, it } from 'vitest';
import { draftPackSchema, invalidResult, usedBy, type DraftModel } from './catalogueEditor.ts';

// AIV-P2-045: the editor's refusals.
describe('invalidResult', () => {
  it('names the first field the schema refused', () => {
    const refused = draftPackSchema.safeParse({ version: 2, revision: 0, previousKey: null, key: 'X', label: '' });
    expect(refused.success).toBe(false);
    if (!refused.success) expect(invalidResult(refused.error)).toEqual({ ok: false, error: 'invalid', field: 'key' });
  });
});

// AIV-P1-568: "Used by N jobs" in the state dialog.
describe('usedBy', () => {
  const draft = {
    usage: {
      jobTypes: { sales: { workspaces: 3, jobs: 12 } },
      packs: {},
      competencies: { 'telecom:network design': { workspaces: 1, jobs: 2 } },
    },
  } as unknown as DraftModel;

  it('finds a job type by its key and a competency by its kit and name', () => {
    expect(usedBy(draft, { entry: 'jobType', jobTypeKey: 'sales' }, 'Sales')).toEqual({ workspaces: 3, jobs: 12 });
    expect(usedBy(draft, { entry: 'competency', packKey: 'telecom', position: 0 }, ' Network  design')).toEqual({
      workspaces: 1,
      jobs: 2,
    });
    expect(usedBy(draft, { entry: 'pack', packKey: 'telecom' }, 'Telecom')).toEqual({ workspaces: 0, jobs: 0 });
  });

  it('is not known when the usage read failed, and for a region, which no job uses', () => {
    expect(usedBy({ ...draft, usage: null }, { entry: 'jobType', jobTypeKey: 'sales' }, 'Sales')).toBeNull();
    expect(usedBy(draft, { entry: 'region', region: 'uae' }, 'UAE')).toBeNull();
  });
});
