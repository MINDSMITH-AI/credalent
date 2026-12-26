import { describe, expect, it } from 'vitest';
import { figures, type FigureRow } from './figures.ts';
import { contextSchema, move, parse, SupportError, type Event, type Status } from './request.ts';

const from = (status: Status, event: Event) => move({ status, waiting: false }, event)?.status;
const refused = (status: Status, event: Event) => expect(() => from(status, event));

describe('Scenario: Status moves in order', () => {
  it('received, working, fixed, closed, and fixed reopens to working', () => {
    expect(from('received', 'member_reply')).toBe('received');
    expect(from('received', 'team_reply')).toBe('working');
    expect(from('working', 'team_solve')).toBe('fixed');
    expect(from('fixed', 'not_yet')).toBe('working');
    expect(from('fixed', 'member_reply')).toBe('working');
    expect(from('fixed', 'solved')).toBe('closed');
    expect(from('received', 'close')).toBe('closed');
  });

  it('"closed" takes no new message', () => {
    for (const event of ['member_reply', 'team_reply', 'note', 'team_solve', 'not_yet'] as const)
      refused('closed', event).toThrow(new SupportError('closed'));
    expect(move({ status: 'closed', waiting: false }, 'close')).toBeNull();
  });

  it('only a fixed request can be answered "Is it solved?"', () => {
    refused('working', 'solved').toThrow(new SupportError('not_fixed'));
    refused('received', 'not_yet').toThrow(new SupportError('not_fixed'));
  });
});

describe('Scenario: Only allowed context', () => {
  const allowed = {
    page: '/app/jobs/[id]/evidence',
    browser: 'Firefox 133',
    time: '2026-11-24T06:00:00Z',
    errorReference: 'a1b2-c3d4',
    jobId: '0190d4a2-0000-7000-8000-000000000001',
  };

  it('takes exactly the allow-listed fields', () => {
    expect(parse(contextSchema, allowed)).toEqual(allowed);
    expect(parse(contextSchema, {})).toEqual({});
  });

  // SAFETY: mutation check: removed .strict() from contextSchema -> "an unknown key" failed here and in support.test.ts
  // SAFETY: mutation check: removed the UUID refusal from contextSchema -> "a page with an id" failed
  it.each([
    ['an unknown key', { ...allowed, email: 'layla.haddad@example.com' }],
    ['a page with a query string', { page: '/app/jobs?q=sara' }],
    ['a page with a fragment', { page: '/app/jobs#sara' }],
    ['a page with an id', { page: '/app/candidates/0190d4a2-0000-7000-8000-000000000001' }],
    ['a whole address', { page: 'https://credalent.example/app' }],
    ['text as an error reference', { errorReference: 'it broke for Sara' }],
  ])('refuses %s', (_name, context) => {
    expect(() => parse(contextSchema, context)).toThrow(new SupportError('invalid_input'));
  });
});

const at = (hour: number) => new Date(`2026-11-24T${String(hour).padStart(2, '0')}:00:00Z`);
const minutes = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;

const row = (over: Partial<FigureRow>): FigureRow => ({
  createdAt: at(1),
  dueAt: at(3),
  firstAnsweredAt: null,
  closedAt: null,
  teamReplies: 0,
  rating: null,
  ratedAt: null,
  ...over,
});

describe("today's figures", () => {
  const since = new Date('2026-11-24T00:00:00Z');
  it('are null with no data, never 0', () => {
    expect(figures([row({})], since, minutes)).toEqual({
      answeredOnTime: null,
      firstAnswerMinutes: null,
      solvedInOneReply: null,
      ratings: null,
    });
  });

  it('count what happened today', () => {
    const rows = [
      row({ firstAnsweredAt: at(2), closedAt: at(5), teamReplies: 1, rating: 'great', ratedAt: at(6) }),
      row({ firstAnsweredAt: at(4), closedAt: at(5), teamReplies: 2 }),
      // Yesterday's.
      row({ firstAnsweredAt: new Date('2026-11-23T02:00:00Z'), rating: 'poor', ratedAt: new Date(0) }),
    ];
    expect(figures(rows, since, minutes)).toEqual({
      answeredOnTime: { met: 1, of: 2 },
      firstAnswerMinutes: 120,
      solvedInOneReply: { count: 1, of: 2 },
      ratings: { poor: 0, fine: 0, great: 1 },
    });
  });
});
