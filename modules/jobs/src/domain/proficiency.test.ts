import { describe, expect, it } from 'vitest';
import { PROFICIENCY_FRAMEWORK, PROFICIENCY_LEVELS, PROFICIENCY_LEVEL_KEYS, proficiencyKey } from './proficiency.ts';

// AIV-P1-557: the five levels and their words' keys; the words themselves are i18n (packages/i18n test).
describe('The proficiency framework', () => {
  it('names five levels, 1 Foundation to 5 Expert, in framework credalent-v1', () => {
    expect(PROFICIENCY_FRAMEWORK).toBe('credalent-v1');
    expect(PROFICIENCY_LEVELS).toEqual([1, 2, 3, 4, 5]);
    expect(PROFICIENCY_LEVELS.map(proficiencyKey)).toEqual([
      'foundation',
      'developing',
      'proficient',
      'advanced',
      'expert',
    ]);
    expect(PROFICIENCY_LEVEL_KEYS).toHaveLength(5);
  });
});
