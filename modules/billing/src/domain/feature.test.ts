import { describe, expect, it } from 'vitest';
import { checkFields, checkKey, FeatureError, type FeatureFields } from './feature.ts';

const fields: FeatureFields = {
  label: ' Calendar sync ',
  group: 'interviews',
  type: 'on_off',
  routes: [' /interviews ', ''],
};
const codeOf = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    return (error as FeatureError).code;
  }
  return null;
};

describe('feature master rules', () => {
  it.each(['core.members', 'lang.arabic', 'a1.b2.c3'])('accepts the key %s', (key) => {
    expect(checkKey(key)).toBe(key);
  });

  it.each(['Core Seats', 'core', 'core.', '.core', 'Core.seats', 'core_seats', '1core.seats', 'core..seats'])(
    'refuses the key %s',
    (key) => {
      expect(codeOf(() => checkKey(key))).toBe('key_invalid');
    },
  );

  it('trims the label and the routes and drops an empty route', () => {
    expect(checkFields(fields)).toEqual({
      label: 'Calendar sync',
      group: 'interviews',
      type: 'on_off',
      routes: ['/interviews'],
    });
  });

  it('keeps a route written twice once, in the order first written', () => {
    expect(checkFields({ ...fields, routes: ['/b', '/a', ' /b ', '/a'] }).routes).toEqual(['/b', '/a']);
  });

  it.each([
    ['label_required', { ...fields, label: '  ' }],
    ['label_unprintable', { ...fields, label: 'Team فريق' }],
    ['type_invalid', { ...fields, type: '' as never }],
    ['group_invalid', { ...fields, group: 'billing' as never }],
    ['routes_required', { ...fields, routes: [' '] }],
  ])('refuses a feature with %s', (code, input) => {
    expect(codeOf(() => checkFields(input))).toBe(code);
  });
});
