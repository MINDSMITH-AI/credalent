// Synthetic books for the How people come, What if and report tests (AIV-P2-224).
import type { Book, Company, ShownMonth } from './book.ts';

export const emptyBook: Book = {
  today: '2026-12-26',
  trialToday: '2026-12-26',
  pilot: false,
  money: true,
  companies: [],
  plus: [],
  months: [],
  visits: [],
  requests: [],
  team: [],
  decisionOn: null,
};

export const company = (id: string, startsOn: string, netMinor: number, over: Partial<Company> = {}): Company => ({
  id,
  name: id,
  example: false,
  joinedOn: startsOn,
  active: true,
  trialEndsOn: null,
  members: 3,
  jobs: 1,
  activeDays: 2,
  source: null,
  sales: {
    workspaceId: id,
    startsOn,
    endsOn: null,
    steps: [{ from: startsOn, planId: 'p', planName: 'Team', netMinor, planMinor: netMinor }],
  },
  ...over,
});
export const member = (id: string, startedOn: string, netMinor = 5_000) => ({
  id,
  startedOn,
  endedOn: null,
  netMinor,
  leaveReason: null,
  example: false,
});
export const costs = (total: number) => ({
  aiCloud: total,
  cardFees: 0,
  support: 0,
  product: 0,
  marketing: 0,
  office: 0,
});
export const month = (key: string, over: Partial<ShownMonth> = {}): ShownMonth => ({
  month: key,
  costs: null,
  bankMinor: null,
  spend: null,
  goals: null,
  example: false,
  ...over,
});
export const visit = (
  audience: 'company' | 'candidate',
  source: 'search' | 'partner',
  visits: number,
  signUps = 0,
) => ({
  month: '2026-12',
  audience,
  source,
  example: false,
  visits,
  signUps,
});

/** Two companies paying since before this month, one that joined in it, one Plus member, two months of costs. */
export const fullBook: Book = {
  ...emptyBook,
  companies: [
    company('Northwind Example', '2026-10-01', 100_000),
    company('Aventus Example', '2026-11-05', 200_000),
    company('Harbour Example', '2026-12-22', 300_000, { source: 'search', trialEndsOn: '2026-12-30', jobs: 0 }),
  ],
  plus: [member('p1', '2026-10-02')],
  months: [
    month('2026-11', { costs: costs(200_000), bankMinor: 900_000 }),
    month('2026-12', {
      costs: costs(400_000),
      bankMinor: 1_000_000,
      spend: { search: 90_000, partner: 10_000 },
      goals: { salesMinor: 600_000, profitMinor: 300_000, newCompanies: 2, lostCompanies: 0 },
    }),
  ],
  visits: [visit('company', 'search', 200, 1), visit('candidate', 'partner', 1_000, 112)],
};
