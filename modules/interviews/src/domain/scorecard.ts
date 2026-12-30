// An interview's scorecard (AIV-P2-004): what the interviewer saw for each competency the interview tests. Ratings exist
// only per rubric competency: no overall score, no summary of the person, no communication, English, confidence,
// attitude or soft-skill score, from a model or as a field (AGENTS.md 1.6). A test snapshots the schema to keep it so.
import { z } from 'zod';
import {
  answered,
  isWarmUp,
  secondsTaken,
  type AiPolicy,
  type AnswerFormat,
  type AssistTurn,
  type LiveTaskAttempt,
} from './liveTask.ts';

/** Must list exactly `RATINGS` of `@credalent/assessment` (AIV-P1-117), which applies them; apps/web tests they match. */
export const RATINGS = ['not_shown', 'partly_shown', 'clearly_shown', 'strongly_shown'] as const;
export type Rating = (typeof RATINGS)[number];

/**
 * How a question went. "Not asked" and "Not answered" say why it tested nothing ("Not shown" is a rating given after
 * asking, never one of these); "answered" is the positive state: it tested something, so the competency stays open to rate.
 */
export const MARKS = ['answered', 'not_asked', 'not_answered'] as const;
export type Mark = (typeof MARKS)[number];

/** A recommendation for the hiring owner, who decides in the decision pack: it changes no stage (AGENTS.md 1.5). */
export const RECOMMENDATIONS = ['shortlist', 'more_evidence', 'not_recommended'] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

/** A note's length limit: the note is the reason the assessment logs with the rating, which takes 1,000 at most. */
// shortcut: a draft saved before this limit with a longer note (synthetic dev data only) now fails its autosave and
// its submit until the note is shortened; nothing migrates it, as no real draft exists before the pilot.
export const NOTE_MAX = 1000;

/**
 * A draft as the browser sends it and the database keeps it. Strict: a field this schema does not name is refused.
 * `questions` are the questions shown for the competency when it was saved, each with its mark, so a draft says which
 * questions were not asked even after new ones are suggested. A guide's live task (AIV-P2-003) is one more entry.
 */
export const scorecardDraftSchema = z.strictObject({
  competencies: z
    .array(
      z.strictObject({
        competencyId: z.uuid(),
        rating: z.enum(RATINGS).nullable(),
        /** "What you saw or heard". */
        note: z.string().max(NOTE_MAX),
        questions: z.array(z.strictObject({ text: z.string().max(2000), mark: z.enum(MARKS).nullable() })).max(20),
      }),
    )
    .max(50),
  recommendation: z.enum(RECOMMENDATIONS).nullable(),
});
export type ScorecardDraft = z.infer<typeof scorecardDraftSchema>;

/** A scorecard's ratings to preview (AIV-P2-005): one per competency. */
export const scorecardRatingsSchema = z
  .array(z.strictObject({ competencyId: z.uuid(), rating: z.enum(RATINGS) }))
  .min(1)
  .max(50)
  .refine((rs) => new Set(rs.map((r) => r.competencyId)).size === rs.length, 'One rating per competency');
export type ScorecardRatings = z.infer<typeof scorecardRatingsSchema>;
export type DraftCompetency = ScorecardDraft['competencies'][number];

/** "Not assessed in this round · stays a gap": every question was not asked or not answered, so nothing was tested. */
export const notAssessed = ({ questions }: Pick<DraftCompetency, 'questions'>) =>
  questions.length > 0 && questions.every((q) => q.mark === 'not_asked' || q.mark === 'not_answered');

/**
 * The ratings the scorecard carries: one per competency the interviewer tested and rated. A competency that was not
 * assessed carries none, whatever rating it held before its questions were marked, so it is never scored down and
 * stays a gap for the next round (AGENTS.md 1.6). The score preview (AIV-P2-005) and the submit (AIV-P2-006) read
 * ratings only from here.
 */
export const assessedRatings = (draft: ScorecardDraft) =>
  draft.competencies.flatMap((c) =>
    c.rating && !notAssessed(c) ? [{ competencyId: c.competencyId, rating: c.rating, note: c.note.trim() }] : [],
  );

/**
 * Blocks a submit: the scorecard says nothing yet, no competency rated and none marked as not tested. One is enough:
 * the interviewer rates only what the interview tested, and a competency left unrated carries no rating, so it is
 * never scored down and stays a gap for the next round (AIV-P1-165 §12, AGENTS.md 1.6).
 */
export const nothingAssessed = (draft: ScorecardDraft) =>
  draft.competencies.length > 0 && !draft.competencies.some((c) => c.rating || notAssessed(c));

/**
 * Rated competencies with nothing written under "What you saw or heard", which block a submit: the note is the reason
 * logged with the change and the words its evidence cites (AGENTS.md 1.6, 3.6). "Not shown" needs one too (AIV-P1-274,
 * owner decision of 5 Dec 2026, reversing AIV-P1-165 §12): it is the only rating that lowers evidence, so it says what
 * was asked and what was missing.
 */
// SAFETY: no rating is exempt: a change that lowers a candidate's evidence is never logged without the person's reason.
export const unexplained = (draft: ScorecardDraft) =>
  assessedRatings(draft)
    .filter((c) => !c.note)
    .map((c) => c.competencyId);

/**
 * The draft for the competencies shown, each with the questions shown for it now (`['']` with none suggested: the
 * interviewer's own questions), its stored rating and note, and the mark stored for the same words, or the one set on the
 * competency before it had questions. A competency not in
 * `stored` starts unrated. The form starts from it, and the submit (AIV-P2-006) rebuilds the stored draft with it, so a
 * competency is "not assessed" only by the questions the page showed, never by questions a request made up.
 */
export function rebuildDraft(
  competencies: readonly { competencyId: string; questions: readonly string[] }[],
  stored: ScorecardDraft | null,
): ScorecardDraft {
  return {
    competencies: competencies.map(({ competencyId, questions }) => {
      const saved = stored?.competencies.find((c) => c.competencyId === competencyId);
      const marks = new Map(saved?.questions.map((q) => [q.text, q.mark]));
      return {
        competencyId,
        rating: saved?.rating ?? null,
        note: saved?.note ?? '',
        questions: (questions.length > 0 ? questions : ['']).map((text) => ({
          text,
          // SAFETY: a mark set before there was any question stays: without it an ignored rating would start to count.
          mark: marks.get(text) ?? marks.get('') ?? null,
        })),
      };
    }),
    recommendation: stored?.recommendation ?? null,
  };
}

/**
 * The competencies a round's scorecard rates (AIV-P1-473): the interview's own first (the claimed and the gaps it was
 * planned on), then every other competency of its rubric version, "Other competencies in this job". `rubric` is the
 * job's approved version: another version than the interview's adds none. An unrated competency changes nothing.
 */
export const scorecardCompetencyIds = (
  interview: { competencyIds: readonly string[]; rubricVersionId: string },
  rubric: { id: string; competencies: readonly { id: string }[] } | null,
): string[] => [
  ...new Set([
    ...interview.competencyIds,
    ...(rubric?.id === interview.rubricVersionId ? rubric.competencies.map((c) => c.id) : []),
  ]),
];

/** A live task's answer (AIV-P2-055) as it travels with the rating of the competency it probes. */
export type LiveTaskNote = {
  title: string;
  answer: string;
  format: AnswerFormat;
  /** From opening the link to the answer. */
  secondsTaken: number;
  extraMinutes: number;
  aiPolicy: AiPolicy;
  /** The candidate's own words on their AI use: never a mark against them. */
  disclosure: string;
  /** The AI helper's trail (AIV-P2-056), in order: each prompt, its reply, and when, in seconds from opening. */
  prompts: { seconds: number; prompt: string; reply: string }[];
  /** The candidate's own lines they explained (AIV-P2-103): the evidence item that cites them and the attempt. */
  ownCode?: { attemptId: string; itemId: string; path: string; startLine: number; endLine: number };
};

export type InterviewNoteEvidence = {
  kind: 'interview_note';
  interviewId: string;
  competencyId: string;
  /** The interviewer: a workspace member is named by their user id. */
  authorMemberId: string;
  rating: Rating;
  note: string;
  /** The newest answered live task on the competency, which the rating is the interviewer's word on; absent with none. */
  liveTask?: LiveTaskNote;
};

/**
 * Each rated competency's note as an `interview_note` evidence payload for the evidence contract's `recordEvidence`;
 * the scorecard submit (AIV-P2-006) writes them in its transaction. A competency not assessed in this round gives none.
 * `attempts` are the interview's live tasks as they stand now (`attemptAt`): the newest answered one on a rated
 * competency travels with its rating. Nothing scores the answer: the rating is the interviewer's.
 */
export const toInterviewNoteEvidence = (scorecard: {
  interviewId: string;
  authorMemberId: string;
  draft: ScorecardDraft;
  attempts?: readonly LiveTaskAttempt[];
  /** The AI helper's prompts and replies of those attempts (AIV-P2-056). */
  trail?: readonly AssistTurn[];
}): InterviewNoteEvidence[] =>
  assessedRatings(scorecard.draft).map((rated) => {
    const attempt = (scorecard.attempts ?? [])
      // SAFETY: a multiple-choice warm-up is never evidence (AIV-P2-102): its answer reaches no note, excerpt or rating.
      .filter((a) => a.competencyId === rated.competencyId && secondsTaken(a) !== null && !isWarmUp(a))
      .toSorted((a, b) => b.revealedAt.getTime() - a.revealedAt.getTime())[0];
    return {
      kind: 'interview_note',
      interviewId: scorecard.interviewId,
      authorMemberId: scorecard.authorMemberId,
      ...rated,
      ...(attempt && {
        liveTask: {
          title: attempt.title,
          answer: attempt.answer,
          format: attempt.answerFormat,
          secondsTaken: secondsTaken(attempt) ?? 0,
          extraMinutes: attempt.extraMinutes,
          aiPolicy: attempt.aiPolicy,
          disclosure: attempt.disclosure,
          prompts: answered(scorecard.trail ?? [])
            .filter((t) => t.attemptId === attempt.id)
            .toSorted((a, b) => a.sequence - b.sequence)
            .map((t) => ({
              seconds: Math.max(0, Math.round((t.at.getTime() - (attempt.openedAt ?? t.at).getTime()) / 1000)),
              prompt: t.prompt,
              reply: t.reply,
            })),
          ...(attempt.code && {
            ownCode: {
              attemptId: attempt.id,
              itemId: attempt.code.itemId,
              path: attempt.code.path,
              startLine: attempt.code.startLine,
              endLine: attempt.code.endLine,
            },
          }),
        },
      }),
    };
  });

const minSec = (seconds: number) => `${Math.floor(seconds / 60)} min ${seconds % 60} s`;

/**
 * The text of an `interview_note` evidence item (AIV-P2-056): the interviewer's note and, with a live task, the task's
 * answer, its time, the AI-use policy, the candidate's disclosure and when they used the AI helper, so the evidence shows
 * what the rating rests on. The interviewer's rating is what counts; nothing here is scored.
 * SAFETY: the candidate's agreed extra time (AIV-P1-200) is not in it: it can stand in for health information, so it stays
 * in the payload for the interviewer's panel and never in text a model reads (AGENTS.md X2, X3).
 * SAFETY: no prompt or reply of the AI helper is in it. The excerpt is a source the assessment's and the decision
 * pack's model calls read, and a model's reply must never be cited as the candidate's work (AGENTS.md 1.6): the trail
 * stays in the payload and on the interviewer's panel.
 */
export function noteExcerpt({ note, liveTask }: { note: string; liveTask?: LiveTaskNote | undefined }): string {
  if (!liveTask) return note;
  const allowed = liveTask.aiPolicy === 'allowed_with_disclosure';
  return [
    note,
    '',
    `Live task "${liveTask.title}", answered in ${minSec(liveTask.secondsTaken)}.`,
    // The lines' place, never the code (AIV-P2-103).
    ...(liveTask.ownCode
      ? [
          `About the candidate's own code: ${liveTask.ownCode.path}, lines ${liveTask.ownCode.startLine}–${liveTask.ownCode.endLine}.`,
        ]
      : []),
    allowed
      ? 'AI use allowed for this task. Using it is not a mark against the candidate.'
      : 'AI use: not allowed for this task.',
    `Answer (${liveTask.format}):`,
    liveTask.answer || '(no answer)',
    ...(allowed
      ? [
          `AI use, in the candidate's words: ${liveTask.disclosure || '(none given)'}`,
          liveTask.prompts.length
            ? `AI helper: ${liveTask.prompts.length} ${liveTask.prompts.length === 1 ? 'prompt' : 'prompts'}, at ${liveTask.prompts.map((p) => minSec(p.seconds)).join(', ')}; the prompts and replies are on the interview's live task panel.`
            : 'AI helper: not used.',
        ]
      : []),
  ].join('\n');
}
