import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  parseSettingsPatch,
  parseTimeZoneChange,
  TIME_ZONES,
  parseWorkWeekChange,
  SettingsError,
  withDefaults,
} from './settings.ts';

describe('Scenario: A new workspace gets every approved default', () => {
  it('a workspace with nothing stored gets the owner-approved defaults', () => {
    expect(withDefaults(null)).toEqual({
      clientShareLinkDays: 14,
      invitationDays: 7,
      sessionIdleHours: 12,
      sessionMaxDays: 30,
      mergeUndoDays: 30,
      evidenceFollowUpAfterDays: 2,
      evidenceFollowUpMax: 2,
      evidencePortalLinkDays: 30,
      scorecardReminderMax: 3,
      pilotPassLinePercent: 70,
      monthlyCloseTarget: 0,
      candidateFeedbackEnabled: false,
      connectorEnabled: false,
      workWeek: 'mon_fri',
      timeZone: 'Asia/Dubai',
      teamsTranscripts: null,
    });
  });

  it('stored values win; a stored value no longer allowed, or an unknown key, falls back to the default', () => {
    expect(withDefaults({ clientShareLinkDays: 7, sessionIdleHours: 24, retired: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      clientShareLinkDays: 7,
    });
  });
});

describe('Scenario Outline: Values outside the allowed range are refused', () => {
  // SAFETY: mutation check: dropped .max(max) from bounded() -> the 24 and 5 cases failed (accepted)
  it.each([
    ['clientShareLinkDays', 0, 1, 30],
    ['sessionIdleHours', 24, 1, 12],
    ['evidenceFollowUpMax', 5, 0, 3],
    ['pilotPassLinePercent', 40, 50, 95],
    ['monthlyCloseTarget', 501, 0, 500],
  ])('%s = %i is refused with "must be between %i and %i"', (key, value, min, max) => {
    expect(() => parseSettingsPatch({ [key]: value })).toThrow(
      new SettingsError(`${key} must be between ${min} and ${max}`),
    );
  });

  it('the bounds themselves are allowed', () => {
    expect(parseSettingsPatch({ evidenceFollowUpMax: 0, pilotPassLinePercent: 95 })).toEqual({
      evidenceFollowUpMax: 0,
      pilotPassLinePercent: 95,
    });
  });

  it('a fraction, a string, a non-boolean switch and an unknown key are refused', () => {
    expect(() => parseSettingsPatch({ invitationDays: 7.5 })).toThrow('invitationDays must be between 1 and 30');
    expect(() => parseSettingsPatch({ invitationDays: '7' })).toThrow('invitationDays must be between 1 and 30');
    expect(() => parseSettingsPatch({ candidateFeedbackEnabled: 'yes' })).toThrow(SettingsError);
    expect(() => parseSettingsPatch({ workspaceId: 'other' })).toThrow(SettingsError);
  });

  it('the connector switch is not a settings patch: only setConnector changes it, with a reason (AIV-P1-227)', () => {
    expect(() => parseSettingsPatch({ connectorEnabled: true })).toThrow(SettingsError);
    expect(withDefaults({ connectorEnabled: true }).connectorEnabled).toBe(true);
  });
});

describe('AIV-P1-354: the work week', () => {
  it('is not a settings patch, and a stored week is read back; a stored value no longer allowed is Monday to Friday', () => {
    expect(() => parseSettingsPatch({ workWeek: 'seven' })).toThrow(SettingsError);
    expect(withDefaults({ workWeek: 'sun_thu' }).workWeek).toBe('sun_thu');
    expect(withDefaults({ workWeek: 'weekend' }).workWeek).toBe('mon_fri');
  });

  it('a change needs a known week and a reason of 1 to 500 characters', () => {
    expect(parseWorkWeekChange({ workWeek: 'seven', reason: ' Round the clock ' })).toEqual({
      workWeek: 'seven',
      reason: 'Round the clock',
    });
    expect(() => parseWorkWeekChange({ workWeek: 'weekend', reason: 'x' })).toThrow(SettingsError);
    expect(() => parseWorkWeekChange({ workWeek: 'seven', reason: '  ' })).toThrow(SettingsError);
    expect(() => parseWorkWeekChange({ workWeek: 'seven', reason: 'x'.repeat(501) })).toThrow(SettingsError);
  });
});

describe('AIV-P1-353: the workspace time zone', () => {
  it('no stored value reads as Asia/Dubai; an unlisted stored zone falls back; no settings patch changes it', () => {
    expect(withDefaults(null).timeZone).toBe('Asia/Dubai');
    expect(withDefaults({ timeZone: 'Europe/London' }).timeZone).toBe('Europe/London');
    expect(withDefaults({ timeZone: 'Mars/Olympus' }).timeZone).toBe('Asia/Dubai');
    expect(() => parseSettingsPatch({ timeZone: 'Europe/London' })).toThrow(SettingsError);
  });

  it('every listed zone is one the platform knows, and the default is listed', () => {
    for (const timeZone of TIME_ZONES) expect(() => new Intl.DateTimeFormat('en', { timeZone })).not.toThrow();
    expect(TIME_ZONES).toContain(DEFAULT_SETTINGS.timeZone);
  });

  it('a change needs a listed zone and a reason of 1 to 500 characters', () => {
    expect(parseTimeZoneChange({ timeZone: 'Europe/London', reason: ' Head office ' })).toEqual({
      timeZone: 'Europe/London',
      reason: 'Head office',
    });
    expect(() => parseTimeZoneChange({ timeZone: 'Mars/Olympus', reason: 'x' })).toThrow(SettingsError);
    expect(() => parseTimeZoneChange({ timeZone: 'Europe/London', reason: ' ' })).toThrow(SettingsError);
  });
});
