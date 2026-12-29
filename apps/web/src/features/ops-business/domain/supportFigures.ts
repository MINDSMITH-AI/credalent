// What the business "Support" page (A-BizSupport) shows, worked out from the support index. Pure. Minutes are support
// minutes (Monday to Friday, 09:00 to 18:00 Gulf time), never clock time. Money is integer minor units in AED.
import { gulfDay } from '@credalent/ops';
import type { Book, Company } from './book.ts';
import { payingOn, termsOf } from './figures.ts';
import { addMonths, closingDay, daysBetween, monthOf, monthsTo } from './months.ts';

/** Fewer companies than this in either group is too few to compare: one company would move the figure by 20 points. */
export const MIN_COMPARED = 5;
const WINDOW_MONTHS = 6;

type Request = Book['requests'][number];

const inMonth = (at: Date | null, month: string) => at !== null && monthOf(gulfDay(at)) === month;
const mean = (values: number[]) =>
  values.length ? Math.round(values.reduce((total, n) => total + n, 0) / values.length) : null;

/** A month's answers, by the day each thing happened, as the console's "Today" figures count them. */
function monthFigures(requests: Request[], month: string) {
  const answered = requests.filter((r) => inMonth(r.firstAnsweredAt, month));
  // A request closed by itself counts as solved, as on the support list.
  const solved = requests.filter((r) => inMonth(r.closedAt, month) && r.teamReplies > 0);
  const rated = requests.flatMap((r) => (inMonth(r.ratedAt, month) && r.rating ? [r.rating] : []));
  return {
    answerMinutes: mean(answered.flatMap((r) => (r.answerMinutes === null ? [] : [r.answerMinutes]))),
    onTime: answered.length
      ? {
          met: answered.filter((r) => r.firstAnsweredAt !== null && r.firstAnsweredAt <= r.dueAt).length,
          of: answered.length,
        }
      : null,
    oneReply: solved.length ? { count: solved.filter((r) => r.teamReplies === 1).length, of: solved.length } : null,
    solved: solved.length,
    ratings: rated.length
      ? {
          poor: rated.filter((r) => r === 'poor').length,
          fine: rated.filter((r) => r === 'fine').length,
          great: rated.filter((r) => r === 'great').length,
          of: rated.length,
        }
      : null,
  };
}

const paid = (company: Company, day: string) => (termsOf(company, day)?.netMinor ?? 0) > 0;

/** Who sent a request: a company by what it is on today, or a candidate, whose account is never given. */
type Who = { kind: 'plan'; plan: string } | { kind: 'trial' | 'none' | 'candidate'; plan: null };
function whoIs(companies: Map<string, Company>, { today, trialToday }: Book, workspaceId: string | null): Who {
  if (workspaceId === null) return { kind: 'candidate', plan: null };
  const company = companies.get(workspaceId);
  const terms = company && termsOf(company, today);
  if (terms) return { kind: 'plan', plan: terms.planName };
  return { kind: company?.trialEndsOn && company.trialEndsOn >= trialToday ? 'trial' : 'none', plan: null };
}

export function supportFiguresView(book: Book) {
  const { today, requests } = book;
  const month = monthOf(today);
  const sent = requests.filter((r) => inMonth(r.createdAt, month));
  const open = requests.filter((r) => r.closedAt === null);
  const companies = new Map(book.companies.map((c) => [c.id, c]));

  // Company requests for each 100 active companies at the month's end. Nothing is known before the first request.
  const first = requests.map((r) => monthOf(gulfDay(r.createdAt))).toSorted()[0];
  const perHundred = monthsTo(month, 12).map((m) => {
    const customers = book.companies.filter((c) => c.active && c.joinedOn <= closingDay(m, today)).length;
    const asked = requests.filter((r) => r.workspaceId !== null && inMonth(r.createdAt, m)).length;
    return {
      month: m,
      value: first && m >= first && customers ? Math.round((asked / customers) * 1000) / 10 : null,
    };
  });

  const groups = new Map<string, Who & { rows: Request[] }>();
  for (const request of requests) {
    const who = whoIs(companies, book, request.workspaceId);
    const key = who.plan === null ? who.kind : `plan:${who.plan}`;
    const group = groups.get(key) ?? { ...who, rows: [] };
    group.rows.push(request);
    groups.set(key, group);
  }
  const whoAsks = [...groups]
    .map(([key, { rows, kind, plan }]) => ({
      key,
      kind,
      plan,
      requests: rows.filter((r) => inMonth(r.createdAt, month)).length,
      ...monthFigures(rows, month),
    }))
    .filter((row) => row.requests > 0)
    .toSorted((a, b) => b.requests - a.requests || a.key.localeCompare(b.key));

  // Of the companies paying when the window began, how many still pay: those that asked for help, and those that did not.
  const start = closingDay(addMonths(month, -WINDOW_MONTHS), today);
  const askedIds = new Set(requests.filter((r) => gulfDay(r.createdAt) > start).map((r) => r.workspaceId));
  const then = book.companies.filter((c) => paid(c, start));
  const group = (asked: boolean) => {
    const rows = then.filter((c) => askedIds.has(c.id) === asked);
    return { stayed: rows.filter((c) => paid(c, today)).length, of: rows.length };
  };
  const [asked, never] = [group(true), group(false)];

  const supportMinor = book.months.find((m) => m.month === month)?.costs?.support ?? null;
  const sold = [...payingOn(book, today).values()].reduce((total, n) => total + n, 0);

  return {
    month,
    /** Null when no request was ever recorded in the year read: "Not yet available", not 0. */
    total: requests.length ? sent.length : null,
    open: open.length,
    /** Open, never answered, and sent more than 2 calendar days ago. */
    waiting: open.filter((r) => r.firstAnsweredAt === null && daysBetween(gulfDay(r.createdAt), today) > 2).length,
    ...monthFigures(requests, month),
    before: { month: addMonths(month, -1), answerMinutes: monthFigures(requests, addMonths(month, -1)).answerMinutes },
    perHundred,
    whoAsks,
    /** Null for a role that may not see costs, and in the pilot. */
    cost: book.money
      ? {
          supportMinor,
          perRequestMinor: supportMinor !== null && sent.length ? Math.round(supportMinor / sent.length) : null,
          /** Fils of support cost for each AED 100 sold a month. */
          perHundredSoldMinor: supportMinor !== null && sold ? Math.round((supportMinor / sold) * 10_000) : null,
        }
      : null,
    retention: asked.of >= MIN_COMPARED && never.of >= MIN_COMPARED ? { asked, never } : null,
    team: book.team.map(({ id, name }) => {
      const figures = monthFigures(
        requests.filter((r) => r.assigneeUserId === id),
        month,
      );
      return { id, name, solved: figures.solved, ratings: figures.ratings };
    }),
  };
}
export type SupportFiguresView = ReturnType<typeof supportFiguresView>;
