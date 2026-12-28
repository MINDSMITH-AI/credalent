import { describe, expect, it } from 'vitest';
import { deletionCounts, deletionDue } from './privacy.ts';

// AIV-P1-404: the due date and overdue rule, from a given clock.
const asked = new Date('2027-01-01T09:00:00Z');
const after = (days: number) => new Date(asked.getTime() + days * 24 * 60 * 60_000);

describe('a deletion request is due 30 days after it was asked', () => {
  it('just asked: due in 30 days', () => {
    expect(deletionDue(asked, 'open', after(0.001))).toEqual({ dueAt: after(30), daysLeft: 30, overdue: false });
  });

  it('31 days old and open or in progress is overdue; done never is', () => {
    expect(deletionDue(asked, 'open', after(30)).overdue).toBe(false);
    expect(deletionDue(asked, 'open', after(31)).overdue).toBe(true);
    expect(deletionDue(asked, 'in_progress', after(31)).overdue).toBe(true);
    expect(deletionDue(asked, 'done', after(31)).overdue).toBe(false);
  });

  it('counts open as not done', () => {
    expect(
      deletionCounts([
        { status: 'open', overdue: true },
        { status: 'in_progress', overdue: false },
        { status: 'done', overdue: false },
      ]),
    ).toEqual({ open: 2, overdue: 1 });
  });
});
