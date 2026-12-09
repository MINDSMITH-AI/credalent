import { describe, expect, it } from 'vitest';
import { displayNameInput } from './profile.ts';

describe('Feature: Your account profile (AIV-P1-382)', () => {
  it('a name is trimmed and kept', () => {
    expect(displayNameInput.parse({ displayName: '  Ayesha Recruiter ' })).toEqual({ displayName: 'Ayesha Recruiter' });
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['over 120 characters', 'x'.repeat(121)],
  ])('a name that is %s is refused', (_label, displayName) => {
    expect(displayNameInput.safeParse({ displayName }).success).toBe(false);
  });

  it('the form has no user id: a body that names one is refused', () => {
    expect(displayNameInput.safeParse({ displayName: 'Ayesha', userId: 'u2' }).success).toBe(false);
  });
});
