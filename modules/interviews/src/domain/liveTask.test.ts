import { describe, expect, it } from 'vitest';
import {
  answerDeadline,
  attemptAt,
  linkCloses,
  remainingMs,
  revealInputSchema,
  secondsTaken,
  takesAnswers,
  taskPath,
  withExtraTime,
} from './liveTask.ts';

const REVEALED = new Date('2026-12-08T10:00:00.000Z');
const min = (n: number) => new Date(REVEALED.getTime() + n * 60_000);
const task = (over: Partial<Parameters<typeof attemptAt>[0]> = {}) => ({
  status: 'revealed' as const,
  openedAt: null,
  submittedAt: null,
  closesAt: linkCloses(REVEALED),
  minutes: 10,
  extraMinutes: 0,
  ...over,
});

describe('the live task link and its time box (AIV-P2-055)', () => {
  it('carries only the token in its path, and closes 2 hours after reveal', () => {
    expect(taskPath('abc')).toBe('/t/abc');
    expect(linkCloses(REVEALED)).toEqual(min(120));
  });

  it('runs the suggested minutes from opening, never past the link', () => {
    expect(answerDeadline(task())).toBeNull();
    expect(answerDeadline(task({ status: 'opened', openedAt: min(5) }))).toEqual(min(15));
    expect(answerDeadline(task({ status: 'opened', openedAt: min(115) }))).toEqual(min(120));
  });

  it('counts down the whole time before opening, then from the deadline', () => {
    expect(remainingMs(task(), min(30))).toBe(600_000);
    expect(remainingMs(task({ status: 'opened', openedAt: min(5) }), min(8))).toBe(420_000);
    expect(remainingMs(task({ status: 'opened', openedAt: min(5) }), min(20))).toBe(0);
  });

  it('10 more minutes moves the time box and the link together', () => {
    const extended = withExtraTime(task({ status: 'opened', openedAt: min(5) }));
    expect(extended).toMatchObject({ extraMinutes: 10, closesAt: min(130) });
    expect(answerDeadline(extended)).toEqual(min(25));
    expect(remainingMs(extended, min(8))).toBe(1_020_000);
  });

  it('a time box that ended was sent with the last saved answer at its deadline; a link never opened in time is closed', () => {
    const opened = task({ status: 'opened', openedAt: min(5) });
    expect(attemptAt(opened, min(15))).toMatchObject({ status: 'opened' });
    // A save leaving the browser as the time ended is still taken for a few seconds.
    expect(takesAnswers(opened, new Date(min(15).getTime() + 5_000))).toBe(true);
    expect(attemptAt(opened, min(16))).toMatchObject({ status: 'submitted', submittedAt: min(15) });
    expect(takesAnswers(opened, min(16))).toBe(false);
    expect(attemptAt(task(), min(119))).toMatchObject({ status: 'revealed' });
    expect(attemptAt(task(), min(120))).toMatchObject({ status: 'closed' });
    expect(takesAnswers(task(), min(120))).toBe(false);
  });

  it('submitted and closed stay as they are', () => {
    for (const status of ['submitted', 'closed'] as const)
      expect(takesAnswers(task({ status, openedAt: min(5), submittedAt: min(9) }), min(6))).toBe(false);
  });

  it('time taken is from opening to the answer, in whole seconds', () => {
    expect(secondsTaken({ openedAt: min(5), submittedAt: new Date(min(13).getTime() + 40_000) })).toBe(520);
    expect(secondsTaken({ openedAt: min(5), submittedAt: null })).toBeNull();
  });

  it('a reveal takes a title, a policy and 5 to 20 minutes, and nothing else', () => {
    const source = { kind: 'guide', competencyId: crypto.randomUUID() } as const;
    const ok = { source, title: 'Fix the decline mix', aiPolicy: 'not_allowed', minutes: 10 } as const;
    expect(revealInputSchema.safeParse(ok).success).toBe(true);
    expect(revealInputSchema.safeParse({ ...ok, minutes: 30 }).success).toBe(false);
    expect(revealInputSchema.safeParse({ ...ok, title: ' ' }).success).toBe(false);
    // The scenario is never taken from the request.
    expect(revealInputSchema.safeParse({ ...ok, scenario: 'Something else' }).success).toBe(false);
  });
});
