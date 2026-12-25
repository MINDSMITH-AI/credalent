import 'server-only';
import { DbQueryError } from '@credalent/db/client';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { chosenOrDecided, IntakeError } from '@credalent/intake';
import {
  InterviewError,
  meetingToolOf,
  meetingUrlSchema,
  type Clash,
  type InterviewErrorCode,
} from '@credalent/interviews';
import { ForbiddenError, grantsCover, JOB_SCOPED_ROLES, type WorkspaceContext } from '@credalent/workspaces';
import type { z } from 'zod';
import { InvitationRefused, invitationFor, sendInvitation } from '@/features/interviews';
import { getIdentity } from '@/server/auth';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { McpRefusal, mcpOrigin as origin, mcpTool, mcpWriteTool, typedReason } from '@/server/mcp';
import { getAudit } from '@/server/operator';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import {
  chooseForInterviewInput,
  chooseForInterviewOutput,
  chooseForInterviewResult,
  clashText,
  clockText,
  getInterviewLinksInput,
  getInterviewLinksOutput,
  getInterviewLinksResult,
  interviewLink,
  listInterviewsToScheduleInput,
  listInterviewsToScheduleOutput,
  listInterviewsToScheduleResult,
  meetingToolText,
  roundText,
  scheduleInterviewInput,
  scheduleInterviewOutput,
  scheduleInterviewResult,
  sendInterviewInvitationInput,
  sendInterviewInvitationOutput,
  sendInterviewInvitationResult,
  slotText,
  type LinkedStatus,
} from '../domain/interviews';
import { confirmedInCredalent, oneLine, shownName, untrusted } from '../domain/tools';

// The interview tools (AIV-P1-236, AIV-P1-237, AIV-P1-247, AIV-P1-248): every export here is one tool (entry-point
// architecture test). The only tool that moves a candidate is choose_for_interview, one candidate per call behind its
// confirmed preview; no tool rejects anyone, records a decision or submits a scorecard (AGENTS.md 1.5). Each write is
// the app's own contract call, audited with `via: connector`; reads that name candidates are audited
// `connector.tool_called` (ADR-021 point 5).

const translations = () => getTranslations(defaultLocale, defaultTimeZone);
type T = Awaited<ReturnType<typeof translations>>;

/** The stored job, read in the member's scope: an ungranted job reads as none and is refused. */
async function storedJob(ctx: WorkspaceContext, jobId: string) {
  const job = await getJobs().getJob(ctx, jobId);
  if (!job) throw new ForbiddenError();
  return { jobId: job.id, clientId: job.clientId };
}

/** The stored interview's job, never one from the input; an interview the member cannot see is refused. */
async function interviewJob(ctx: WorkspaceContext, interviewId: string) {
  const interview = await getInterviews().getInterview(ctx, interviewId);
  if (!interview) throw new ForbiddenError();
  return storedJob(ctx, interview.jobId);
}

/** A member by display name, never their email (ADR-021 point 1). */
async function memberName(t: T, ctx: WorkspaceContext, userId: string) {
  return (await getIdentity().getUser(userId, ctx))?.displayName ?? t('mcp.interviews.unnamed');
}

/** The job's applicants' display names, by application id. */
async function applicantNames(ctx: WorkspaceContext, jobId: string) {
  const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
  return new Map(applicants.map((a) => [a.applicationId, (a.displayName && untrusted(a.displayName)) || null]));
}

const INTERVIEW_REFUSALS: Partial<Record<InterviewErrorCode, McpRefusal['key']>> = {
  time_in_past: 'mcp.interviews.pastTime',
  interviewer_not_on_job: 'mcp.interviews.notOnJob',
  not_schedulable: 'mcp.interviews.notSchedulable',
  status_move: 'mcp.interviews.notSchedulable',
  interviewer_has_draft: 'mcp.interviews.hasDraft',
  round_not_in_plan: 'mcp.choose.noRounds',
};

/** Runs `work`, turning the interviews module's refusals into their sentences. */
async function refusing<R>(work: () => Promise<R>): Promise<R> {
  try {
    return await work();
  } catch (error) {
    const key = error instanceof InterviewError && INTERVIEW_REFUSALS[error.code];
    if (key) throw new McpRefusal(key);
    throw error;
  }
}

/** A time and interviewer checked as scheduling checks them, writing nothing (`checkSchedule`), as a preview shows it. */
async function checkedSlot(
  t: T,
  ctx: WorkspaceContext,
  at: { interviewId: string } | { jobId: string },
  startsAt: string,
  interviewerId: string,
) {
  const scheduledAt = new Date(startsAt);
  const { clashes } = await refusing(() =>
    getInterviews().checkSchedule(ctx, at, { scheduledAt, interviewerUserId: interviewerId }),
  );
  const interviewer = await memberName(t, ctx, interviewerId);
  const timeZone = await workspaceTimeZone(ctx);
  return {
    scheduledAt,
    clashes,
    when: slotText(scheduledAt, timeZone),
    interviewer,
    clash: clashText(t, interviewer, clashes, timeZone),
  };
}

/** The clash a confirm met: nothing was written, and the sentence asks again. */
const clashRefusal = async (ctx: WorkspaceContext, interviewer: string, clashes: Clash[]) =>
  new McpRefusal('mcp.interviews.clash', { interviewer, at: clockText(clashes, await workspaceTimeZone(ctx)) });

/** The interview's candidate as the subject, and its job, for an entry the job's trail finds (ids only). */
async function interviewSubject(ctx: WorkspaceContext, interviewId: string) {
  const interview = await getInterviews().getInterview(ctx, interviewId);
  if (!interview) throw new ForbiddenError();
  return { subject: { type: 'candidate', id: interview.candidateId }, after: { jobId: interview.jobId } };
}

/**
 * Records that the assistant made a change whose own contract call names no connector, with the recruiter's reason as
 * the note, as its last statement.
 */
const auditTool = async (ctx: WorkspaceContext, interviewId: string, tool: string, client: string, reason: string) => {
  const { subject, after } = await interviewSubject(ctx, interviewId);
  return getAudit().record(
    { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
    {
      action: 'connector.tool_called',
      subject,
      note: reason,
      after: { tool, client, ...after },
    },
  );
};

/** The job's interviews waiting for a time, and the members who may be picked as interviewer (AIV-P1-236). */
export const listInterviewsToSchedule = mcpTool(
  'interview.schedule',
  async (ctx, { jobId }) => {
    const t = await translations();
    const names = await applicantNames(ctx, jobId);
    const waiting = (await getInterviews().listInterviews(ctx, 'ongoing')).filter(
      (i) => i.jobId === jobId && i.status === 'to_schedule',
    );
    // The interviewers on the job, by the module's own rule (`canInterview`): active admins and recruiters, and hiring
    // owners and interviewers the job (or its client) is granted to.
    const job = await storedJob(ctx, jobId);
    const grants = await getWorkspaces().listJobGrants(ctx);
    const members = (await getWorkspaces().listMembers(ctx)).filter(
      (m) =>
        m.status === 'active' &&
        (!JOB_SCOPED_ROLES.includes(m.role) ||
          grantsCover(
            grants.filter((g) => g.userId === m.userId),
            job,
          )),
    );
    const interviewers = await Promise.all(
      members.map(async (m) => ({ id: m.userId, name: await memberName(t, ctx, m.userId) })),
    );
    return listInterviewsToScheduleResult(
      t,
      waiting.map((i) => ({
        id: i.id,
        candidate: names.get(i.applicationId) ?? t('mcp.unnamed'),
        round: roundText(t, i.round, i.roundName),
      })),
      interviewers.toSorted((a, b) => a.name.localeCompare(b.name)),
    );
  },
  {
    name: 'list_interviews_to_schedule',
    input: listInterviewsToScheduleInput,
    output: listInterviewsToScheduleOutput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    resource: (ctx, { jobId }) => storedJob(ctx, jobId),
    audit: ({ jobId }, { interviews }) => ({
      subject: { type: 'job', id: jobId },
      after: { count: interviews.length },
    }),
  },
);

type ScheduleArgs = z.output<typeof scheduleInterviewInput>;

/** The schedule as its preview shows it, every check run and nothing written. */
async function shownSchedule(ctx: WorkspaceContext, input: ScheduleArgs) {
  const t = await translations();
  const reason = typedReason(input.reason, 'mcp.interviews.reasonRequired');
  // The link is never echoed: a refusal names the rule only (AIV-P1-197).
  if (input.meetingUrl !== undefined && !meetingUrlSchema.safeParse(input.meetingUrl).success)
    throw new McpRefusal('mcp.interviews.meetingLink');
  const interview = await getInterviews().getInterview(ctx, input.interviewId);
  if (!interview) throw new ForbiddenError();
  const slot = await checkedSlot(t, ctx, { interviewId: interview.id }, input.startsAt, input.interviewerId);
  const shown = {
    candidate: (await applicantNames(ctx, interview.jobId)).get(interview.applicationId) ?? t('mcp.unnamed'),
    round: roundText(t, interview.round, interview.roundName),
    when: slot.when,
    interviewer: slot.interviewer,
    meetingTool: input.meetingUrl ? meetingToolText(t, meetingToolOf(input.meetingUrl)) : null,
    clash: slot.clash,
  };
  return { t, slot, shown, reason };
}

/**
 * Sets the time, interviewer and meeting link of an interview already chosen (AIV-P1-236, `interview.schedule` on its
 * stored job) after a preview with the clash check. Creates no interview, changes no stage and contacts nobody: the
 * invitation has its own preview. The confirmation is bound to the clash the preview showed, so `keepClash` keeps only
 * a clash the person saw.
 */
export const scheduleInterview = mcpWriteTool(
  'interview.schedule',
  {
    preview: async (ctx, input) => {
      const { t, shown, reason } = await shownSchedule(ctx, input);
      return scheduleInterviewResult(t, shown, reason);
    },
    apply: async (ctx, input, client) => {
      const { t, slot, shown, reason } = await shownSchedule(ctx, input);
      const result = await refusing(() =>
        getInterviews().scheduleInterview(ctx, {
          interviewId: input.interviewId,
          scheduledAt: slot.scheduledAt,
          interviewerUserId: input.interviewerId,
          keepClashes: input.keepClash ? slot.clashes : [],
          ...(input.meetingUrl && { meetingUrl: input.meetingUrl }),
        }),
      );
      if (result.status === 'clash') throw await clashRefusal(ctx, slot.interviewer, result.clashes);
      await auditTool(ctx, input.interviewId, 'schedule_interview', client, reason);
      return scheduleInterviewResult(t, shown, reason, interviewLink(origin(), input.interviewId));
    },
  },
  {
    name: 'schedule_interview',
    input: scheduleInterviewInput,
    output: scheduleInterviewOutput,
    confirmedBy: 'model',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    resource: (ctx, { interviewId }) => interviewJob(ctx, interviewId),
    // SAFETY: bound to the clash the preview showed: one that appears or goes after it makes the confirm stale.
    previewAudit: (ctx, { interviewId }) => interviewSubject(ctx, interviewId),
    confirms: async (input, ctx) => ({
      ...input,
      clashes: (await shownSchedule(ctx, input)).slot.clashes,
    }),
  },
);

/**
 * Each interview of the job the member may see (an interviewer, their own), with its status, time and the scorecard's
 * link; and, for everyone but interviewers, the decision pack's link (AIV-P1-237). The score and the decision are made
 * on those pages, by a person; no rating, note, transcript or decision is returned.
 */
export const getInterviewLinks = mcpTool(
  'interview.view',
  async (ctx, { jobId }) => {
    const t = await translations();
    const names = await applicantNames(ctx, jobId);
    const listed = [
      ...(await getInterviews().listInterviews(ctx, 'ongoing')),
      ...(await getInterviews().listInterviews(ctx, 'completed')),
    ].filter((i): i is typeof i & { status: LinkedStatus } => i.jobId === jobId && i.status !== 'cancelled');
    const timeZone = await workspaceTimeZone(ctx);
    return getInterviewLinksResult(
      t,
      origin(),
      listed.map((i) => ({
        id: i.id,
        candidate: names.get(i.applicationId) ?? t('mcp.unnamed'),
        round: roundText(t, i.round, i.roundName),
        status: i.status,
        when: i.scheduledAt && slotText(i.scheduledAt, timeZone),
      })),
      ctx.role === 'interviewer' ? null : `${origin()}/app/jobs/${jobId}/pack`,
    );
  },
  {
    name: 'get_interview_links',
    input: getInterviewLinksInput,
    output: getInterviewLinksOutput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    resource: (ctx, { jobId }) => storedJob(ctx, jobId),
    audit: ({ jobId }, { interviews }) => ({
      subject: { type: 'job', id: jobId },
      after: { count: interviews.length },
    }),
  },
);

type ChooseArgs = z.output<typeof chooseForInterviewInput>;

/** The choice as its preview shows it: one applicant of this job, not chosen yet, with a reason, every check run. */
async function shownChoice(ctx: WorkspaceContext, input: ChooseArgs) {
  const t = await translations();
  const applicant = (await getIntake().listApplicationsForJob(ctx, input.jobId)).find(
    (a) => a.personId === input.candidateId,
  );
  if (!applicant) throw new McpRefusal('mcp.notOnJob');
  const candidate = shownName(applicant.displayName, t('mcp.unnamed'));
  // SAFETY: the reason comes from the assistant's call: one line, so it cannot pose as Credalent's words above "Confirm".
  const reason = typedReason(oneLine(input.reason), 'mcp.choose.reasonRequired');
  if (!(await getJobs().listRubricVersions(ctx, input.jobId))?.some((v) => v.status === 'approved'))
    throw new McpRefusal('mcp.choose.rubric', { link: `${origin()}/app/jobs/${input.jobId}/rubric` });
  if (applicant.stage === 'interview') throw new McpRefusal('mcp.choose.already', { candidate });
  // A hiring owner's recorded decision (Round 2 shortlist, not advanced) is never reversed by a new choice (AIV-P2-012).
  if (chosenOrDecided(applicant.stage)) throw new McpRefusal('mcp.choose.decided', { candidate });
  // Not assessed yet (AIV-P2-160): the preview refuses as the confirm would.
  if (applicant.held) throw new McpRefusal('mcp.choose.notAssessed', { candidate });
  const first = (await getInterviews().getRoundPlan(ctx, input.jobId))?.rounds[0];
  if (!first) throw new McpRefusal('mcp.choose.noRounds');
  const slot = input.startsAt
    ? await checkedSlot(t, ctx, { jobId: input.jobId }, input.startsAt, input.interviewerId ?? ctx.userId)
    : null;
  return { t, applicant, candidate, reason, round: roundText(t, 1, first.name), slot };
}

const INTAKE_REFUSALS: Record<string, McpRefusal['key']> = {
  reason_required: 'mcp.choose.reasonRequired',
  not_on_job: 'mcp.notOnJob',
  not_assessed: 'mcp.choose.notAssessed',
};

/**
 * Chooses one candidate for interview after a preview the member confirms in Credalent (AIV-P1-247,
 * `interview.schedule`: admins and recruiters on the job), through the ranking's own `chooseForInterview`: stage
 * `interview` and the plan's first round, "Not scheduled yet", audited `application.stage_changed` with the reason and
 * `via: connector`, last. With a time, the interview is also scheduled in the same transaction; a clash the preview did
 * not show then rolls the whole choice back. Nobody else changes, nobody is contacted, and nobody is rejected
 * (AGENTS.md 1.5).
 */
export const chooseForInterview = mcpWriteTool(
  'interview.schedule',
  {
    preview: async (ctx, input) => {
      const { t, candidate, reason, round, slot } = await shownChoice(ctx, input);
      return chooseForInterviewResult(t, {
        candidate,
        round,
        reason,
        slot: slot && { ...slot, candidate, round, meetingTool: null },
      });
    },
    apply: async (ctx, input, client) => {
      const { t, applicant, candidate, reason, round, slot } = await shownChoice(ctx, input);
      const interviewerUserId = input.interviewerId ?? ctx.userId;
      let result;
      try {
        // SAFETY: exactly one application: this candidate's on this job; nobody else's stage can change.
        result = await getIntake().chooseForInterview(
          ctx,
          { jobId: input.jobId, applicationIds: [applicant.applicationId], reason },
          {
            connector: { client, tool: 'choose_for_interview', confirmed: confirmedInCredalent(t, client) },
            ...(slot && {
              alongside: async ([chosen]) => {
                if (!chosen) return;
                const scheduled = await refusing(() =>
                  getInterviews().scheduleInterview(ctx, {
                    interviewId: chosen.interviewId,
                    scheduledAt: slot.scheduledAt,
                    interviewerUserId,
                    // The page showed these clashes with "Schedule anyway?" (`confirms` binds them): the click is the answer.
                    // shortcut: a clash committed in the milliseconds between that check and this read is kept unseen;
                    // compare the two if one is ever reported.
                    keepClashes: slot.clashes,
                  }),
                );
                if (scheduled.status === 'clash') throw await clashRefusal(ctx, slot.interviewer, scheduled.clashes);
              },
            }),
          },
        );
      } catch (error) {
        const key = error instanceof IntakeError && INTAKE_REFUSALS[error.code];
        if (key) throw new McpRefusal(key, { candidate });
        throw error;
      }
      const [chosen] = result.chosen;
      // Chosen by someone else meanwhile: skipped, nothing written.
      if (!chosen) throw new McpRefusal('mcp.choose.already', { candidate });
      return chooseForInterviewResult(
        t,
        { candidate, round, reason, slot: slot && { ...slot, candidate, round, meetingTool: null } },
        interviewLink(origin(), chosen.interviewId),
      );
    },
  },
  {
    name: 'choose_for_interview',
    input: chooseForInterviewInput,
    output: chooseForInterviewOutput,
    confirmedBy: 'person',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    resource: (ctx, { jobId }) => storedJob(ctx, jobId),
    // SAFETY: with a time, bound to the clash the preview showed, as schedule_interview is.
    previewAudit: async (_ctx, { candidateId, jobId }) => ({
      subject: { type: 'candidate', id: candidateId },
      after: { jobId },
    }),
    confirms: async (input, ctx) =>
      input.startsAt ? { ...input, clashes: (await shownChoice(ctx, input)).slot?.clashes } : input,
  },
);

const INVITATION_REFUSALS = {
  noTime: 'mcp.invitation.noTime',
  pastTime: 'mcp.invitation.pastTime',
  noEmail: 'mcp.invitation.noEmail',
  changed: 'mcp.invitation.changed',
  failed: 'mcp.failed',
} as const;

/** The invitation as its preview shows it, checked as the send checks it; never the address or the meeting link. */
async function shownInvitation(ctx: WorkspaceContext, interviewId: string) {
  const t = await translations();
  try {
    const { interview, at, interviewer, row } = await invitationFor(ctx, interviewId);
    const slot = {
      candidate: shownName(row.candidate, t('mcp.unnamed')),
      round: roundText(t, interview.round, interview.roundName),
      when: slotText(at, await workspaceTimeZone(ctx)),
      interviewer: interviewer.displayName ?? t('mcp.interviews.unnamed'),
      meetingTool: meetingToolText(t, interview.meetingTool),
    };
    return { t, at, slot };
  } catch (error) {
    if (!(error instanceof InvitationRefused)) throw error;
    if (error.outcome === 'emailOff')
      throw new McpRefusal('mcp.invitation.emailOff', { link: interviewLink(origin(), interviewId) });
    throw new McpRefusal(INVITATION_REFUSALS[error.outcome]);
  }
}

/**
 * Sends the candidate's invitation for a scheduled interview on the member's click in Credalent (AIV-P1-248, `interview.schedule` on its
 * stored job), through the Schedule dialog's own send: one email per slot, from the member, with the delete-data link,
 * audited `interview.invitation_sent` with `via: connector`, last. The confirmation is bound to the slot's time, so an
 * interview moved after the preview sends nothing. With sending off there is no preview to confirm.
 */
export const sendInterviewInvitation = mcpWriteTool(
  'interview.schedule',
  {
    preview: async (ctx, { interviewId }) => {
      const { t, slot } = await shownInvitation(ctx, interviewId);
      return sendInterviewInvitationResult(t, slot);
    },
    apply: async (ctx, { interviewId }, client) => {
      const { t, at, slot } = await shownInvitation(ctx, interviewId);
      try {
        await sendInvitation(
          ctx,
          { interviewId, scheduledAt: at.toISOString() },
          { client, tool: 'send_interview_invitation', reason: confirmedInCredalent(t, client) },
        );
      } catch (error) {
        // This slot's invitation is already queued: the transaction rolls back whole, so nothing more is sent.
        if (error instanceof DbQueryError && error.constraint === 'message_interview_invitation_key')
          throw new McpRefusal('mcp.invitation.alreadySent');
        throw error;
      }
      return sendInterviewInvitationResult(t, slot, true);
    },
  },
  {
    name: 'send_interview_invitation',
    input: sendInterviewInvitationInput,
    output: sendInterviewInvitationOutput,
    confirmedBy: 'person',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    resource: (ctx, { interviewId }) => interviewJob(ctx, interviewId),
    previewAudit: (ctx, { interviewId }) => interviewSubject(ctx, interviewId),
    // SAFETY: bound to the slot, its state, its interviewer and its meeting link (hashed, never stored): an interview
    // moved, changed, cancelled or scored after the preview makes the confirm stale.
    confirms: async (input, ctx) => {
      const interview = await getInterviews().getInterview(ctx, input.interviewId);
      return {
        ...input,
        scheduledAt: interview?.scheduledAt?.toISOString() ?? null,
        status: interview?.status ?? null,
        scored: interview?.scorecardEarly ?? false,
        interviewerId: interview?.interviewerUserId ?? null,
        meetingUrl: interview?.meetingUrl ?? null,
      };
    },
  },
);
