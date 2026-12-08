import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  DEFAULTS_KEYS,
  parseForm,
  reminderChoice,
  reminderValues,
  SIGN_IN_KEYS,
  toForm,
  type WorkspaceSettings,
} from './settings.ts';

// AIV-P1-108: the reminders choice over the two stored timings, and each section saving only its own keys.
const form = (s: Partial<WorkspaceSettings>) => toForm({ ...DEFAULT_SETTINGS, ...s });

describe('Evidence request reminders: choice to stored timings and back', () => {
  it.each([
    ['twice', 2, 2],
    ['once', 3, 1],
  ] as const)('"%s" is after %i days, at most %i times, both ways', (choice, after, max) => {
    expect(reminderValues(choice)).toEqual({
      evidenceFollowUpAfterDays: String(after),
      evidenceFollowUpMax: String(max),
    });
    expect(reminderChoice(form({ evidenceFollowUpAfterDays: after, evidenceFollowUpMax: max }))).toBe(choice);
  });

  it('"Never" is no reminder, whatever the delay, and keeps the delay', () => {
    expect(reminderValues('never')).toEqual({ evidenceFollowUpMax: '0' });
    expect(reminderChoice(form({ evidenceFollowUpAfterDays: 5, evidenceFollowUpMax: 0 }))).toBe('never');
  });

  it('a stored pair no choice matches is custom', () => {
    expect(reminderChoice(form({ evidenceFollowUpAfterDays: 4, evidenceFollowUpMax: 2 }))).toBe('custom');
    expect(reminderChoice(form({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 1 }))).toBe('custom');
  });

  it('the defaults read "After 2 days, at most twice"', () => {
    expect(reminderChoice(toForm(DEFAULT_SETTINGS))).toBe('twice');
  });
});

describe('parseForm: a section saves only its own keys', () => {
  // SAFETY: mutation check: parseForm built the patch from every key of the form -> this test failed (invitationDays sent)
  it('Hiring defaults sends no sign-in timing, and sign-in sends no default', () => {
    const values = form({ invitationDays: 9, clientShareLinkDays: 7 });
    const defaults = parseForm(values, DEFAULTS_KEYS);
    const signIn = parseForm(values, SIGN_IN_KEYS);
    expect('settings' in defaults && Object.keys(defaults.settings).toSorted()).toEqual([...DEFAULTS_KEYS].toSorted());
    expect('settings' in signIn && signIn.settings).toEqual({
      invitationDays: 9,
      sessionIdleHours: 12,
      sessionMaxDays: 30,
    });
  });

  it("a value out of range in another section does not block this one's save", () => {
    const values = { ...toForm(DEFAULT_SETTINGS), sessionIdleHours: '24' };
    expect(parseForm(values, SIGN_IN_KEYS)).toEqual({ invalid: ['sessionIdleHours'] });
    expect('settings' in parseForm(values, DEFAULTS_KEYS)).toBe(true);
  });
});
