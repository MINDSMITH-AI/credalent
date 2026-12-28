// Submitting a scorecard (AIV-P2-006): in the caller's one transaction the interview is completed, the scorecard
// stored, each rated competency's note recorded as `interview_note` evidence, and the ratings the person previewed
// applied through the assessment's own audited command (AIV-P1-117), whose audit entries are the last statements.
import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { canMove, effectiveStatus, InterviewError, type Interview } from '../domain/interview.ts';
import { attemptAt } from '../domain/liveTask.ts';
import {
  assessedRatings,
  noteExcerpt,
  nothingAssessed,
  rebuildDraft,
  scorecardCompetencyIds,
  toInterviewNoteEvidence,
  unexplained,
} from '../domain/scorecard.ts';
import type { LiveTaskStore } from './liveTasks.ts';
import { recordAndApply } from './decision.ts';
import { heldForWriting, scorecardHolder, type Ports } from './interviews.ts';
import type { DecisionPorts, SummaryPorts } from './summary.ts';

export type SubmitPorts = Pick<
  Ports,
  'storeFor' | 'authorize' | 'jobResource' | 'holdOpen' | 'isSyntheticWorkspace' | 'now' | 'cancelReminder'
> &
  Pick<SummaryPorts, 'rubric'> &
  Pick<DecisionPorts, 'latestAssessment' | 'applyScoreChange' | 'recordSummaryEvidence'> & {
    /**
     * The questions the scorecard page shows per competency: the interview's guide (AIV-P2-003), else the assessment's
     * stored suggested ones (AIV-P1-113), and none unless its latest result is on the interview's rubric version, as
     * the page reads them.
     */
    suggestedQuestions(
      ctx: WorkspaceContext,
      candidateId: string,
      jobId: string,
      rubricVersionId: string,
      interviewId: string,
    ): Promise<ReadonlyMap<string, readonly string[]>>;
    /** Writes `InterviewCompleted.v1` to the outbox in `tx`, so it commits only with the submit. */
    publishInterviewCompleted(tx: Tx, interview: Interview): Promise<void>;
    /** The interview's live tasks and their AI helper trails (AIV-P2-055, AIV-P2-056). */
    tasksFor(tx: Tx): Pick<LiveTaskStore, 'forInterview' | 'trails'>;
  };

const submitInput = z.strictObject({
  previewId: z.string().min(1).max(128).nullable(),
  /** Whose scorecard the page showed (`heldForWriting`). */
  interviewerUserId: z.uuid(),
});
export type SubmitScorecardInput = z.input<typeof submitInput>;

/** `updated`: the assessment has a new snapshot; false when nothing was rated or no rating moved anything. */
export type SubmittedScorecard = { updated: boolean };

const STRENGTHENS = new Set(['clearly_shown', 'strongly_shown']);

export function submitUseCases(ports: SubmitPorts) {
  const { storeFor, now } = ports;
  return {
    async submitScorecard(
      ctx: WorkspaceContext,
      interviewId: string,
      raw: SubmitScorecardInput,
    ): Promise<SubmittedScorecard> {
      const { previewId, interviewerUserId } = submitInput.parse(raw);
      const { interview } = await heldForWriting(ports, ctx, interviewerUserId, async () => ({
        interview: await scorecardHolder(ports, ctx, interviewId),
      }));
      if (interview.status === 'completed') throw new InterviewError('scorecard_submitted');
      const status = effectiveStatus(interview, now());
      if (status === 'cancelled') throw new InterviewError('scorecard_closed');
      if (!canMove(status, 'completed')) throw new InterviewError('interview_not_held');
      const { candidateId, jobId } = interview;
      const store = storeFor(ctx.tx);
      // SAFETY: rebuilt on the questions the page shows, so a request cannot leave a competency unrated ("not
      // assessed") by marking questions nobody was shown; the ratings are the stored draft's, never the request's.
      const shown = await ports.suggestedQuestions(ctx, candidateId, jobId, interview.rubricVersionId, interviewId);
      const rubric = await ports.rubric(ctx.tx, ctx.workspaceId, jobId);
      // Every competency of the interview's rubric version, as the page shows them (AIV-P1-473).
      const draft = rebuildDraft(
        scorecardCompetencyIds(interview, rubric).map((id) => ({
          competencyId: id,
          questions: shown.get(id) ?? [],
        })),
        await store.findDraft(ctx.workspaceId, interviewId),
      );
      if (nothingAssessed(draft) || unexplained(draft).length > 0) throw new InterviewError('scorecard_incomplete');
      // A competency not assessed in this round carries no rating, so it changes nothing and stays a gap (AGENTS.md 1.6).
      const rated = assessedRatings(draft);
      const latest = rated.length > 0 ? await ports.latestAssessment(ctx, candidateId, jobId) : null;
      if (rated.length > 0 && !latest) throw new InterviewError('not_assessed');
      if (rated.length > 0 && !previewId) throw new InterviewError('preview_changed');
      // Completed once: a second submit, or a double click waiting on this row, finds it no longer in `status`.
      if (!(await store.moveStatus(ctx.workspaceId, interviewId, interview.status, 'completed')))
        throw new InterviewError('scorecard_submitted');
      // The submitted scorecard, recommendation included: a recommendation for the hiring owner, it changes no stage.
      await store.saveDraft({
        ...draft,
        workspaceId: ctx.workspaceId,
        interviewId,
        updatedBy: ctx.userId,
        updatedAt: now(),
      });
      // shortcut: published at once even when the scorecard came before the interview's time (AIV-P1-487), so insights
      // count it held early; publish it when the time passes (a worker tick) if that count must wait.
      await ports.publishInterviewCompleted(ctx.tx, interview);
      await store.closeLinks(ctx.workspaceId, [interviewId], now());
      await ports.cancelReminder?.(ctx, interviewId);
      if (!latest || !previewId) return { updated: false };

      // Each rated competency's newest answered live task travels in its note: the answer, its time, the AI-use policy,
      // the disclosure and the AI helper's trail (AIV-P2-055, AIV-P2-056). The rating, never the answer, counts.
      const tasks = ports.tasksFor(ctx.tx);
      const attempts = (await tasks.forInterview(ctx.workspaceId, interviewId)).map((a) => attemptAt(a, now()));
      const trail = await tasks.trails(
        ctx.workspaceId,
        attempts.map((a) => a.id),
      );
      const notes = toInterviewNoteEvidence({ interviewId, authorMemberId: ctx.userId, draft, attempts, trail });
      const after = await recordAndApply(
        ports,
        ctx,
        {
          candidateId,
          jobId,
          writtenAt: now(),
          from: 'scorecard',
          // Each note as the interviewer's word, cited by the change it backs (AGENTS.md 1.6): Medium at the level the
          // job needs for Clearly or Strongly shown, Claim only at no level for Not shown, as the previewed change.
          // SAFETY: Partly shown changes nothing in the preview, so it records nothing (AGENTS.md 1.5): its note is kept
          // on the submitted scorecard; the assessment logs it only when the rating takes back this interview's earlier one.
          items: notes.flatMap(({ competencyId, rating, note, liveTask }) => {
            const level = rubric?.competencies.find((c) => c.id === competencyId)?.levelNeeded;
            if (rubric?.id !== interview.rubricVersionId || level === undefined)
              throw new InterviewError('competency_not_in_rubric');
            if (rating === 'partly_shown') return [];
            const medium = STRENGTHENS.has(rating);
            const excerpt = noteExcerpt({ note, liveTask });
            return { competencyId, excerpt, strength: medium ? 'medium' : 'claim', level: medium ? level : 0 };
          }),
          synthetic: await ports.isSyntheticWorkspace(ctx),
        },
        {
          assessmentId: latest.id,
          interviewId,
          changes: rated.map(({ competencyId, rating }) => ({ competencyId, rating })),
          previewId,
          // Each rating's own note, which `unexplained` requires above (AIV-P1-274): the reason logged with its change.
          reason: rated[0]?.note ?? '',
          reasons: Object.fromEntries(rated.map((r) => [r.competencyId, r.note])),
          idempotencyKey: interviewId,
        },
      );
      return { updated: after.id !== latest.id };
    },
  };
}
