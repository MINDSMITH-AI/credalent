import { describe, expect, it } from 'vitest';
import {
  addFeatureSchema,
  checkForm,
  editFeatureSchema,
  EMPTY_FORM,
  featureTiles,
  fieldOf,
  routesOf,
  type AddFeatureRequest,
  type Feature,
} from './featureMaster.ts';

// AIV-P5-039. Synthetic features only.
const features: Feature[] = [
  { key: 'core.members', label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] },
  { key: 'interviews.live', label: 'Live assistant', group: 'interviews', type: 'on_off_addon', routes: ['/a', '/b'] },
  { key: 'lang.arabic', label: 'Arabic guides', group: 'interviews', type: 'addon', routes: ['/c'] },
];
const good: Omit<AddFeatureRequest, 'key'> = {
  label: 'Interview transcripts',
  group: 'interviews',
  type: 'on_off',
  routes: ['/interviews/:id'],
  reason: 'New paid feature',
};

describe('the feature master form', () => {
  it('checks the key only when adding: it never changes after', () => {
    const filled = { ...EMPTY_FORM, label: 'A', group: 'core', type: 'limit', routes: '/x' } as const;
    expect(checkForm({ ...filled, key: 'Core Seats' }, 'add')).toEqual({ key: 'key_invalid' });
    expect(checkForm({ ...filled, key: 'core.seats' }, 'add')).toEqual({});
    expect(checkForm({ ...filled, key: '' }, 'edit')).toEqual({});
  });

  it('names every missing field', () => {
    expect(checkForm(EMPTY_FORM, 'add')).toEqual({
      label: 'label_required',
      key: 'key_invalid',
      group: 'group_invalid',
      type: 'type_invalid',
      routes: 'routes_required',
    });
  });

  it('reads one route per line and drops blanks', () => {
    expect(routesOf(' /a \n\n/b\n')).toEqual(['/a', '/b']);
  });

  it('puts a refusal beside its field, or none for a whole-change refusal', () => {
    expect(fieldOf('key_taken')).toBe('key');
    expect(fieldOf('type_invalid')).toBe('type');
    expect(fieldOf('reason_required')).toBeNull();
    expect(fieldOf('not_found')).toBeNull();
  });
});

describe('the request schemas', () => {
  it('accepts a good add and trims the reason', () => {
    expect(
      addFeatureSchema.parse({ ...good, key: 'interviews.transcripts', reason: ' New paid feature ' }).reason,
    ).toBe('New paid feature');
  });

  it('refuses a key in the wrong form, a short reason and no routes', () => {
    expect(() => addFeatureSchema.parse({ ...good, key: 'Core Seats' })).toThrow();
    expect(() => addFeatureSchema.parse({ ...good, key: 'a.b', reason: 'short' })).toThrow();
    expect(() => addFeatureSchema.parse({ ...good, key: 'a.b', routes: [] })).toThrow();
  });

  // SAFETY: mutation check: removed .strict() from editFeatureSchema -> this test failed (a second key was accepted)
  it('refuses an edit that carries a field it does not know, such as a new key', () => {
    expect(() => editFeatureSchema.parse({ ...good, key: 'core.jobs', newKey: 'core.live_jobs' })).toThrow();
    expect(editFeatureSchema.parse({ ...good, key: 'core.jobs' }).key).toBe('core.jobs');
  });
});

describe('the tiles', () => {
  it('count what is stored: features, groups, add-ons and routes', () => {
    expect(featureTiles(features)).toEqual({
      features: 3,
      groups: 2,
      addOns: 2,
      addOnLabels: ['Live assistant', 'Arabic guides'],
      routes: 4,
    });
  });
});
