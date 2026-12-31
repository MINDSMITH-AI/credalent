import type { Strength } from '@credalent/evidence';
import type { ConsentView } from '@/features/interview-consent/domain/consent.ts';
import {
  notAssessed,
  rebuildDraft,
  scorecardDraftSchema,
  scorecardRatingsSchema,
  type GuideStatus,
  type MeetingTool,
  type ScorecardDraft,
  type ScorePreview,
  type StoredGuide,
} from '@credalent/interviews';
import type { SuggestedQuestions } from '@credalent/assessment';
import { z } from 'zod';
import type { EvidenceCard } from '@/features/evidence-profile/domain/evidenceCards.ts';
import type { QuestionView } from '@/features/evidence-profile/domain/questions.ts';
import type { NextRoundOffer } from '@/features/interviews/domain/interviews.ts';
import { STRENGTHS } from '@/features/rubric/domain/rubric.ts';

// The interview scorecard (AIV-P2-004) as the page hands it to the browser. Pure. The rules (what counts as not
// assessed, what blocks a submit, the draft's schema) are the interviews module's: `@credalent/interviews`.

/** What the browser sends to save a draft, checked again in the interviews module (AGENTS.md 3.7). */
export const saveDraftInput = z.strictObject({
  interviewId: z.uuid(),
  draft: scorecardDraftSchema,
  /** Whose scorecard this page showed: refused once the interview went to someone else (AIV-P2-213). */
  interviewerUserId: z.uuid(),
});

/** What the browser sends to preview its ratings (AIV-P2-005), checked again in the interviews module (AGENTS.md 3.7). */
export const previewInput = z.strictObject({
  interviewId: z.uuid(),
  ratings: scorecardRatingsSchema,
});
export type PreviewRatings = z.infer<typeof previewInput>['ratings'];

/**
 * What the browser sends to submit (AIV-P2-006): the preview the person saw (null with nothing rated), so the
 * assessment applies exactly that or refuses. The ratings are the stored draft's, read by the server.
 */
export const submitInput = z.strictObject({
  interviewId: z.uuid(),
  previewId: z.string().min(1).max(128).nullable(),
  interviewerUserId: z.uuid(),
});

/** How a save ended: stored or not, or why this scorecard takes no more changes from this page. */
export type SaveOutcome = boolean | 'submitted' | 'closed' | 'newInterviewer' | 'gone';

/** How a submit ended, as the form says it. */
export type SubmitOutcome =
  | 'updated'
  | 'unchanged'
  | 'already'
  | 'changed'
  | 'incomplete'
  | 'notAssessed'
  | 'rubricChanged'
  | 'notHeld'
  | 'closed'
  | 'newInterviewer'
  | 'failed';

/**
 * The suggested questions the scorecard shows, by competency: the stored set while it is suggested and the latest
 * assessment is on the interview's rubric version (`onVersion`), none otherwise (AIV-P1-113). The page and the submit
 * (AIV-P2-006) both read it, so a mark is judged on the questions shown.
 */
export const shownQuestions = <Q>(
  onVersion: boolean,
  stored: { status: string; gaps?: readonly { competencyId: string; questions: Q[] }[] } | null,
): Map<string, Q[]> =>
  new Map(
    onVersion && stored?.status === 'suggested' ? (stored.gaps ?? []).map((g) => [g.competencyId, g.questions]) : [],
  );

/**
 * The questions the page shows and the submit judges marks on (AIV-P2-003): a ready guide's, else the stored suggested
 * ones. Read the same way by both, so a mark is judged on the questions shown.
 */
export const questionSet = (guide: StoredGuide | null, suggested: SuggestedQuestions | null) =>
  guide?.status === 'ready'
    ? { status: 'suggested' as const, resultId: '', stale: false, gaps: guide.gaps, suggestedAt: guide.createdAt }
    : suggested;

/**
 * The suggested questions about the candidate's own code (AIV-P1-191), shown beside a ready guide, which otherwise
 * replaces the suggested set: the interviewer reads them there. Never merged into the guide's list, so they take no mark.
 * None without a ready guide, where the suggested set is the page's own questions.
 */
export const codeQuestions = <Q extends { code?: readonly unknown[] }>(
  guide: StoredGuide | null,
  suggested: ReadonlyMap<string, readonly Q[]>,
): Map<string, Q[]> =>
  new Map(
    guide?.status === 'ready'
      ? [...suggested].map(([id, questions]) => [id, questions.filter((q) => q.code?.length)])
      : [],
  );

type CompetencyState = ScorePreview['changes'][number]['from'];

/** The assessment's preview of the ratings (`previewScorecardRatings`), as far as the panel shows it. */
export type EffectPreview = Pick<ScorePreview, 'backedScore' | 'upperBound' | 'previewId'> & {
  changes: { competencyId: string; from: CompetencyState; to: CompetencyState }[];
};

/** One rated competency in "Score if you submit now". */
export type EffectLine = {
  competencyId: string;
  name: string;
  rating: PreviewRatings[number]['rating'];
  direction: 'weakened' | 'unchanged' | 'strengthened';
  from: Strength | null;
  to: Strength | null;
};

/** The panel's states: nothing rated yet, the first preview on its way, not previewable now, or the preview. */
export type EffectState =
  | { status: 'empty' | 'pending' | 'unavailable' | 'notHeld' }
  | {
      status: 'ready';
      lines: EffectLine[];
      backedScore: EffectPreview['backedScore'];
      /** The new "up to N if claims hold". */
      upTo: number;
      previewId: string;
    };

// Strong 4, Medium 3, Supporting 2, Claim only 1, no evidence 0.
const order = (strength: Strength | null) => (strength ? STRENGTHS.length - STRENGTHS.indexOf(strength) : 0);

/** Weakened or strengthened by the strength, then by the proven level; nothing moved is "No change", whatever the rating. */
const directionOf = (from: CompetencyState, to: CompetencyState): EffectLine['direction'] => {
  const moved = order(to.strength) - order(from.strength) || to.provenLevel - from.provenLevel;
  return moved < 0 ? 'weakened' : moved > 0 ? 'strengthened' : 'unchanged';
};

/**
 * One line per previewed rating, in the scorecard's order. A Partly shown that moves nothing is not in the preview
 * (AIV-P1-117): it stays at the strength the latest assessment cites for it.
 */
export const effectLines = (
  rated: PreviewRatings,
  effect: EffectPreview,
  competencies: readonly (Pick<ScorecardCompetency, 'competencyId' | 'name'> & {
    evidence: { lead: { strength: Strength } | null } | null;
  })[],
): EffectLine[] =>
  rated.flatMap(({ competencyId, rating }) => {
    const competency = competencies.find((c) => c.competencyId === competencyId);
    if (!competency) return [];
    const change = effect.changes.find((c) => c.competencyId === competencyId);
    const stays = competency.evidence?.lead?.strength ?? null;
    return {
      competencyId,
      name: competency.name,
      rating,
      direction: change ? directionOf(change.from, change.to) : 'unchanged',
      from: change ? change.from.strength : stays,
      to: change ? change.to.strength : stays,
    };
  });

export type ScorecardCompetency = {
  competencyId: string;
  name: string;
  weightPercent: number;
  /**
   * Not one the round was planned on (the claimed and the gaps): listed under "Other competencies in this job", with
   * the same scale (AIV-P1-473). Left unrated it changes nothing, and "Submit anyway?" does not count it.
   */
  other: boolean;
  /** What the latest assessment cites for the competency; null when there is no result on the interview's rubric version. */
  evidence: EvidenceCard | null;
  /** The interview guide's questions (AIV-P2-003), else the stored suggested ones (AIV-P1-113); empty with neither. */
  questions: QuestionView[];
  /** With a ready guide, the suggested questions about the candidate's own code (`codeQuestions`). */
  codeQuestions?: QuestionView[];
  /** From a ready guide: what this part covers, as the candidate is told it; null without one. */
  description: string | null;
  /** From a ready guide: its optional live task, with the words of the evidence it probes; null without one. */
  liveTask: {
    scenario: string;
    minutes: number;
    aiPolicy: 'allowed_with_disclosure' | 'not_allowed';
    quotes: string[];
  } | null;
};

export type ScorecardData = {
  interviewId: string;
  /** Whose scorecard this is, an opaque id, sent back with every save, fill and submit. */
  interviewerUserId: string;
  /** Opaque ids of the job and person, which an origin must match (AIV-P1-710). */
  jobId: string;
  candidateId: string;
  /** Null: the person has no name yet. */
  candidate: string | null;
  job: string;
  round: number;
  /** This interview's round name, else null ("Round N"). */
  roundName: string | null;
  /** The job's plan, a name per round (null: "Round N"), for the round steps (AIV-P2-095). */
  plan: (string | null)[];
  /** Earlier rounds this person has a completed interview for, among those the member may see (AIV-P1-787). */
  doneRounds?: number[];
  /** ISO time; null while the interview has no time. */
  scheduledAt: string | null;
  /** A person has started the interview and its scorecard is not in yet. */
  started: boolean;
  today: boolean;
  /** Their title or name; null for the signed-in member, shown as "you". */
  interviewer: string | null;
  /** The candidate's evidence profile for the job, where questions are suggested. */
  profileHref: string;
  /** The job's ranking, which a submitted scorecard updates. */
  rankingHref: string;
  /** The round is held by video call, so the live page is offered; one planned before round plans existed is (AIV-P2-095). */
  video: boolean;
  /**
   * The call's meeting link (AIV-P1-197): for admins, recruiters and the interviewer; null with none, and for anyone
   * else, who reads only which tool is saved (`meetingTool`).
   */
  meetingUrl: string | null;
  meetingTool: MeetingTool | null;
  /** The scorecard was submitted: the interview is completed (AIV-P2-006). */
  submitted: boolean;
  /** The round to offer once it is submitted, for who may plan it (AIV-P1-784); null for anyone else. */
  nextRound?: NextRoundOffer | null;
  /** Admins and recruiters, who plan the rounds; an interviewer is told who does. */
  mayPlan?: boolean;
  /** What the candidate agreed to (AIV-P1-200); null: no answer, counts as no; undefined: not visible to this member. Display only: never read for a hiring decision (consent-not-assessed). */
  consent?: ConsentView | null | undefined;
  /** The latest assessment on the interview's rubric version: basis "observed". Null: not yet available. */
  assessed: { at: string; backedScore: number; upperBound: number } | null;
  competencies: ScorecardCompetency[];
  /** The interview's guide (AIV-P2-003), with how many evidence gaps it covers; null before the worker stored one. */
  guide: { status: GuideStatus; gaps: number } | null;
  /** False for a member who is not the interviewer or an admin, and once the interview is completed or cancelled. */
  canEdit: boolean;
  draft: ScorecardDraft;
};

/**
 * The draft the form starts from: one entry per competency shown, with the stored rating and note, and each question
 * shown now with the mark stored for the same words. A competency with no suggested question gets one unnamed entry,
 * the interviewer's own questions, so "Not asked" can still be said of it and it is never rated by default.
 */
export const startingDraft = (
  competencies: readonly Pick<ScorecardCompetency, 'competencyId' | 'questions'>[],
  stored: ScorecardDraft | null,
): ScorecardDraft =>
  rebuildDraft(
    competencies.map(({ competencyId, questions }) => ({ competencyId, questions: questions.map((q) => q.text) })),
    stored,
  );

/** The ids under "Other competencies in this job" (AIV-P1-473). */
export const othersOf = (competencies: readonly Pick<ScorecardCompetency, 'competencyId' | 'other'>[]) =>
  new Set(competencies.filter((c) => c.other).map((c) => c.competencyId));

/** The round's own competencies of the draft: those it was planned on, not "Other competencies in this job". */
const ownOf = (draft: ScorecardDraft, others: ReadonlySet<string>) =>
  draft.competencies.filter((c) => !others.has(c.competencyId));

/**
 * The round's own competencies with no rating and not marked as untested: "3 of 7 competencies are not rated. Submit
 * anyway?" (AIV-P1-172). They stay gaps once submitted; the person confirms that is meant. "Other competencies in this
 * job" are optional and never counted.
 */
export const unratedCount = (draft: ScorecardDraft, others: ReadonlySet<string> = new Set()) =>
  ownOf(draft, others).filter((c) => !c.rating && !notAssessed(c)).length;

/**
 * The live page's coverage (AIV-P1-196): competencies rated (one marked as not tested is not), and the suggested
 * questions with a mark (Not asked, Not answered or Asked and answered). A competency's unnamed entry for the interviewer's own questions is
 * not a question to count.
 */
export const liveCoverage = (draft: ScorecardDraft, others: ReadonlySet<string> = new Set()) => {
  const own = ownOf(draft, others);
  const questions = own.flatMap((c) => c.questions.filter((q) => q.text));
  return {
    rated: own.filter((c) => c.rating !== null && !notAssessed(c)).length,
    competencies: own.length,
    marked: questions.filter((q) => q.mark !== null).length,
    questions: questions.length,
  };
};

/** What the live page may do for this candidate (AIV-P2-102): a task goes to their page only on a yes to live tasks. */
export const sendState = (consent: ScorecardData['consent']) => ({
  // SAFETY: no answer is not a yes, and never said to be a no (AIV-P1-784).
  tasks: consent ? (consent.challenges ? ('agreed' as const) : ('declined' as const)) : ('unanswered' as const),
  longer: consent?.extraTime === true,
});

export type Tab = 'guide' | 'questions' | 'notes' | 'review';

/** What the scorecard shows now (`useScorecardLayout`): the tab, the current competency and "+ Add live task" (AIV-P1-714). */
export type Layout = {
  /** Under 1100 px: one column with "My questions" as its own tab. */
  narrow: boolean;
  tab: Tab;
  setTab: (tab: Tab) => void;
  currentId: string | null;
  setCurrentId: (competencyId: string) => void;
  taskOpen: boolean;
  openTask: () => void;
  /** Shows a competency's note and moves the focus to it. */
  openNote: (competencyId: string) => void;
  /** Shows the Meeting notes tab with its upload button in view and focused (AIV-P1-784). */
  openUpload: () => void;
};
