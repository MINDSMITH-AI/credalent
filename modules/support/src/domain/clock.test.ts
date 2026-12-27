import { describe, expect, it } from 'vitest';
import {
  addSupportMinutes,
  gulfDayStart,
  gulfMonthStart,
  nearDueAt,
  supportMinutesBetween,
  supportMinutesLeft,
} from './clock.ts';
import { dueAt, type Stuck } from './request.ts';

// 24 Nov 2026 is a Tuesday. Times are Gulf time.
const gulf = (day: number, time: string) => new Date(`2026-11-${day}T${time}:00+04:00`);

describe('Scenario Outline: The clock runs in support hours', () => {
  it.each<[string, Date, Stuck, Date]>([
    ['Tuesday 10:00, stuck', gulf(24, '10:00'), 'stuck', gulf(24, '11:00')],
    ['Tuesday 16:00, slow', gulf(24, '16:00'), 'slow', gulf(25, '11:00')],
    ['Friday 17:30, stuck', gulf(27, '17:30'), 'stuck', gulf(30, '09:30')],
    ['Saturday 12:00, no hurry', gulf(28, '12:00'), 'no_hurry', gulf(30, '18:00')],
    ['before opening', gulf(24, '06:00'), 'stuck', gulf(24, '10:00')],
    ['after closing', gulf(24, '22:00'), 'stuck', gulf(25, '10:00')],
    ['a whole day from opening ends at closing', gulf(24, '09:00'), 'no_hurry', gulf(24, '18:00')],
  ])('%s', (_name, sent, stuck, due) => {
    expect(dueAt(stuck, sent)).toEqual(due);
  });

  it('counts the time between in support hours only, across a weekend', () => {
    expect(supportMinutesBetween(gulf(27, '17:30'), gulf(30, '09:30'))).toBe(60);
    expect(supportMinutesBetween(gulf(28, '09:00'), gulf(29, '18:00'))).toBe(0);
    expect(supportMinutesBetween(gulf(24, '12:00'), gulf(24, '11:00'))).toBe(0);
    expect(addSupportMinutes(gulf(27, '18:00'), 1)).toEqual(gulf(30, '09:01'));
  });

  it('says when a request comes near its due time: an hour before, and never while support is closed', () => {
    expect(nearDueAt(gulf(24, '10:00'), gulf(24, '14:00'))).toEqual(gulf(24, '13:00'));
    expect(nearDueAt(gulf(24, '10:00'), gulf(24, '11:00'))).toEqual(gulf(24, '10:00'));
    // Asked on Friday evening, due Monday 10:00.
    expect(nearDueAt(gulf(27, '22:00'), gulf(30, '10:00'))).toEqual(gulf(30, '09:00'));
  });

  it('gives the time left, negative once overdue', () => {
    expect(supportMinutesLeft(gulf(24, '10:48'), gulf(24, '11:00'))).toBe(12);
    expect(supportMinutesLeft(gulf(25, '09:30'), gulf(24, '17:30'))).toBe(-60);
  });

  it('starts the day and the month on Gulf time', () => {
    expect(gulfDayStart(new Date('2026-11-24T21:00:00Z'))).toEqual(gulf(25, '00:00'));
    expect(gulfMonthStart(new Date('2026-11-30T21:00:00Z'))).toEqual(new Date('2026-12-01T00:00:00+04:00'));
  });
});
