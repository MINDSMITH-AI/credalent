import 'server-only';
import { scorecardCompetencyIds } from '@credalent/interviews';
import { JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { z } from 'zod';
import { toConsentView } from '@/features/interview-consent';
import { evidenceCards } from '@/features/evidence-profile/domain/evidenceCards.ts';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { questionsView } from '@/features/evidence-profile/domain/questions.ts';
import { nextRoundOffer, plansRounds, toInterviewRows } from '@/features/interviews';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getFiles } from '@/server/files';
import { getInterviews } from '@/server/interviews';
import { getApprovedRubricReads } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { codeQuestions, questionSet, shownQuestions, startingDraft, type ScorecardData } from '../domain/scorecard.ts';

/**
 * Whether the member may see the interview, by the interviews contract (`getInterview`): false for a malformed id too.
 * Null with no workspace. The scorecard layout asks before the page streams, so a refusal is a 404 response.
 */
export async function seesInterview(interviewId: string): Promise<boolean | null> {
  if (!z.uuid().safeParse(interviewId).success) return false;
  const result = await inActiveWorkspace(
    async (ctx) => (await getInterviews().getInterview(ctx, interviewId)) !== null,
  );
  return result && result.value;
}

/**
 * The interview scorecard page (AIV-P2-004): the interview, what the latest assessment cites for each competency it
 * tests, the stored suggested questions (AIV-P1-113) and the member's draft. Stored reads only: no model is called
 * here, and nothing is written. 'notFound' for an interview the workspace does not have, one the member may not see
 * (the interviews contract: their job scope and, for an interviewer, their own interviews) or a malformed id; null with
 * no workspace. Assessment and evidence check `candidate.view` on the job themselves; a refusal renders the 403 page.
 */
export async function loadScorecard(interviewId: string): Promise<ScorecardData | 'notFound' | null> {
  if (!z.uuid().safeParse(interviewId).success) return 'notFound';
  const now = new Date();
  const result = await inActiveWorkspace(async (ctx): Promise<ScorecardData | 'notFound'> => {
    const scorecard = await getInterviews().getScorecard(ctx, interviewId);
    if (!scorecard) return 'notFound';
    const { interview, canEdit } = scorecard;
    const { candidateId, jobId } = interview;
    const [row] = await toInterviewRows(ctx, [interview], now);
    if (!row) return 'notFound';
    const latest = await getAssessment().getLatestAssessment(ctx, candidateId, jobId);
    // Not authorised itself: `getScorecard` and `getLatestAssessment` above authorised this job for the member.
    const approved = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    // shortcut: names, weights, evidence and questions are read on the job's approved rubric version only; an interview
    // planned on a version since replaced shows no competency. Read by version when the jobs contract offers it.
    const rubric = approved?.id === interview.rubricVersionId ? approved.competencies : [];
    const names = new Map(rubric.map((c) => [c.id, c.name]));
    const assessed = latest?.rubricVersionId === interview.rubricVersionId ? latest : null;
    const evidence = assessed ? await getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId) : [];
    // SAFETY: a link to an uploaded candidate file is for admins and recruiters only (AGENTS.md 1.9), as on the profile.
    const opensFiles = !JOB_SCOPED_ROLES.includes(ctx.role) && getFiles() !== null;
    const cards = new Map(
      evidenceCards(assessed?.competencies ?? [], names, evidence, opensFiles).map((c) => [c.competencyId, c]),
    );
    // Stored reads only: the guide the worker wrote (AIV-P2-003), else the suggested questions, which are asked for on
    // the evidence profile. Neither calls a model.
    const answer = await getInterviews().getConsent(ctx, interviewId);
    // undefined: not visible to this member (a hiring owner), so no consent lines at all; null: visible, no answer.
    const consent = answer === undefined ? undefined : toConsentView(answer);
    const guide = await getInterviews().getGuide(ctx, interviewId);
    const suggested = assessed && (await getAssessment().getSuggestedQuestions(ctx, candidateId, jobId));
    const stored = assessed && questionSet(guide, suggested);
    const view = stored && questionsView(stored, names, evidence);
    const questions = shownQuestions(assessed !== null, view);
    const aboutCode = codeQuestions(
      guide,
      shownQuestions(assessed !== null, suggested && questionsView(suggested, names, evidence)),
    );
    const guideGaps = new Map(guide?.status === 'ready' ? guide.gaps.map((g) => [g.competencyId, g]) : []);
    // The round's own competencies first, then every other one of its rubric version (AIV-P1-473).
    const competencies = scorecardCompetencyIds(interview, approved).flatMap((id) => {
      const competency = rubric.find((c) => c.id === id);
      if (!competency) return [];
      const task = guideGaps.get(id)?.liveTask ?? null;
      return {
        competencyId: id,
        name: competency.name,
        weightPercent: competency.weightPercent,
        other: !interview.competencyIds.includes(id),
        evidence: cards.get(id) ?? null,
        questions: questions.get(id) ?? [],
        codeQuestions: aboutCode.get(id) ?? [],
        description: guideGaps.get(id)?.description ?? null,
        liveTask: task && {
          scenario: task.scenario,
          minutes: task.minutes,
          aiPolicy: task.aiPolicy,
          quotes: task.citations.map((c) => c.quote),
        },
      };
    });
    // Only what the member may see (`listInterviews`): an interviewer's colleague's round stays "Earlier round".
    const completed = row.round > 1 ? await getInterviews().listInterviews(ctx, 'completed') : [];
    const doneRounds = completed
      .filter((i) => i.jobId === jobId && i.candidateId === candidateId && i.round < row.round)
      .map((i) => i.round);
    const submitted = interview.status === 'completed' || interview.scorecardEarly;
    return {
      interviewId,
      jobId,
      candidateId,
      candidate: row.candidate,
      job: row.job,
      round: row.round,
      roundName: row.roundName,
      // An interview keeps the name it was planned with, whatever the plan calls its round now.
      plan: ((await getInterviews().getRoundPlan(ctx, jobId))?.rounds ?? []).map((r, i) =>
        i + 1 === row.round ? row.roundName : r.name,
      ),
      doneRounds,
      scheduledAt: row.scheduledAt,
      started: interview.status === 'in_progress',
      today: row.today,
      interviewer: row.interviewer,
      interviewerUserId: interview.interviewerUserId,
      profileHref: profileHref(candidateId, jobId),
      rankingHref: `/app/jobs/${jobId}/candidates`,
      video: (interview.roundFormat ?? 'video_call') === 'video_call',
      meetingUrl: interview.meetingUrl,
      meetingTool: interview.meetingTool,
      // Scored before its time reads scheduled (AIV-P1-487) but its scorecard is in.
      submitted,
      nextRound: submitted ? await nextRoundOffer(ctx, interview) : null,
      mayPlan: plansRounds(ctx, jobId),
      assessed: assessed && {
        at: assessed.assessedAt.toISOString(),
        backedScore: assessed.backedScore,
        upperBound: assessed.upperBound,
      },
      competencies,
      guide: guide && { status: guide.status, gaps: guide.gaps.length },
      consent,
      canEdit,
      draft: startingDraft(competencies, scorecard.draft),
    };
  });
  return result && result.value;
}
