import { JOIN_TIMES_MAX, type TimeRange } from '@credalent/decisions';
import { brandForeground, type Accent } from '@/features/branding/domain/branding.ts';
import { zonedToUtc } from '@/features/interviews/domain/schedule.ts';
import type { InterviewFinding } from './interviewFindings.ts';
import type { OverviewCompetency } from './overview.ts';
import type { ClientView, PackPage, PackPreview } from './pack.ts';
import { simpleViewOf, type ClientStrength, type ShortlistMember } from './send.ts';

// AIV-P1-269: the client's shortlist page in Simple mode (board S.7). Pure: what the page shows, from the view stored
// with the link, never read live; the choices the client sends, and how many are decided.

/**
 * "I'll join the interview" and "Times that suit me" with an Interview answer (AIV-P1-282), as typed: each time a date and
 * a from and to time in the page's time zone.
 */
export type JoinDraft = { willJoin: boolean; times: { date: string; from: string; to: string }[] };
export const emptyJoin = (): JoinDraft => ({ willJoin: false, times: [{ date: '', from: '', to: '' }] });

/** A time started but not finished, or ending before it starts: the send waits for it to be fixed (AIV-P1-282). */
export const joinIncomplete = (draft: JoinDraft) =>
  draft.willJoin &&
  draft.times.some(({ date, from, to }) => {
    const filled = [date, from, to].filter(Boolean).length;
    return (filled > 0 && filled < 3) || (filled === 3 && to <= from);
  });

/**
 * The times of a draft as UTC instants, as they are sent and stored: an empty row is left out (a partial one blocks
 * the send first, `joinIncomplete`); none when the client will not join.
 */
export function joinRanges(draft: JoinDraft, timeZone: string): TimeRange[] {
  if (!draft.willJoin) return [];
  return draft.times
    .flatMap(({ date, from, to }) => {
      const start = zonedToUtc(date, from, timeZone);
      const end = zonedToUtc(date, to, timeZone);
      return start && end && end > start ? [{ start: start.toISOString(), end: end.toISOString() }] : [];
    })
    .slice(0, JOIN_TIMES_MAX);
}

/** The agency's own colour on the client's page (AIV-P1-551, ADR-016 point 8) and its computed readable text colour. */
export type ClientBrand = { color: string | null; onColor: string | null };
export const clientBrand = (color: string | null): ClientBrand => ({ color, onColor: color && brandForeground(color) });

/** The three answers the page offers, as the decisions module stores them: Not now is `hold`. `pass` is no longer offered. */
export const PAGE_CHOICES = ['interview', 'hold', 'question'] as const;

/** What a row's "Review" opens (AIV-P1-551): the pack's stored summary, questions, facts and recorded decision. */
export type ClientDetail = Pick<PackPreview['members'][number], 'summary' | 'facts' | 'decision' | 'questions'>;

/** One person on the page: Simple mode's figures; from a stored pack view also its claim range and details. */
export type ClientMember = ShortlistMember & {
  recommended: boolean;
  /** Already interviewed on this job (AIV-P1-785): the answers offered fit that stage. */
  interviewed?: boolean;
  /** The shown score counts an interview (AIV-P1-785). */
  countsInterviews?: boolean;
  /** What the interviews found, per competency; absent on the draft preview and on links shared before it. */
  findings?: InterviewFinding[];
  /** "Up to N if claims hold", from the pack's snapshot; absent on the recruiter's draft preview (the backed score only). */
  upTo?: number;
  /** Absent on the recruiter's draft preview, where no pack exists yet. */
  detail?: ClientDetail | null;
};

/**
 * The client's page as it draws: the stored view's figures, or for a link shared before AIV-P1-268, derived from it.
 * The optional parts come from a stored pack view; the recruiter's draft preview (SendShortlist) has none.
 */
export type ClientPage = {
  /** The scoring guide's competencies, for a preview drawn before anyone is ticked. */
  competencyCount?: number | undefined;
  workspace: string;
  accent: Accent;
  /** "Shortlist for Falcon Pay": the name the recruiter gave the client. */
  client: string | null;
  job: string;
  location: string | null;
  /** Null on links shared before AIV-P1-268: "3 people on this shortlist" alone. */
  applicants: number | null;
  /** "3 not assessed yet" (AIV-P1-471); 0 on links shared before it. */
  notAssessed: number;
  /** Some shown level rests on an interviewer's rating: the explanation says so (AIV-P1-471). */
  interviewed: boolean;
  answerBy: string | null;
  /** "Layla Haddad, your recruiter"; null on links shared before AIV-P1-268. */
  recruiter: string | null;
  note: string | null;
  /** Recommended first, each in pack order, then everyone else (AIV-P1-471). */
  members: ClientMember[];
  /** When the pack was prepared: its scores are the snapshot of that day ("At pack creation"). */
  preparedAt?: Date | null;
  /** The scoring guide: the pack's competencies, heaviest first; null once the job's approved version moved on. */
  competencies?: OverviewCompetency[] | null;
  /** The recorded decisions (AIV-P1-218): who and when; null while undecided. */
  decided?: PackPreview['decided'];
  nextRound?: PackPage['nextRound'];
};

/**
 * The page from the stored view. A link shared before AIV-P1-268 has no Simple part: its match is the snapshot's backed
 * score, its verified share "not yet available", and its skills at the level come from the levels it was shared with.
 */
export function clientPageOf(view: ClientView): ClientPage {
  const { simple } = view;
  const of = view.competencies?.length ?? 0;
  const snapshot = new Map(view.members.map((m) => [m.candidateId, m]));
  // The stored figures by name only, so only what the board draws is drawn. The guard against a contact detail in the
  // view itself is `raw_data_in_view` when the link is made (decisions module).
  const members: ShortlistMember[] = simple
    ? simpleViewOf(simple, simple.members).members
    : view.members.map((m) => ({
        candidateId: m.candidateId,
        name: m.name,
        match: m.backedScore,
        verified: m.verified ?? null,
        atLevel: { met: m.levels?.filter((r) => r.proven >= r.needed).length ?? 0, of },
        strengths: [],
        gap: null,
      }));
  return {
    workspace: view.workspace,
    accent: view.accent,
    // The agency client the job is for; links shared before it, or in-house, name the recipient as the preview did.
    client: simple?.client ?? view.preparedFor,
    job: view.job,
    location: simple?.location ?? null,
    applicants: simple?.applicants ?? null,
    notAssessed: simple?.notAssessed ?? 0,
    // shortcut: a link shared before AIV-P1-471 keeps its stored strengths, so a scorecard-only level still reads
    // "inspected" and the explanation "counting only work we could inspect" until it expires (14 days by default);
    // revoke and resend such a link if a client must read it corrected sooner.
    // The snapshot's own basis (AIV-P1-785); a link shared before it was stored has only Simple mode's mark.
    interviewed: view.members.some((m) => m.countsInterviews !== undefined)
      ? view.members.some((m) => m.countsInterviews)
      : members.some((m) => m.interview),
    answerBy: simple?.answerBy ?? null,
    recruiter: simple?.recruiter || null,
    note: view.note,
    members: recommendedFirst(members, view.recommended ?? []).map((m) => {
      const full = snapshot.get(m.candidateId);
      // AIV-P1-551: the pack's own snapshot, backed and its claim range, by named fields only (never the stored object).
      return full
        ? {
            ...m,
            match: full.backedScore,
            upTo: full.upperBound,
            interviewed: full.interviewed ?? false,
            countsInterviews: full.countsInterviews ?? false,
            // By named fields, as everything here: a rating and its round, never a note (AGENTS.md 1.9).
            findings: (full.findings ?? []).map(({ competency, rating, round, roundName }) => ({
              competency,
              rating,
              round,
              roundName,
            })),
            detail: {
              ...(full.summary && { summary: full.summary }),
              facts: full.facts,
              decision: full.decision,
              questions: full.questions,
            },
          }
        : m;
    }),
    preparedAt: view.preparedAt,
    competencies: view.competencies,
    decided: view.decided,
    nextRound: view.nextRound ?? null,
  };
}

/**
 * A row's one line of evidence (AIV-P1-551): the first cited strength resting on inspected work, else the first
 * strength proven or shown in interview; none with nothing backed.
 * SAFETY: a claim (the candidate's own words) is never shown as the strongest evidence (AGENTS.md 1.6).
 */
export type Strongest =
  | { kind: 'statement'; text: string }
  | { kind: 'strength'; strength: ClientStrength }
  | { kind: 'met'; name: string }
  | { kind: 'none' };

export function strongestOf(m: ClientMember): Strongest {
  if (m.match === 0) return { kind: 'none' };
  const summary = m.detail?.summary;
  const statement =
    summary?.status === 'ready' && summary.summary.strengths.find((s) => s.citations.some((c) => !c.claim));
  if (statement) return { kind: 'statement', text: statement.text };
  // No usable summary: the snapshot's first competency backed at the level the job needs (inspected or interviewed).
  const met = summary?.status === 'unavailable' ? summary.strengths[0] : undefined;
  if (met) return { kind: 'met', name: met.name };
  const strength = m.strengths.find((s) => s.source !== 'cv');
  return strength ? { kind: 'strength', strength } : { kind: 'none' };
}

/**
 * Each person marked as the recruiter recommends them, the recommended first, each group in pack order (AIV-P1-471).
 * SAFETY: "Recommended" comes only from the recruiter's choice, never from the order (AGENTS.md 1.5).
 */
export const recommendedFirst = (members: readonly ShortlistMember[], recommended: Iterable<string>) => {
  const chosen = new Set(recommended);
  return members
    .map((m) => ({ ...m, recommended: chosen.has(m.candidateId) }))
    .toSorted((a, b) => Number(b.recommended) - Number(a.recommended));
};

/** Who still needs a Question's text: a question is sent with what the client asks. */
export const needsText = (
  ids: readonly string[],
  choices: Readonly<Record<string, string | undefined>>,
  text: Readonly<Record<string, string>>,
) => ids.filter((id) => choices[id] === 'question' && !text[id]?.trim());

/** "N of M decided": a person counts once chosen, a Question once it has its text. */
export const decidedCount = (
  ids: readonly string[],
  choices: Readonly<Record<string, string | undefined>>,
  text: Readonly<Record<string, string>>,
) => ids.filter((id) => choices[id] && !needsText([id], choices, text).length).length;
