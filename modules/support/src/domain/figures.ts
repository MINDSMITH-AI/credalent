// The console's "Today" figures from the index alone. Null means "not yet available" (AGENTS.md 1.7), never 0.
import type { Rating } from './request.ts';

export type FigureRow = {
  createdAt: Date;
  dueAt: Date;
  firstAnsweredAt: Date | null;
  closedAt: Date | null;
  teamReplies: number;
  rating: Rating | null;
  ratedAt: Date | null;
};

/** One request for the business dashboard (AIV-P2-222): ids, times and a rating word, never what was asked. */
export type RequestFact = FigureRow & {
  /** Null for a candidate's question, whose account is never given. */
  workspaceId: string | null;
  assigneeUserId: string | null;
  /** Support minutes to the first answer; null before one. */
  answerMinutes: number | null;
};

export function figures(rows: FigureRow[], since: Date, minutes: (from: Date, to: Date) => number) {
  const today = (at: Date | null): at is Date => at !== null && at >= since;
  const answered = rows.flatMap((r) => (today(r.firstAnsweredAt) ? [{ ...r, at: r.firstAnsweredAt }] : []));
  // shortcut: a request closed by itself after 14 days counts as solved, as nobody said otherwise; keep who closed it in
  // the index when the team wants only confirmed ones.
  const solved = rows.filter((r) => today(r.closedAt) && r.teamReplies > 0);
  const rated = rows.flatMap((r) => (today(r.ratedAt) && r.rating ? [r.rating] : []));
  const count = (rating: Rating) => rated.filter((r) => r === rating).length;
  return {
    answeredOnTime: answered.length
      ? { met: answered.filter((r) => r.at <= r.dueAt).length, of: answered.length }
      : null,
    /** Mean support minutes from the request to its first answer. */
    firstAnswerMinutes: answered.length
      ? Math.round(answered.reduce((sum, r) => sum + minutes(r.createdAt, r.at), 0) / answered.length)
      : null,
    solvedInOneReply: solved.length
      ? { count: solved.filter((r) => r.teamReplies === 1).length, of: solved.length }
      : null,
    ratings: rated.length ? { poor: count('poor'), fine: count('fine'), great: count('great') } : null,
  };
}
