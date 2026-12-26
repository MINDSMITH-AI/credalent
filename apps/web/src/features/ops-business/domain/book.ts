// The business dashboard's one read (AIV-P2-222, ADR-031): what every page works its figures out from. Pure types; the
// server leaves out what the operator's role may not see before a page gets it. No candidate is ever in it.
import type { CompanySales, PlusSales } from '@credalent/billing';
import type { BusinessMonth, Source, VisitCount } from '@credalent/ops';
import type { RequestFact } from '@credalent/support';

export type Company = {
  id: string;
  name: string;
  /** Invented by the seed (`workspace.synthetic`). */
  example: boolean;
  /** The Gulf day it signed up. */
  joinedOn: string;
  active: boolean;
  /** The trial's last day; null when it is not on one. */
  trialEndsOn: string | null;
  members: number;
  jobs: number;
  /** Days of the last 7 on which its people ran work in Credalent (AI use is stored by day); null when unknown. */
  activeDays: number | null;
  source: Source | null;
  /** Null without a subscription, and always while the pilot runs. */
  sales: CompanySales | null;
};

type Goals = NonNullable<BusinessMonth['goals']>;
/** A month as this reader may see it: the profit goal is null for a role that may not see profit. */
export type ShownMonth = Omit<BusinessMonth, 'goals'> & {
  goals: (Omit<Goals, 'profitMinor'> & { profitMinor: number | null }) | null;
};

export type Book = {
  /** Today's Gulf day, `YYYY-MM-DD`. */
  today: string;
  /** While on, no price or sale is in the book. */
  pilot: boolean;
  /** Whether the reader may see profit, cash and costs: otherwise those parts of `months` are null. */
  money: boolean;
  companies: Company[];
  plus: PlusSales[];
  months: ShownMonth[];
  visits: VisitCount[];
  requests: (RequestFact & { example: boolean })[];
  /** The team members who answer support, by opaque id. */
  team: { id: string; name: string }[];
  decisionOn: string | null;
};

/** Whether any figure rests on the seed's invented rows. */
export const hasExamples = (book: Book) =>
  [book.companies, book.plus, book.months, book.visits, book.requests].some((rows) => rows.some((row) => row.example));

const real = <T extends { example: boolean }>(rows: T[]) => rows.filter((row) => !row.example);
/** The book without the invented rows. */
export const onlyReal = (book: Book): Book => ({
  ...book,
  companies: real(book.companies),
  plus: real(book.plus),
  months: real(book.months),
  visits: real(book.visits),
  requests: real(book.requests),
  // An invented support person has only invented requests.
  team: book.team.filter(({ id }) => {
    const theirs = book.requests.filter((r) => r.assigneeUserId === id);
    return theirs.length === 0 || theirs.some((r) => !r.example);
  }),
});
