import 'server-only';
import type { InterviewJoin, InterviewsContract, TaskLinks, TimePicks } from '@credalent/interviews';
import {
  createInterviewJoin,
  createInterviews,
  createTaskLinks,
  createTimePicks,
} from '@credalent/interviews/composition';
import { readPersonAsSystem } from '@credalent/candidates/composition';
import { findApplication } from '@credalent/intake/composition';
import { readJobAsSystem } from '@credalent/jobs/composition';
import { canSeeJobAsSystem, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { questionSet, shownQuestions } from '@/features/scorecard/domain/scorecard.ts';
import type { Tx } from '@credalent/db';
import { aiOrUnavailable } from './ai';
import { getAssessment } from './assessment';
import { getDb } from './db';
import { getEvidence } from './evidence';
import { getApprovedRubricReads, getJobs } from './jobs';
import { getNotifications } from './notifications';
import { getAudit } from './operator';
import { getWorkspaces } from './workspace';

/**
 * The candidate's identifiers the AI client replaces in every text it sends (ADR-006 point 7), as the system reads them.
 * The intake placeholder is no name; no person: no identifiers, and the call is not made.
 */
const identifiersOf = async (tx: Tx, workspaceId: string, candidateId: string) => {
  const person = await readPersonAsSystem(tx, workspaceId, candidateId);
  return person
    ? { names: person.unnamed ? [] : [person.displayName], emails: person.emails, phones: person.phones }
    : undefined;
};

let interviews: InterviewsContract | undefined;
/** The app's one interviews module instance; every call takes the request context from `inActiveWorkspace`. */
export const getInterviews = (): InterviewsContract =>
  (interviews ??= createInterviews(
    getWorkspaces(),
    getJobs(),
    getApprovedRubricReads().approvedRubric,
    findApplication,
    undefined,
    // What a confirmed meeting summary (AIV-P1-115) and a submitted scorecard (AIV-P2-006) end in: the assessment's own
    // preview and apply (AIV-P1-117) and the evidence contract's record. Each authorises the member itself; called lazily, so the modules build in any order.
    {
      latestAssessment: (ctx, candidateId, jobId) => getAssessment().getLatestAssessment(ctx, candidateId, jobId),
      previewScoreChange: (ctx, input) => getAssessment().previewScoreChange(ctx, input),
      applyScoreChange: (ctx, input) => getAssessment().applyScoreChange(ctx, input),
      recordSummaryEvidence: (ctx, input) => getEvidence().recordInterviewSummary(ctx, input),
      // A round whose plan names no competencies tests the candidate's evidence gaps (AIV-P2-095).
      interviewGaps: (ctx, candidateId, jobId) => getAssessment().interviewGaps(ctx, candidateId, jobId),
      // A meeting link's set or removal (AIV-P1-197): the tool's name only, never the link (AGENTS.md 1.2).
      auditMeetingLink: (ctx, { interviewId, set, tool }) =>
        getAudit().record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: set ? 'interview.meeting_link_set' : 'interview.meeting_link_removed',
            subject: { type: 'interview', id: interviewId },
            ...(tool && { after: { tool } }),
          },
        ),
      // A panel change (AIV-P1-281): the interviewer's user id (opaque) and the reason, never a name.
      auditPanel: (ctx, { interviewId, jobId, candidateId, interviewerUserId, added, note }) =>
        getAudit().record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: added ? 'interview.interviewer_added' : 'interview.interviewer_withdrawn',
            subject: { type: 'interview', id: interviewId },
            ...(note && { note }),
            after: { interviewerUserId, jobId, candidateId },
          },
        ),
      // A booked interview's new time (AIV-P1-310): both times in UTC, so the old one is never lost.
      auditRescheduled: (ctx, { interviewId, jobId, candidateId, from, to }) =>
        getAudit().record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'interview.rescheduled',
            subject: { type: 'interview', id: interviewId },
            before: { scheduledAt: from.toISOString() },
            after: { scheduledAt: to.toISOString(), jobId, candidateId },
          },
        ),
      // A booked interview (AIV-P1-476): its time in UTC and the interviewer's user id; the round's name is the note.
      auditScheduled: (ctx, { interviewId, jobId, candidateId, interviewerUserId, scheduledAt, roundName }) =>
        getAudit().record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'interview.scheduled',
            subject: { type: 'interview', id: interviewId },
            ...(roundName && { note: roundName }),
            after: { scheduledAt: scheduledAt.toISOString(), interviewerUserId, jobId, candidateId },
          },
        ),
      // The times offered to a candidate (AIV-P1-312): the times and the link's end, never the link.
      auditTimesOffered: (ctx, { interviewId, times, channel, expiresAt }) =>
        getAudit().record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          {
            action: 'interview.times_offered',
            subject: { type: 'interview', id: interviewId },
            after: {
              times: times.map((at) => at.toISOString()).join(', '),
              channel,
              expiresAt: expiresAt.toISOString(),
            },
          },
        ),
      // Where sending is off no reminder was queued. One already sent stays sent.
      cancelReminder: async (ctx, interviewId) => {
        await getNotifications()?.notifications.cancelQueued(ctx, interviewId, 'scorecard-reminder');
      },
      // A submitted scorecard (AIV-P2-006) is judged on the questions its page shows, read as the page reads them.
      suggestedQuestions: async (ctx, candidateId, jobId, rubricVersionId, interviewId) => {
        const latest = await getAssessment().getLatestAssessment(ctx, candidateId, jobId);
        const shown = shownQuestions(
          latest?.rubricVersionId === rubricVersionId,
          questionSet(
            await getInterviews().getGuide(ctx, interviewId),
            await getAssessment().getSuggestedQuestions(ctx, candidateId, jobId),
          ),
        );
        return new Map([...shown].map(([id, questions]) => [id, questions.map((q) => q.text)]));
      },
      // "Make a variant for this candidate" (AIV-P2-056), lazy as every AI caller: an unconfigured app says it could not.
      variants: {
        ai: aiOrUnavailable('interviews.liveTaskVariant'),
        identifiersOf: (ctx, candidateId) => identifiersOf(ctx.tx, ctx.workspaceId, candidateId),
      },
    },
  ));

let timePicks: TimePicks | undefined;
/** The candidate's side of a time offer (AIV-P1-312): no session; the link's token is the only credential. */
export const getTimePicks = (): TimePicks =>
  (timePicks ??= createTimePicks({
    db: getDb(),
    readJob: readJobAsSystem,
    findApplication,
    canInterview: canSeeJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    audit: getAudit(),
  }));

let interviewJoin: InterviewJoin | undefined;
/** The candidate's interview page (AIV-P1-199): no session; the link's token is the only credential. */
export const getInterviewJoin = (): InterviewJoin =>
  (interviewJoin ??= createInterviewJoin({
    db: getDb(),
    readJob: readJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    audit: getAudit(),
  }));

let taskLinks: TaskLinks | undefined;
/** The candidate's live task page (AIV-P2-055): no session; the link's token is the only credential. */
export const getTaskLinks = (): TaskLinks =>
  (taskLinks ??= createTaskLinks({
    db: getDb(),
    readJob: readJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    // The AI helper on AI-allowed tasks (AIV-P2-056): an unconfigured app reads "unavailable".
    assistant: { ai: aiOrUnavailable('interviews.liveTaskAssist'), identifiersOf },
  }));
