import 'server-only';
import type { InterviewJoin, InterviewsContract, PageTasks, TaskLinks, TimePicks } from '@credalent/interviews';
import {
  createInterviewJoin,
  createInterviews,
  interviewAuditPorts,
  createPageTasks,
  createTaskLinks,
  createTimePicks,
  slotId,
} from '@credalent/interviews/composition';
import { readPersonAsSystem } from '@credalent/candidates/composition';
import { cvNamesAsSystem } from '@credalent/evidence/composition';
import { applicationStages, findApplication } from '@credalent/intake/composition';
import { readJobAsSystem } from '@credalent/jobs/composition';
import { canInterviewAsSystem, timeZoneAsSystem, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { questionsView } from '@/features/evidence-profile/domain/questions.ts';
import { codeQuestion } from '@/features/live-task/domain/ownCode.ts';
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
    ? {
        names: [
          ...(person.unnamed ? [] : [person.displayName]),
          ...(await cvNamesAsSystem(tx, workspaceId, candidateId)),
        ],
        emails: person.emails,
        phones: person.phones,
      }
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
      // The interviews' audit entries, as the module's one wiring (AIV-P1-517: proven on PostgreSQL there).
      // Read when an entry is written, as each module here is made lazily.
      applicationStages,
      ...interviewAuditPorts({ record: (ctx, entry) => getAudit().record(ctx, entry) }),
      // Where sending is off no reminder was queued. One already sent stays sent.
      cancelReminder: async (ctx, interviewId) => {
        await getNotifications()?.notifications.cancelQueued(ctx, interviewId, 'scorecard-reminder');
      },
      cancelInvitation: async (ctx, interview) => {
        if (interview.scheduledAt)
          await getNotifications()?.notifications.cancelQueued(
            ctx,
            slotId(interview, interview.scheduledAt),
            'interview-scheduled',
          );
      },
      // A submitted scorecard (AIV-P2-006) is judged on the questions its page shows, read as the page reads them.
      suggestedQuestions: async (ctx, candidateId, jobId, rubricVersionId, interviewId) => {
        const latest = await getAssessment().getLatestAssessment(ctx, candidateId, jobId);
        const set = questionSet(
          await getInterviews().getGuide(ctx, interviewId),
          await getAssessment().getSuggestedQuestions(ctx, candidateId, jobId),
        );
        const view =
          set?.status === 'suggested'
            ? questionsView(
                set,
                new Map(set.gaps.map((g) => [g.competencyId, ''])),
                await getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId),
              )
            : null;
        const shown = shownQuestions(latest?.rubricVersionId === rubricVersionId, view);
        return new Map([...shown].map(([id, questions]) => [id, questions.map((q) => q.text)]));
      },
      // "Explain your own code" (AIV-P2-103): the lines the evidence cites, with the question suggested for them
      // (AIV-P1-191), else a plain one. Each contract authorises the member itself.
      ownCode: async (ctx, candidateId, jobId) => {
        const files = await getEvidence().listCreditedCode(ctx, candidateId, jobId);
        if (!files.length) return [];
        const asked = await getAssessment().getSuggestedQuestions(ctx, candidateId, jobId);
        const t = await getTranslations(defaultLocale, defaultTimeZone);
        return files.map((file) => ({
          ...file,
          question: codeQuestion(file, asked) ?? t('liveTask.ownCode.question'),
        }));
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
    canInterview: canInterviewAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    timeZone: timeZoneAsSystem,
    audit: getAudit(),
  }));

let interviewJoin: InterviewJoin | undefined;
/** The candidate's interview page (AIV-P1-199): no session; the link's token is the only credential. */
export const getInterviewJoin = (): InterviewJoin =>
  (interviewJoin ??= createInterviewJoin({
    db: getDb(),
    readJob: readJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    timeZone: timeZoneAsSystem,
    audit: getAudit(),
  }));

const taskLinksConfig = () => ({
  db: getDb(),
  readJob: readJobAsSystem,
  workspaceActive: workspaceActiveAsSystem,
  // The AI helper on AI-allowed tasks (AIV-P2-056): an unconfigured app reads "unavailable".
  assistant: { ai: aiOrUnavailable('interviews.liveTaskAssist'), identifiersOf },
});

let taskLinks: TaskLinks | undefined;
/** The candidate's live task page (AIV-P2-055): no session; the link's token is the only credential. */
export const getTaskLinks = (): TaskLinks => (taskLinks ??= createTaskLinks(taskLinksConfig()));

let pageTasks: PageTasks | undefined;
/** The task sent to the candidate's interview page (AIV-P2-102): no session; the interview link's token is the credential. */
export const getPageTasks = (): PageTasks => (pageTasks ??= createPageTasks(taskLinksConfig()));
