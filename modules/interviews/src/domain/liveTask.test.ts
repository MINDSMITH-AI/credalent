import { describe, expect, it } from 'vitest';
import {
  agreedExtraMinutes,
  allowanceUsed,
  answerDeadline,
  ASSIST_CAPS,
  assistPromptSchema,
  attemptAt,
  isWarmUp,
  linkCloses,
  remainingMs,
  revealInputSchema,
  sameTask,
  secondsTaken,
  shownCode,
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

const turn = (at: Date, tokens = 100) => ({ at, inputTokens: tokens / 2, outputTokens: tokens / 2 });
const spread = (n: number, tokens = 100) => Array.from({ length: n }, (_, i) => turn(min(i * 2), tokens));

describe("the AI helper's allowance per attempt (AIV-P2-056)", () => {
  it('caps one attempt at 20 prompts, 20,000 tokens and 6 prompts a minute, prompts at 2,000 characters', () => {
    expect(ASSIST_CAPS).toEqual({ prompts: 20, tokens: 20_000, perMinute: 6, promptChars: 2_000 });
    expect(assistPromptSchema.safeParse('x'.repeat(2_000)).success).toBe(true);
    expect(assistPromptSchema.safeParse('x'.repeat(2_001)).success).toBe(false);
    expect(assistPromptSchema.safeParse('   ').success).toBe(false);
  });

  it('19 prompts leave one; the 20th uses the allowance', () => {
    expect(allowanceUsed(spread(19), min(60))).toBe(false);
    expect(allowanceUsed(spread(20), min(60))).toBe(true);
  });

  // SAFETY: mutation check: removed the token total from allowanceUsed -> this test failed
  it('a total of 20,000 tokens uses the allowance, 19,999 does not', () => {
    expect(allowanceUsed([turn(min(0), 19_998)], min(10))).toBe(false);
    expect(allowanceUsed([turn(min(0), 19_998), turn(min(1), 2)], min(10))).toBe(true);
  });

  it('6 prompts in the last minute wait; a minute later the next is allowed', () => {
    const burst = Array.from({ length: 6 }, (_, i) => turn(new Date(min(10).getTime() + i * 5_000)));
    expect(allowanceUsed(burst.slice(0, 5), min(10.5))).toBe(false);
    expect(allowanceUsed(burst, min(10.5))).toBe(true);
    expect(allowanceUsed(burst, min(11.5))).toBe(false);
  });
});

describe('a variant that matches a task already revealed (AIV-P2-056)', () => {
  it('is the same task whatever its case, spacing or punctuation', () => {
    const revealed = ['Declines rose 5 points at Zynex Pay. Say what you would check first.'];
    expect(sameTask('declines rose 5 points at Zynex Pay   say what you would check first', revealed)).toBe(true);
    expect(sameTask('Declines rose 6 points at Zynex Pay. Say what you would check first.', revealed)).toBe(false);
    expect(sameTask('anything', [])).toBe(false);
  });
});

describe('extra time agreed before the interview, and the warm-up (AIV-P2-102)', () => {
  it('adds 50 %, rounded up to a minute', () => {
    expect(agreedExtraMinutes(10)).toBe(5);
    expect(agreedExtraMinutes(15)).toBe(8);
    expect(agreedExtraMinutes(5)).toBe(3);
  });

  it('takes 2 to 6 distinct options, trimmed, and none empty', () => {
    const base = { source: { kind: 'guide', competencyId: crypto.randomUUID() }, title: 'T', aiPolicy: 'not_allowed' };
    const parse = (options: string[]) => revealInputSchema.safeParse({ ...base, minutes: 10, options }).success;
    expect(parse(['a', 'b'])).toBe(true);
    expect(parse(['a', 'b', 'c', 'd', 'e', 'f'])).toBe(true);
    expect(parse(['a'])).toBe(false);
    expect(parse(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe(false);
    expect(parse(['a', ' '])).toBe(false);
    expect(parse(['a', 'a'])).toBe(false);
  });

  it('is a warm-up only with options', () => {
    expect(isWarmUp({ options: ['a', 'b'] })).toBe(true);
    expect(isWarmUp({ options: null })).toBe(false);
  });
});

const range = (count: number) => ({
  itemId: 'item-1',
  path: 'eval/grader.py',
  startLine: 40,
  endLine: 39 + count,
  excerpt: Array.from({ length: count }, (_, i) => `line ${40 + i}`).join('\n'),
});

describe('The lines a candidate explains (AIV-P2-103)', () => {
  it('shows the whole range up to 200 lines', () => {
    expect(shownCode(range(53))).toEqual(range(53));
    expect(shownCode(range(200))).toEqual(range(200));
  });

  it('a longer range is cut at 200 lines, and the range cited is the one shown', () => {
    expect(shownCode(range(201))).toEqual(range(200));
  });
});
