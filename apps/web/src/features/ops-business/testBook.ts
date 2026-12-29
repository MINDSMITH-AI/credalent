// Test data for the business pages: an empty book and one company. Synthetic names (personas.md).
import type { Book, Company } from './domain/book.ts';

export const emptyBook = (over: Partial<Book> = {}): Book => ({
  today: '2026-12-26',
  trialToday: '2026-12-26',
  pilot: true,
  money: false,
  companies: [],
  plus: [],
  months: [],
  visits: [],
  requests: [],
  team: [],
  decisionOn: null,
  ...over,
});

export const aCompany = (id: string, over: Partial<Company> = {}): Company => ({
  id,
  name: id,
  example: false,
  joinedOn: '2026-01-01',
  active: true,
  trialEndsOn: null,
  members: 3,
  jobs: 2,
  activeDays: 4,
  source: null,
  sales: null,
  ...over,
});

export const paying = (id: string, endsOn: string | null = null): Company =>
  aCompany(id, {
    sales: {
      workspaceId: id,
      startsOn: '2026-01-01',
      endsOn,
      steps: [{ from: '2026-01-01', planId: 'p', planName: 'Team', netMinor: 145_000, planMinor: 145_000 }],
    },
  });

/** A request answered after 20 support minutes, solved in one reply and rated great, on `day` at 10:00 Gulf time. */
export const aRequest = (day: string, over: Partial<Book['requests'][number]> = {}): Book['requests'][number] => {
  const at = new Date(`${day}T10:00:00+04:00`);
  return {
    workspaceId: null,
    assigneeUserId: null,
    createdAt: at,
    dueAt: new Date(at.getTime() + 3_600_000),
    firstAnsweredAt: new Date(at.getTime() + 1_200_000),
    closedAt: new Date(at.getTime() + 1_200_000),
    teamReplies: 1,
    rating: 'great',
    ratedAt: new Date(at.getTime() + 2_400_000),
    answerMinutes: 20,
    example: false,
    ...over,
  };
};
