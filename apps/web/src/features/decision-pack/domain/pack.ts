import type { FeatureLock } from '../../shell/domain/featureLock.ts';
import type { HistoryStep } from '@credalent/assessment';
import type { Recommendation } from '@credalent/interviews';
import {
  memberFactsSchema,
  NOTE_MAX,
  OUTCOMES,
  packNoteSchema,
  type CitedStatement,
  type Outcome,
  type MemberFacts,
  type MemberSummary,
  CLIENT_CHOICES,
  CLIENT_NAME_MAX,
  FEEDBACK_MAX,
  JOIN_TIMES_MAX,
  type TimeRange,
  hasDuplicateEmail,
  RECIPIENTS_MAX,
  type ClientChoice,
  type ShareSummary,
} from '@credalent/decisions';
import { auditReasonSchema } from '@credalent/audit';
import { z } from 'zod';
import type { Accent, Branding } from '@/features/branding/domain/branding.ts';
import type { NeedRow } from '@/features/evidence-profile/domain/needs.ts';
import type { QuestionsView } from '@/features/evidence-profile/domain/questions.ts';
import { numberOf, salaryOf } from '@/features/candidate-apply/domain/practicalDetails.ts';
import type { OverviewCompetency } from './overview.ts';
import type { JoinDraft } from './client.ts';
import type { InterviewFinding } from './interviewFindings.ts';
import { storedCard } from './storedCard.ts';
import type { SentResult } from './resultsReport.ts';
import type { SimpleView } from './send.ts';

export { NOTE_MAX, OUTCOMES, type Outcome };

/**
 * A member's card text (AIV-P2-011), written by the worker when they joined: `preparing` until it is, `ready` with the
 * cited strengths, risks, Round 1 finding and Credalent's recommendation, or `unavailable` (no answer with valid
 * citations) with the assessment's own competencies that meet the job's need and those short of it, from the
 * assessment the member joined with (empty once a newer one or another rubric version replaced it).
 */
export type CardSummary =
  | { status: 'preparing' }
  | { status: 'ready'; summary: MemberSummary }
  | { status: 'unavailable'; strengths: SourcedRow[]; risks: SourcedRow[] };

/** A level with the interview it rests on ("Round 2 interview", AIV-P1-785), absent when it rests on work or on nothing. */
export type SourcedRow = NeedRow & { interview?: string };

/** A decision pack page as the server hands it to the browser (AIV-P2-010): plain data, scores as snapshotted. */
export type PackPage = {
  jobId: string;
  packId: string;
  name: string;
  job: string;
  /** The agency client the job is for ("Prepared for Falcon Pay"); null in-house, and for a reader who may not list clients. */
  client: string | null;
  preparedAt: Date;
  /** The approved rubric version the pack is on, or null once the job's approved version has moved on. */
  rubricVersion: number | null;
  /** "What the role needs" and "Competencies and weights" from the pack's rubric version; null once it has moved on. */
  role: {
    successStatement: string;
    competencies: { name: string; weightPercent: number }[];
    /** The mandatory competencies and the level each needs (AIV-P1-287): "What the job needs". */
    mustHaves: { name: string; levelNeeded: number }[];
  } | null;
  /** In reading order: highest backed score first (`byBackedScore`). */
  members: {
    candidateId: string;
    name: string | null;
    backedScore: number;
    upperBound: number;
    /** Who added the member and when; null on members added before this was stored, or once that account is gone. */
    added: { by: string; at: Date } | null;
    summary: CardSummary;
    /** The recorded decision (AIV-P2-012), `hire` once they are hired; null while none is recorded. */
    decision: Outcome | null;
    /** "Hire" is offered (`mayHire`, AIV-P1-785). */
    mayHire: boolean;
    /** What the recruiter knows about the member and Credalent has not checked (AIV-P1-174), or null when none. */
    facts: MemberFacts | null;
    /**
     * The member's submitted scorecards on the job, by round (AIV-P1-287): each links to its scorecard; `by` is the
     * interviewer, null once that account is gone. No overall rating: a scorecard has none, only per competency. The
     * interviewer's own recommendation only for a reader who may see that scorecard (its interviewer or an admin), else
     * null; never in the hiring owner's or client's view (`PackPreview`).
     */
    scorecards: {
      interviewId: string;
      round: number;
      roundName: string | null;
      by: string | null;
      recommendation: Recommendation | null;
    }[];
    /**
     * Rounds whose scorecard is in before the interview's scheduled time (AIV-P1-487): not in `scorecards`. Its ratings
     * count in the current score at once; only its recommendation waits until that time has passed.
     */
    early: { round: number; roundName: string | null }[];
    /** What the interviews found per competency (AIV-P1-785): ratings only, never a note. */
    findings: InterviewFinding[];
    /** Whether the snapshot's score counts an interview (`countsInterview`), as of when they joined the pack (AIV-P1-785). */
    countsInterviews: boolean;
    /** The current score beside the snapshot when they differ (`scoreNow`, AIV-P1-287); null when they agree. */
    now: ScoreNow | null;
  }[];
  /** The recruiter's note for the hiring owner (AIV-P1-174), or null. */
  note: string | null;
  /** Whether the reader may write the note and the facts: admins and recruiters (`pack.prepare`). */
  mayPrepare: boolean;
  /** The job's other applicants: they stay in the ranking and can be added to a later pack. */
  others: number;
  /** Whether the reader may record the decisions and the hire: a recruiter or an admin (AIV-P1-217). */
  mayDecide: boolean;
  /** Whether the reader may change the workspace branding (an admin): the overview's chip links to Settings. */
  mayBrand?: boolean;
  /** Who recorded the decisions and when; null while undecided. `by` is null once that account is gone. */
  decided: { by: string | null; at: Date } | null;
  /** The hires recorded on the pack's members (AIV-P2-032): who recorded each and when. */
  hires: { candidateId: string; by: string | null; at: Date }[];
  /** The round "Advance" moves to (`nextRound`, AIV-P1-287): "Advance to Round 2"; null is "the next stage". */
  nextRound: { n: number; name: string | null } | null;
  /** The members a decision email of this pack was queued for (AIV-P2-073), for those who send them; absent otherwise. */
  emailed?: readonly string[];
  /** Of those, the members whose email failed or bounced ("Not delivered", AIV-P1-170). */
  notDelivered?: readonly string[];
  /** Of those, the members whose email waits for a later send time (AIV-P2-075): not sent yet. */
  scheduled?: readonly string[];
};

/**
 * The pack as the hiring owner will see it (AIV-P1-116): summaries and sources only, never a contact detail, a CV or an
 * evidence file (AGENTS.md 1.9). `workspace` is the workspace's name, for the branded header.
 */
export type PackPreview = Pick<PackPage, 'name' | 'job' | 'preparedAt' | 'note' | 'decided'> & {
  /** The round "Advance" names, as the recruiter's page names it (AIV-P1-287); absent on views shared before it. */
  nextRound?: PackPage['nextRound'];
  workspace: string;
  /** "Prepared for": an agency job's client, an in-house job's hiring owner as named on the job, or null (AIV-P1-175). */
  preparedFor: string | null;
  /** The pack's rubric competencies, heaviest first; null once the job's approved version has moved on. */
  competencies: OverviewCompetency[] | null;
  /** The job's CVs read and candidates assessed on its approved version, read when the page loads (`asOf`). */
  counts: { cvsRead: number; assessed: number; asOf: Date };
  members: (Pick<
    PackPage['members'][number],
    'candidateId' | 'name' | 'backedScore' | 'upperBound' | 'facts' | 'decision'
  > & {
    /** Absent only on a stored link whose card could not be read (`storedCard`). */
    summary?: CardSummary;
    /** The interview findings (AIV-P1-785); absent on links shared before them. */
    findings?: InterviewFinding[];
    /** As on the pack page; absent as `findings`. */
    countsInterviews?: boolean;
    /** They already had an interview on the job, so the client is not asked for a first one; absent as `findings`. */
    interviewed?: boolean;
    /** The share of the snapshot's score a second source confirmed, as the ranking counts it; null: not yet available. */
    verified?: number | null;
    /** The levels of the assessment the member joined with; null once a newer one replaced it ("Not yet available"). */
    levels: NeedRow[] | null;
    /** "Questions worth asking" (AIV-P1-176): the stored suggestions for the member's latest snapshot. */
    questions: PackQuestions;
  })[];
};

/** A suggested question as a card shows it: its text and the sources it cites (null: the job's scoring guide). */
export type PackQuestion = {
  text: string;
  sources: (string | null)[];
  /** The cited lines of the candidate's own code (AIV-P1-191): the file and lines, never the code or a link. */
  code?: { file: string; startLine: number; endLine: number }[];
};

/** "Questions worth asking": up to `QUESTIONS_SHOWN`, or why there are none. */
export type PackQuestions =
  { status: 'not_suggested' | 'no_gaps' | 'stale' } | { status: 'suggested'; questions: PackQuestion[] };

export const QUESTIONS_SHOWN = 3;

/**
 * The card's questions from the stored set (null: no snapshot on the approved version, so none asked for yet). Stale
 * questions are not shown: they were written for evidence that has changed. Only the text and each source's name leave
 * the server; the cited quotes, and the strong and weak answers, stay on the profile.
 */
export function packQuestions(view: QuestionsView | null): PackQuestions {
  if (!view || view.status === 'not_suggested') return { status: 'not_suggested' };
  if (view.status === 'no_gaps') return { status: 'no_gaps' };
  if (view.stale) return { status: 'stale' };
  const questions = view.gaps
    .flatMap((g) => g.questions)
    // A question whose every cited item is no longer listed names no source: it is left out.
    .filter((q) => q.citations.length + (q.code?.length ?? 0) > 0)
    .slice(0, QUESTIONS_SHOWN)
    .map((q) => ({
      text: q.text,
      sources: [...new Set(q.citations.map((c) => c.label))],
      ...(q.code?.length && { code: q.code.map(({ file, startLine, endLine }) => ({ file, startLine, endLine })) }),
    }));
  return questions.length > 0 ? { status: 'suggested', questions } : { status: 'not_suggested' };
}

/** The shared link's dates (AIV-P2-013); only `/share/[token]` passes them. */
export type ShareDates = { sharedAt: Date; expiresAt: Date };

/** "Backed by evidence" and "Still to test in the interview": a competency proven at the level the job needs, or not. */
export const byNeed = <T extends NeedRow>(rows: readonly T[]) => ({
  strengths: rows.filter((r) => r.proven >= r.needed),
  risks: rows.filter((r) => r.proven < r.needed),
});

/**
 * The pack's reading order (AIV-P1-165): highest backed score first. A tie keeps the order the members joined in: the
 * claim range never breaks it, since a claim counts zero (AGENTS.md 1.6).
 */
export const byBackedScore = <T extends { backedScore: number }>(members: readonly T[]): T[] =>
  members.toSorted((a, b) => b.backedScore - a.backedScore);

/** What last changed a member's score since they joined (AIV-P1-287): a round's scorecard, or why it was reassessed. */
type ScoreCause =
  { kind: 'interview'; round: number; roundName: string | null } | { kind: 'evidence' | 'contradiction' | 'rubric' };

/** A member's current score when it differs from the one they joined with, and its cause (AIV-P1-287). */
export type ScoreNow = { backedScore: number; cause: ScoreCause | null };

/**
 * "31 now · 0 when added" (AIV-P1-287): the candidate's latest result on the pack's rubric version when it is not the
 * one they joined with and its backed score differs; null otherwise. The snapshot stays as it was (never rewritten). The cause
 * is the step of the score's history the caller passes (the newest that moved it): an interview's round, or the
 * reassessment's reason.
 */
export function scoreNow(
  joined: { assessmentId: string; backedScore: number },
  latest: { id: string; rubricVersionId: string; backedScore: number } | null,
  packRubricVersionId: string,
  newest: HistoryStep | undefined,
  roundOf: ReadonlyMap<string, { round: number; roundName: string | null }>,
): ScoreNow | null {
  if (!latest || latest.id === joined.assessmentId || latest.rubricVersionId !== packRubricVersionId) return null;
  // The backed score only: the card draws the snapshot's "up to", and a claim range alone is no change to explain.
  if (latest.backedScore === joined.backedScore) return null;
  const round = newest?.kind === 'interview' ? roundOf.get(newest.interviewId) : undefined;
  const cause: ScoreCause | null = round
    ? { kind: 'interview', ...round }
    : newest?.kind === 'assessed' && newest.cause
      ? { kind: newest.cause }
      : null;
  return { backedScore: latest.backedScore, cause };
}

/**
 * The round "Advance" moves a candidate to (AIV-P1-287): the plan's round after the latest one the pack members' held
 * interviews are in. Null when there is none, or when they have no held interview and the job no plan of its own or the
 * workspace's (the three built-in rounds are a default, not a plan): "Advance to the next stage".
 */
export function nextRound(
  plan: { rounds: readonly { name: string | null }[]; source: 'job' | 'workspace' | 'built_in' } | null,
  interviewRounds: readonly number[],
): { n: number; name: string | null } | null {
  const latest = Math.max(0, ...interviewRounds);
  const next = plan?.rounds[latest];
  if (!plan || !next || (plan.source === 'built_in' && latest === 0)) return null;
  return { n: latest + 1, name: next.name };
}

/**
 * The round "Advance" names for a pack (AIV-P1-287), shared by the pack page and its decision emails (AIV-P2-073): from
 * the pack members' held interviews on the job, and once decided only those held by then (by their time, or when planned
 * with none), so a recorded "Advance to Round 2" keeps its name after Round 2 is held. shortcut: an unscheduled interview
 * planned before the decision and held after it still counts; store the round name with the decision if that happens.
 */
export const packNextRound = (
  plan: Parameters<typeof nextRound>[0],
  held: readonly { round: number; scheduledAt: Date | null; createdAt: Date }[],
  decidedAt: Date | undefined,
) =>
  nextRound(
    plan,
    held.filter((i) => !decidedAt || (i.scheduledAt ?? i.createdAt) <= decidedAt).map((i) => i.round),
  );

/**
 * The interviews of `memberIds`, each under the id its member is listed by (AIV-P1-801): an interview keeps the record it
 * was held on, and `now` says who a merged record is today. The page and the server's check of a hire both read this.
 */
export const interviewsOf = <I extends { candidateId: string }>(
  memberIds: readonly string[],
  interviews: readonly I[],
  now: ReadonlyMap<string, string>,
): I[] => {
  const today = (id: string) => now.get(id) ?? id;
  return interviews.flatMap((i) => {
    const member =
      memberIds.find((id) => id === i.candidateId) ?? memberIds.find((id) => today(id) === today(i.candidateId));
    return member ? [{ ...i, candidateId: member }] : [];
  });
};

/**
 * Whether "Hire" is offered for a person (AIV-P1-785, owner's word): from a submitted Round 2 scorecard on, with no
 * Round 3 decision first. After Round 1 alone, "Record hire" still follows an advance.
 */
export const mayHire = (roundsHeld: readonly number[]) => roundsHeld.some((round) => round >= 2);

/** What separates a member from the one listed above them, in one line: the gap in backed score, or none. */
export type Standing =
  { key: 'first' } | { key: 'level'; name: string } | { key: 'below'; name: string; points: number };

/** `members` in `byBackedScore` order; `name` is the member above, as the page shows it. */
export function standing(members: readonly { backedScore: number }[], index: number, nameAbove: string): Standing {
  const [above, member] = [members[index - 1], members[index]];
  if (!above || !member) return { key: 'first' };
  const points = above.backedScore - member.backedScore;
  return points === 0 ? { key: 'level', name: nameAbove } : { key: 'below', name: nameAbove, points };
}

type Citation = CitedStatement['citations'][number];

/** The assessment's own facts are stored as the label the decisions module gives them (`sourcesOf`), with no item. */
export const isAssessment = (c: Citation) => c.itemId === null && c.label === 'Assessment';
/** One source per evidence item; the facts and an interviewer's recommendation (no item, AIV-P1-499) stay apart. */
export const sourceKey = (c: Citation) => c.itemId ?? c.label;

/**
 * The distinct sources a card section cites, in the order first cited: a statement's "[2]" is the second one. The
 * assessment's own facts are one source and an interviewer's recommendation another.
 */
export function numberedSources(citations: readonly Citation[]): Citation[] {
  const sources = new Map<string, Citation>();
  for (const c of citations) if (!sources.has(sourceKey(c))) sources.set(sourceKey(c), c);
  return [...sources.values()];
}

const cited = (s: MemberSummary) => [...s.strengths, ...s.risks, ...(s.round1 ? [s.round1] : []), s.recommendation];

/** The evidence items a summary cites, by id. */
export const citedItemIds = (summary: MemberSummary): string[] =>
  cited(summary).flatMap((s) => s.citations.flatMap((c) => c.itemId ?? []));

/**
 * The stored summary with every citation of an item that is not `inspected` labelled a claim (AGENTS.md 1.6). Stored text
 * is never rewritten, and summaries written before AIV-P1-306 marked only a CV, not a note typed in the portal. A citation
 * stored as a claim stays one.
 */
export function withClaims(summary: MemberSummary, inspected: ReadonlySet<string>): MemberSummary {
  const label = <T extends { citations: Citation[] }>(s: T): T => ({
    ...s,
    citations: s.citations.map((c) => ({ ...c, claim: c.claim || (c.itemId !== null && !inspected.has(c.itemId)) })),
  });
  return {
    strengths: summary.strengths.map(label),
    risks: summary.risks.map(label),
    round1: summary.round1 && label(summary.round1),
    recommendation: label(summary.recommendation),
  };
}

/**
 * The summary as a client reads it (AIV-P1-785, AGENTS.md 1.9): every source by its label, with the words quoted only from
 * an item in `quotable` (`readItemIdsButNotes`). Any other citation keeps its label and an empty quote.
 */
export function bySource(summary: MemberSummary, quotable: ReadonlySet<string>): MemberSummary {
  const label = <T extends { citations: Citation[] }>(s: T): T => ({
    ...s,
    citations: s.citations.map((c) => (c.itemId !== null && quotable.has(c.itemId) ? c : { ...c, quote: '' })),
  });
  return {
    strengths: summary.strengths.map(label),
    risks: summary.risks.map(label),
    round1: summary.round1 && label(summary.round1),
    recommendation: label(summary.recommendation),
  };
}

const cardBySource = (card: CardSummary, quotable: ReadonlySet<string>): CardSummary =>
  card.status === 'ready' ? { ...card, summary: bySource(card.summary, quotable) } : card;

/** The members as anyone but the job's recruiters reads them: each card by `bySource`. */
export const membersBySource = <M extends { summary: CardSummary }>(
  members: readonly M[],
  quotable: ReadonlySet<string>,
) => members.map((m) => ({ ...m, summary: cardBySource(m.summary, quotable) }));

/** The evidence items a stored client view cites, for `readItemIdsButNotes`. */
export const viewItemIds = (stored: Record<string, unknown>): string[] => [
  ...new Set(
    (stored as unknown as ClientView).members.flatMap((m) => {
      const card = storedCard(m.summary);
      return card?.status === 'ready' ? citedItemIds(card.summary) : [];
    }),
  ),
];

/** The pack page's states: loading.tsx and error.tsx render the first two. */
export type DecisionPackView =
  { status: 'loading' } | { status: 'error'; onRetry: () => void } | { status: 'ready'; pack: PackPage };

/** One undecided pack on the job's Decision tab. */
export type PackLink = { id: string; name: string; members: number };

/** Why one candidate's decision was made: required, and written to that candidate's audit entry (AIV-P1-272). */
export const decisionReasonSchema = z.string().trim().min(1).max(NOTE_MAX);

/**
 * The recruiter's confirmed decisions (AIV-P2-012): one per member, each with its own reason (AIV-P1-272), written to
 * that decision's audit entry. Strict, so the earlier shape with one top-level `reason` is refused. The server action
 * validates it with this schema; the decisions module checks it again.
 */
export const recordDecisionsSchema = z.strictObject({
  packId: z.uuid(),
  decisions: z
    .array(z.strictObject({ candidateId: z.uuid(), decision: z.enum(OUTCOMES), reason: decisionReasonSchema }))
    .min(1)
    .max(50),
});

/** "Copy to each reason": the starting reason into every member's reason that is still empty; a written one stays. */
export const copyToEmptyReasons = (
  reasons: Readonly<Record<string, string>>,
  candidateIds: readonly string[],
  starting: string,
): Record<string, string> =>
  Object.fromEntries(candidateIds.map((id) => [id, reasons[id]?.trim() ? reasons[id] : starting]));

/** The members whose reason is missing or too long, in pack order: "Give a reason for Arjun Menon". */
export const unreasoned = (
  members: readonly Pick<PackPage['members'][number], 'candidateId'>[],
  reasons: Readonly<Record<string, string>>,
) => members.map((m) => m.candidateId).filter((id) => !decisionReasonSchema.safeParse(reasons[id] ?? '').success);

export type RecordDecisionsResult =
  { ok: true; decidedAt: Date } | { ok: false; error: 'invalid' | 'decided' | 'hired' | 'failed' };

/** The final decision on a held candidate (AIV-P1-515), with its required reason. */
export const decideHoldSchema = z.strictObject({
  packId: z.uuid(),
  candidateId: z.uuid(),
  decision: z.enum(OUTCOMES).exclude(['hold']),
  reason: decisionReasonSchema,
});

export type DecideHoldResult = { ok: true } | { ok: false; error: 'invalid' | 'not_held' | 'hired' | 'failed' };

export type FinalDecision = z.infer<typeof decideHoldSchema>['decision'];

/** What "Decide the holds" shows and does; its controller hook builds it. */
export type HoldView = {
  /** The held member whose decision is being previewed, or null. */
  choosing: string | null;
  onOpen: (candidateId: string) => void;
  onCancel: () => void;
  /** Null until chosen: nothing is preselected (AGENTS.md 1.5). */
  choice: FinalDecision | null;
  onChoose: (choice: FinalDecision) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** After a confirm with no choice or no reason. */
  missing: { choice: boolean; reason: boolean };
  error: 'not_held' | 'hired' | 'failed' | null;
  /** Rejects when nothing changed; false, and nothing sent, when the choice or the reason is missing. */
  onConfirm: () => Promise<boolean>;
};

/** "Record hire" on a member advanced on the decided pack (AIV-P2-032), with the reason audited. */
export const recordHireSchema = z.strictObject({
  packId: z.uuid(),
  candidateId: z.uuid(),
  reason: z.string().trim().min(1).max(NOTE_MAX),
});

export type RecordHireResult = { ok: true } | { ok: false; error: 'invalid' | 'recorded' | 'failed' };

/** What "Record the hire" shows and does; its controller hook builds it. */
export type HireView = {
  /** The member whose hire is being previewed, or null. */
  choosing: string | null;
  onOpen: (candidateId: string) => void;
  onCancel: () => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  onReasonBlur: () => void;
  reasonError: boolean;
  error: 'recorded' | 'failed' | null;
  /** Rejects when nothing was recorded; false, and nothing sent, when the reason is empty. */
  onConfirm: () => Promise<boolean>;
};

/** The members with no decision chosen, in pack order: "Choose a decision for Huda Al Mansoori". */
export const undecided = (
  members: readonly Pick<PackPage['members'][number], 'candidateId'>[],
  choices: Readonly<Record<string, Outcome>>,
) => members.filter((m) => !choices[m.candidateId]).map((m) => m.candidateId);

/** The decision an owner's answer starts from (AIV-P1-282): a Question starts none. */
const FROM_OWNER: Partial<Record<ClientChoice, Outcome>> = {
  interview: 'advance',
  hold: 'hold',
  pass: 'do_not_advance',
};

export type ShareSummaryLike = Pick<ShareSummary, 'respondedAt' | 'responses' | 'interviewed'>;

/**
 * An answer as the client saw it (AIV-P1-785): for someone already interviewed, the choice stored as `interview` reads
 * "Move forward", so nobody is asked for an interview that was held.
 */
export type ShownChoice = ClientChoice | 'forward';
export const shownChoice = <C extends ClientChoice>(choice: C, interviewed: boolean): C | 'forward' =>
  choice === 'interview' && interviewed ? 'forward' : choice;

/**
 * Each candidate's answer on the newest link the client answered (links come newest first), and the decision it starts
 * "Record decisions" from (AIV-P1-282). A starting point only: the recruiter changes it, gives each reason and confirms.
 */
export function ownerAnswers(links: readonly ShareSummaryLike[]) {
  const said: Record<string, ShownChoice> = {};
  const choices: Record<string, Outcome> = {};
  for (const link of links.filter((l) => l.respondedAt))
    for (const r of link.responses) {
      if (said[r.candidateId]) continue;
      said[r.candidateId] = shownChoice(r.choice, link.interviewed?.includes(r.candidateId) ?? false);
      const decision = FROM_OWNER[r.choice];
      if (decision) choices[r.candidateId] = decision;
    }
  return { said, choices };
}

/** What "Record the decision" shows and does; the controller hook builds it and the components only render it. */
export type RecordView = {
  /**
   * The decision chosen per candidate id: at first the hiring owner's answer where there is one (AIV-P1-282), otherwise
   * none (the recommendation decides nothing).
   */
  choices: Readonly<Record<string, Outcome>>;
  /** The hiring owner's answer per candidate id, marked "Hiring owner chose" beside the decision (AIV-P1-282). */
  ownerChose: Readonly<Record<string, ShownChoice>>;
  onChoose: (candidateId: string, decision: Outcome) => void;
  /** Members with no decision, once "Record decisions" was chosen. */
  missing: readonly string[];
  onRecord: () => void;
  /** True while the preview is open. */
  previewing: boolean;
  /** Each member's own reason by candidate id (AIV-P1-272). */
  reasons: Readonly<Record<string, string>>;
  onReasonChange: (candidateId: string, reason: string) => void;
  /** The optional starting reason, copied nowhere until "Copy to each reason" is chosen. */
  starting: string;
  onStartingChange: (reason: string) => void;
  onCopy: () => void;
  /** Members with no reason, once the person confirmed with one missing: "Give a reason for {name}". */
  unreasoned: readonly string[];
  /** The member whose reason takes the focus after such a confirm: the first one missing. */
  focusReason: string | null;
  error: 'decided' | 'hired' | 'failed' | null;
  /** When this person recorded the decisions on this page; from then on the choices are read-only. */
  recordedAt: Date | null;
  /** Rejects when nothing was recorded; false, and nothing sent, when a reason is missing. */
  onConfirm: () => Promise<boolean>;
  onCancel: () => void;
};

// AIV-P1-174: the recruiter's note for the hiring owner and what they know about each member. The server actions
// validate with these schemas and the decisions module checks them again (AGENTS.md 3.7).
export const packNoteInputSchema = z.strictObject({ packId: z.uuid(), note: packNoteSchema });
export const memberFactsInputSchema = z.strictObject({
  packId: z.uuid(),
  candidateId: z.uuid(),
  facts: memberFactsSchema,
});

/**
 * A refused save names the field and its message's i18n key (`decisionPack.facts.salary.range`), never the value; 'failed'
 * is anything else: nothing was saved.
 */
export type SaveResult =
  { ok: true } | { ok: false; error: 'invalid'; field: string; message: string } | { ok: false; error: 'failed' };

/** The first refusal of a zod parse as the field and message key, or null when it passed. */
export function refusal(result: z.ZodSafeParseResult<unknown>): { field: string; message: string } | null {
  const issue = result.error?.issues[0];
  return issue ? { field: issue.path.join('.'), message: issue.message } : null;
}

/** Each refused field of the facts, by its name (`salary`), with its message key. */
export const factErrors = (facts: unknown): Record<string, string> =>
  Object.fromEntries(
    (memberFactsSchema.safeParse(facts).error?.issues ?? []).map((i) => [String(i.path[0]), i.message] as const),
  );

/** The facts dialog's fields as typed: amounts in major units ("35000"), languages separated by commas. */
export type FactsForm = {
  notice: string;
  salaryMin: string;
  salaryMax: string;
  currency: 'AED' | 'SAR';
  location: string;
  languages: string;
  availability: string;
};

/** The stored facts as the dialog shows them, empty where not given. */
export const factsForm = (facts: MemberFacts | null): FactsForm => ({
  notice: facts?.notice?.toString() ?? '',
  salaryMin: facts?.salary ? String(facts.salary.minMinor / 100) : '',
  salaryMax: facts?.salary ? String(facts.salary.maxMinor / 100) : '',
  currency: facts?.salary?.currency ?? 'AED',
  location: facts?.location ?? '',
  languages: facts?.languages.join(', ') ?? '',
  availability: facts?.availability ?? '',
});

/** What the dialog sends: an empty amount is no salary expectation (`salaryMax` follows `salaryMin`, AIV-P1-723). */
export const factsOf = (form: FactsForm) => ({
  notice: numberOf(form.notice),
  salary: salaryOf(form.salaryMin, form.salaryMax, form.currency),
  location: form.location,
  languages: form.languages
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean),
  availability: form.availability,
});

/** "Note for the hiring owner"; its controller hook builds it. */
export type NoteView = {
  note: string;
  onNoteChange: (note: string) => void;
  onSave: () => void;
  pending: boolean;
  /** The refused limit's message key, or 'failed' when the save did not go through; what was typed stays. */
  error: string | null;
  saved: boolean;
};

/** "Add what you know" / "Edit what you know" on each member; one controller for the pack's dialogs. */
export type FactsView = {
  /** The member whose dialog is open, or null. */
  openFor: string | null;
  onOpenChange: (candidateId: string, open: boolean) => void;
  form: FactsForm;
  onFieldChange: <K extends keyof FactsForm>(field: K, value: FactsForm[K]) => void;
  /** Per field (`notice`, `salary`, `languages`, `location`, `availability`), the refused limit's message key. */
  errors: Readonly<Record<string, string>>;
  /** The save did not go through: the dialog stays open with what was typed. */
  failed: boolean;
  pending: boolean;
  onSave: () => void;
};

/** The client shortlist page for a link's token (AIV-P2-013): the token is the only thing in the path. */
export const sharePath = (token: string) => `/share/${token}`;

/**
 * What the client page shows, stored with the link when it is shared (AIV-P2-013): the preview the recruiter saw,
 * prepared for the client by the name the recruiter gave, and the workspace's accent and logo. The logo is its file id
 * only, served through the link itself (`shareLogoPath`, AIV-P1-291). Summaries and sources only, by construction
 * (`PackPreview`), and the decisions module refuses any view carrying a file link or contact detail.
 */
export type ClientView = PackPreview & {
  accent: Accent;
  /** The workspace logo's file id when the link was shared; absent on links shared before AIV-P1-291. */
  logoFileId?: string | null;
  /** Simple mode's part (AIV-P1-268): the answer-by day and each person's figures; absent on links shared before it. */
  simple?: SimpleView;
  /** The people the recruiter recommends (AIV-P1-471), by candidate id; absent or empty, nobody reads "Recommended". */
  recommended?: string[];
};

export const clientViewOf = (
  preview: PackPreview,
  clientName: string,
  { accent, logoFileId }: Pick<Branding, 'accent' | 'logoFileId'>,
): ClientView => ({
  ...preview,
  preparedFor: clientName,
  accent,
  logoFileId,
});

/** The logo on a link's page (AIV-P1-291): served through the link, as the page is; null when the view has none. */
export const shareLogoPath = (token: string, view: Pick<ClientView, 'logoFileId'>) =>
  view.logoFileId ? `${sharePath(token)}/logo` : null;

/**
 * The stored view as the page reads it: our own write at share time, so its dates are revived from JSON and its
 * summaries read `bySource` again, for a view stored before they were. A part an older link stored in another shape, or
 * not at all, is left out, so the link still opens.
 */
export function clientViewFrom(stored: Record<string, unknown>, quotable: ReadonlySet<string>): ClientView {
  const view = stored as unknown as ClientView;
  return {
    ...view,
    preparedAt: new Date(view.preparedAt),
    counts: { ...view.counts, asOf: new Date(view.counts?.asOf ?? view.preparedAt) },
    // Links shared before AIV-P1-218 stored no decisions.
    decided: view.decided ? { ...view.decided, at: new Date(view.decided.at) } : null,
    members: view.members.map(({ summary, ...m }) => {
      const card = storedCard(summary);
      return {
        ...m,
        // SAFETY: only what `storedCard` could read, and quoted only from an item checked now (AGENTS.md 1.9).
        ...(card && { summary: cardBySource(card, quotable) }),
        questions: m.questions ?? { status: 'not_suggested' },
        decision: m.decision ?? null,
      };
    }),
  };
}

/** "Links and access" badge (AIV-P1-551): how many client links still work, and the soonest of their expiries. */
export function linkAccess(links: readonly Pick<ShareSummary, 'state' | 'expiresAt'>[]) {
  const active = links.filter((l) => l.state === 'active');
  const expiries = active.map((l) => l.expiresAt.getTime());
  return { active: active.length, nextExpiry: expiries.length ? new Date(Math.min(...expiries)) : null };
}

/** "Share with client": who it goes to; the view is built on the server from the pack, never sent by the browser. */
export const recipientSchema = z.strictObject({
  name: z.string().trim().min(1).max(CLIENT_NAME_MAX),
  email: z.email().max(254),
});

/** 1 to 10 people (AIV-P1-218), each a valid address, none twice: one bad row sends nothing. */
export const shareInputSchema = z.strictObject({
  jobId: z.uuid(),
  packId: z.uuid(),
  recipients: z
    .array(recipientSchema)
    .min(1)
    .max(RECIPIENTS_MAX)
    .refine((rows) => !hasDuplicateEmail(rows.map((r) => r.email)), 'duplicate_email'),
  /** The person's reason, each link's audit note (AIV-P1-517). */
  reason: auditReasonSchema,
});

export { RECIPIENTS_MAX };
export { REASON_MAX } from '@credalent/audit';

/** `sent`: the emails are queued. `linked`: sending is off here, so each link is returned once for the person to send. */
export type ShareResult =
  | { status: 'sent'; links: { client: string; url: string }[] }
  | { status: 'linked'; links: { client: string; url: string }[] }
  | { status: 'error'; error: 'invalid' | 'rawData' | 'failed' };

/** How many of the rows hold an address an email can go to (AIV-P1-785): with none, nobody "gets this email". */
export const addressed = (rows: readonly { email: string }[]) =>
  rows.filter((r) => recipientSchema.shape.email.safeParse(r.email.trim()).success).length;

/** The pack's client links and what "Share with client" needs; null for a reader who may not share. */
export type ClientLinks = {
  /** The plan has no client page (AIV-P5-043): no new link; the ones already made can still be revoked. */
  locked?: boolean;
  links: ShareSummary[];
  /** The results emails sent from the pack, newest first (AIV-P1-306). */
  results: SentResult[];
  /** The workspace's `clientShareLinkDays` setting now, and when a link made now would expire. */
  days: number;
  expiresAt: Date;
  /** Whether email leaves here (OUTBOUND); off, the link is shown once to copy. */
  outbound: boolean;
  /** The member sharing and their workspace, as the email names them. */
  sender: string;
  workspace: string;
  /** The job's hiring owner, offered as the first recipient (AIV-P1-218); null when the job has none. */
  hiringOwner: { name: string; email: string } | null;
};

/** "Share with client" and "Revoke link" as the pack page draws them. */
export type ShareView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Who gets a link, 1 to 10 rows; `owner` marks the job's hiring owner, offered first (AIV-P1-218). */
  recipients: { key: number; name: string; email: string; owner: boolean }[];
  onRecipientChange: (index: number, field: 'name' | 'email', value: string) => void;
  /** "Add another person", while fewer than 10. */
  onAdd: (() => void) | null;
  onRemove: (index: number) => void;
  /** Field errors per row once a confirm was tried. */
  errors: { name?: true; email?: 'invalid' | 'duplicate' }[];
  /** The pack carries a contact detail or a file link in a quote, so it cannot be shared. */
  rawData: boolean;
  /** "Reason, recorded in the audit log" (AIV-P1-517): Confirm waits for it. */
  reason: string;
  onReasonChange: (reason: string) => void;
  /** Resolves false with a field error; rejects when nothing was sent. */
  onConfirm: () => Promise<boolean>;
  /** The addresses the last share was emailed to (AIV-P1-785), on this page only; null before one. */
  sentTo: string[] | null;
  /** The links to copy once, one per person, when sending is off here. */
  linked: { url: string; client: string }[] | null;
  onDismissLinked: () => void;
  revoking: string | null;
  revokeFailed: boolean;
  onRevoke: (shareId: string) => void;
};

/** "Send decisions to the recruiter": a choice for every candidate, each with optional feedback. */
export const clientDecisionsSchema = z.strictObject({
  token: z.string().min(1).max(64),
  responses: z
    .array(
      z.strictObject({
        candidateId: z.uuid(),
        choice: z.enum(CLIENT_CHOICES),
        feedback: z.string().trim().max(FEEDBACK_MAX).optional(),
        // "I'll join the interview" and when (AIV-P1-282); the decisions module checks them again.
        willJoin: z.boolean().optional(),
        times: z
          .array(z.strictObject({ start: z.iso.datetime(), end: z.iso.datetime() }))
          .max(JOIN_TIMES_MAX)
          .optional(),
      }),
    )
    .max(50),
});

/** What sending did, as the page shows it. */
export type ClientDecisionsResult =
  | { status: 'sent'; respondedAt: Date }
  | { status: 'incomplete'; missing: string[] }
  /** `gone` with the lock: the plan no longer has the client page (AIV-P5-043). */
  | ({ status: 'gone' } & Partial<FeatureLock>)
  | { status: 'already_sent' | 'decided' | 'limited' | 'failed' };

/** The client's choices as the shortlist draws them; read-only once sent. */
export type ClientChoicesView = {
  choices: Record<string, ClientChoice | undefined>;
  feedback: Record<string, string>;
  onChoose: (candidateId: string, choice: ClientChoice) => void;
  onFeedback: (candidateId: string, text: string) => void;
  /** "I'll join the interview" and the times that suit, per candidate chosen Interview (AIV-P1-282). */
  joins: Record<string, JoinDraft>;
  onJoin: (candidateId: string, join: JoinDraft) => void;
  /** Candidates with a time started but not finished, once a send found them (AIV-P1-282). */
  joinToFix: string[];
  /** The times sent, as UTC ranges, once the answers are sent. */
  sentJoins: Record<string, { willJoin: boolean; times: TimeRange[] }>;
  /** Candidates a send found with no choice. */
  missing: string[];
  /** Candidates chosen "Question" with no question written yet (AIV-P1-269). */
  needsText: string[];
  /** "N of M decided": chosen, and a Question with its text. */
  decided: number;
  /** When the client sent them; null until then. */
  sentAt: Date | null;
  pending: boolean;
  error: 'already_sent' | 'decided' | 'gone' | 'limited' | 'failed' | null;
  /** Checks the answers and shows them to confirm; sends nothing (AIV-P1-515). */
  onSend: () => void;
  /** The answers are shown for confirming. */
  confirming: boolean;
  /** The only path that sends; settles once the send is answered. */
  onConfirm: () => Promise<void>;
  onCancel: () => void;
};

/**
 * The decision that says who recorded the pack and when: the earliest, as one record decides the whole pack and only a
 * hold changes later (AIV-P1-515). shortcut: a pack whose every member was a hold and has been decided since shows the
 * first change; keep the recording on the pack row if that matters.
 */
export const recording = <D extends { decidedAt: Date }>(decisions: readonly D[]) =>
  decisions.toSorted((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime())[0];
