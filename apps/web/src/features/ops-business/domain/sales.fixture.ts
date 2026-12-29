// Synthetic books for the My business and Sales tests (personas.md).
import type { Book, Company, ShownMonth } from './book.ts';

type Step = [from: string, netMinor: number, planName?: string, planMinor?: number];

export const company = (id: string, steps: Step[], over: Partial<Company> & { endsOn?: string } = {}): Company => {
  const { endsOn = null, ...rest } = over;
  return {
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
    sales: steps.length
      ? {
          workspaceId: id,
          startsOn: steps[0]?.[0] ?? '2026-01-01',
          endsOn,
          steps: steps.map(([from, netMinor, planName = 'Team', planMinor = netMinor]) => ({
            from,
            planId: planName,
            planName,
            netMinor,
            planMinor,
          })),
        }
      : null,
    ...rest,
  };
};

export const member = (id: string, startedOn: string, endedOn: string | null = null) => ({
  id,
  startedOn,
  endedOn,
  netMinor: 4667,
  leaveReason: null,
  example: false,
});

export const month = (over: Partial<ShownMonth> = {}): ShownMonth => ({
  month: '2026-12',
  example: false,
  costs: null,
  bankMinor: null,
  spend: null,
  goals: null,
  ...over,
});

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

/** The ticket's December: 163,900 at the start, +15,200 new, +3,900 more, -1,200 less, -4,400 left, 177,400 at the end. */
export const december = (over: Partial<Book> = {}) =>
  book({
    companies: [
      company('Example Retail Group', [['2026-11-01', 15_000_000, 'Business']]),
      company('Sample Logistics LLC', [
        ['2026-11-01', 500_000, 'Team'],
        ['2026-12-05', 890_000, 'Business', 800_000],
      ]),
      company('Gulf Talent Partners', [
        ['2026-11-01', 450_000],
        ['2026-12-02', 330_000],
      ]),
      company('Demo Hiring Co', [['2026-11-01', 440_000]], { endsOn: '2026-12-10' }),
      company('Test Foods', [['2026-12-03', 1_520_000]], { joinedOn: '2026-12-03', source: 'search' }),
    ],
    ...over,
  });
