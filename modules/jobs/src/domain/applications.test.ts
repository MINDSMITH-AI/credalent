import { describe, expect, it } from 'vitest';
import {
  APPLICATIONS_TIME_ZONE,
  applicationsNotice,
  applicationsState,
  dayAsDate,
  dayIn,
  type ApplicationDays,
} from './applications.ts';

// AIV-P3-017: the clock decides, at the moment it is asked, in Asia/Dubai (UTC+4, no daylight saving).
const at = (dubaiWallClock: string) => new Date(`${dubaiWallClock}+04:00`);
const both = { applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2026-12-31' };
const state = (days: ApplicationDays, when: string) => applicationsState(days, APPLICATIONS_TIME_ZONE, at(when));

describe('applicationsState', () => {
  it('opens at the start of the open day and closes at the end of the close day, in Dubai', () => {
    expect(state(both, '2026-12-13T23:59:59')).toBe('not_open_yet');
    expect(state(both, '2026-12-14T00:00:00')).toBe('open');
    expect(state(both, '2026-12-31T23:59:59')).toBe('open');
    expect(state(both, '2027-01-01T00:00:00')).toBe('closed');
  });

  it('counts the day in the zone given, not in UTC', () => {
    // 1 Jan 2027 00:30 in Dubai is still 31 Dec in UTC.
    expect(applicationsState(both, 'UTC', at('2027-01-01T00:30:00'))).toBe('open');
    expect(state(both, '2027-01-01T00:30:00')).toBe('closed');
    expect(dayIn(at('2027-01-01T00:30:00'), APPLICATIONS_TIME_ZONE)).toBe('2027-01-01');
  });

  it('with one day, limits that side only; with none, is open', () => {
    const closeOnly = { applicationsOpenOn: null, applicationsCloseOn: '2026-12-31' };
    expect(state(closeOnly, '2020-01-01T00:00:00')).toBe('open');
    expect(state(closeOnly, '2027-01-01T00:00:00')).toBe('closed');
    const openOnly = { applicationsOpenOn: '2026-12-14', applicationsCloseOn: null };
    expect(state(openOnly, '2026-12-13T23:59:00')).toBe('not_open_yet');
    expect(state(openOnly, '2099-12-31T23:59:00')).toBe('open');
    expect(state({ applicationsOpenOn: null, applicationsCloseOn: null }, '2027-01-01T00:00:00')).toBe('open');
  });
});

describe('applicationsNotice', () => {
  it('names the open day before it, the close day while open and after, and nothing with no close day', () => {
    expect(applicationsNotice(both, at('2026-12-13T12:00:00'))).toEqual({ state: 'not_open_yet', day: '2026-12-14' });
    expect(applicationsNotice(both, at('2026-12-20T12:00:00'))).toEqual({ state: 'open', day: '2026-12-31' });
    expect(applicationsNotice(both, at('2027-01-02T12:00:00'))).toEqual({ state: 'closed', day: '2026-12-31' });
    expect(applicationsNotice({ ...both, applicationsCloseOn: null }, at('2026-12-20T12:00:00'))).toBeNull();
  });

  it('formats a day as that same day in every listed zone', () => {
    for (const zone of ['Asia/Dubai', 'Asia/Kolkata', 'Europe/London', 'UTC'])
      expect(dayIn(dayAsDate('2026-12-31'), zone)).toBe('2026-12-31');
  });
});
