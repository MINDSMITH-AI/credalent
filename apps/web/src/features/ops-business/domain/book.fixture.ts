// Invented books for the Profit and Customers tests (personas.md): no real company, and no Plus member is named.
import type { PlusSales } from '@credalent/billing';
import type { Book, Company, ShownMonth } from './book.ts';

export const company = (id: string, steps: [string, number][] = [], over: Partial<Company> = {}): Company => ({
  id,
  name: id,
  example: false,
  joinedOn: '2026-01-01',
  active: true,
  trialEndsOn: null,
  members: 3,
  jobs: 1,
  activeDays: 5,
  source: null,
  sales: steps[0]
    ? {
        workspaceId: id,
        startsOn: steps[0][0],
        endsOn: null,
        steps: steps.map(([from, netMinor]) => ({
          from,
          planId: 'p',
          planName: 'Team',
          netMinor,
          planMinor: netMinor,
        })),
      }
    : null,
  ...over,
});

export const member = (id: string, startedOn: string, over: Partial<PlusSales> = {}): PlusSales => ({
  id,
  startedOn,
  endedOn: null,
  netMinor: 4667,
  leaveReason: null,
  example: false,
  ...over,
});

/** The ticket's December: costs of AED 170,000 and AED 1,240,000 in the bank. */
export const december: ShownMonth = {
  month: '2026-12',
  example: false,
  costs: {
    aiCloud: 1_840_000,
    cardFees: 290_000,
    support: 2_100_000,
    product: 8_200_000,
    marketing: 3_150_000,
    office: 1_420_000,
  },
  bankMinor: 124_000_000,
  spend: { search: 900_000, linkedin: 450_050 },
  goals: { salesMinor: 20_000_000, profitMinor: -100_000, newCompanies: 4, lostCompanies: 0 },
};

export const book = (over: Partial<Book> = {}): Book => ({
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
  ...over,
});
