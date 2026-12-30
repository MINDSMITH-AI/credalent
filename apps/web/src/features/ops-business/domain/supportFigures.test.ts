import { describe, expect, it } from 'vitest';
import { aCompany, aRequest, emptyBook, paying } from '../testBook.ts';
import { MIN_COMPARED, supportFiguresView } from './supportFigures.ts';

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('supportFiguresView', () => {
  it('Scenario: A figure with no records: an empty book has no figures, never 0', () => {
    const view = supportFiguresView(emptyBook({ money: true }));
    expect(view).toMatchObject({
      total: null,
      answerMinutes: null,
      onTime: null,
      oneReply: null,
      ratings: null,
      whoAsks: [],
      retention: null,
      team: [],
      cost: { supportMinor: null, perRequestMinor: null, perHundredSoldMinor: null },
    });
    expect(view.perHundred).toHaveLength(12);
    expect(view.perHundred.every((m) => m.value === null)).toBe(true);
  });

  it('counts a month in Gulf time, with averages in support minutes and ratings by word', () => {
    const requests = [
      aRequest('2026-12-01', { assigneeUserId: 'r' }),
      aRequest('2026-12-02', {
        assigneeUserId: 'r',
        answerMinutes: 41,
        firstAnsweredAt: new Date('2026-12-02T12:00:00+04:00'),
        teamReplies: 3,
        rating: 'poor',
      }),
      // Open and unanswered for 3 days, and one for 2 days.
      ...['2026-12-23', '2026-12-24'].map((day) =>
        aRequest(day, { firstAnsweredAt: null, closedAt: null, ratedAt: null, rating: null, answerMinutes: null }),
      ),
      // 00:30 on 1 December in Dubai is still November in UTC.
      aRequest('2026-12-01', { createdAt: new Date('2026-11-30T20:30:00Z') }),
      aRequest('2026-11-05', { answerMinutes: 30 }),
    ];
    const view = supportFiguresView(emptyBook({ requests, team: [{ id: 'r', name: 'Rania K' }] }));
    expect(view).toMatchObject({
      total: 5,
      open: 2,
      waiting: 1,
      answerMinutes: 27,
      onTime: { met: 2, of: 3 },
      oneReply: { count: 2, of: 3 },
      ratings: { poor: 1, fine: 0, great: 2, of: 3 },
      before: { month: '2026-11', answerMinutes: 30 },
      team: [{ id: 'r', name: 'Rania K', solved: 2, ratings: { poor: 1, great: 1, fine: 0, of: 2 } }],
      cost: null,
    });
  });

  it('counts company requests for each 100 companies, and nothing before the first request', () => {
    const view = supportFiguresView(
      emptyBook({
        companies: [
          aCompany('a'),
          aCompany('b', { joinedOn: '2026-12-01' }),
          aCompany('c', { joinedOn: '2026-12-02' }),
        ],
        requests: [aRequest('2026-11-10', { workspaceId: 'a' }), aRequest('2026-12-10')],
      }),
    );
    expect(view.perHundred.slice(-3).map((m) => m.value)).toEqual([null, 100, 0]);
  });

  it('groups who asks by plan today, trial, no plan and candidates', () => {
    const view = supportFiguresView(
      emptyBook({
        pilot: false,
        companies: [paying('team'), aCompany('trial', { trialEndsOn: '2027-01-01' }), aCompany('free')],
        requests: ['team', 'team', 'trial', 'free', null].map((workspaceId) => aRequest('2026-12-10', { workspaceId })),
      }),
    );
    expect(view.whoAsks.map((r) => [r.key, r.requests])).toEqual([
      ['plan:Team', 2],
      ['candidate', 1],
      ['none', 1],
      ['trial', 1],
    ]);
  });

  it('still calls a company on trial on its last UTC day, just after midnight Gulf time', () => {
    const view = supportFiguresView(
      emptyBook({
        today: '2026-12-31',
        trialToday: '2026-12-30',
        companies: [aCompany('trial', { trialEndsOn: '2026-12-30' })],
        requests: [aRequest('2026-12-10', { workspaceId: 'trial' })],
      }),
    );
    expect(view.whoAsks.map((r) => r.key)).toEqual(['trial']);
  });

  it('works out the Owner support cost for a request and for each AED 100 sold', () => {
    const month = {
      month: '2026-12',
      example: false,
      bankMinor: null,
      spend: null,
      goals: null,
      costs: { aiCloud: 0, cardFees: 0, support: 29_000, product: 0, marketing: 0, office: 0 },
    };
    const view = supportFiguresView(
      emptyBook({
        pilot: false,
        money: true,
        months: [month],
        companies: [paying('team')],
        requests: [aRequest('2026-12-10'), aRequest('2026-12-11')],
      }),
    );
    expect(view.cost).toEqual({ supportMinor: 29_000, perRequestMinor: 14_500, perHundredSoldMinor: 2_000 });
  });

  it(`compares who stayed only when each group has ${MIN_COMPARED} companies`, () => {
    const asked = ids('a', MIN_COMPARED);
    const never = ids('n', MIN_COMPARED);
    const companies = [...asked.map((id) => paying(id)), ...never.map((id) => paying(id))];
    // One of those that never asked has stopped paying.
    companies[companies.length - 1] = paying(never.at(-1) as string, '2026-09-01');
    const requests = asked.map((workspaceId) => aRequest('2026-10-10', { workspaceId }));
    const book = emptyBook({ pilot: false, companies, requests });
    expect(supportFiguresView(book).retention).toEqual({
      asked: { stayed: 5, of: 5 },
      never: { stayed: 4, of: 5 },
    });
    expect(supportFiguresView({ ...book, requests: requests.slice(1) }).retention).toBeNull();
  });
});
