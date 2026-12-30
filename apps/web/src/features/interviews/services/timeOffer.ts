'use server';

import { randomUUID } from 'node:crypto';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { InterviewError, pickPath } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import type { ZodError } from 'zod';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getNotifications, senderFor } from '@/server/notifications';
import { getCandidates } from '@/server/people';
import { workspaceAction } from '@/server/workspace';
import {
  sendTimeOfferSchema,
  timeOfferSchema,
  TIMES_PROBLEMS,
  withdrawTimesSchema,
  type LinkReason,
  type SendTimeOfferInput,
  type TimeOfferInput,
  type TimeOfferPreview,
  type TimeOfferResult,
  type WithdrawTimesResult,
} from '../domain/timeOffer.ts';

const REFUSALS = {
  time_in_past: 'pastTime',
  interviewer_not_on_job: 'notOnJob',
  interviewer_has_draft: 'hasDraft',
  not_interviewing: 'notInterviewing',
  not_schedulable: 'changed',
  status_move: 'changed',
} as const;

function refused(error: unknown): { status: 'refused'; error: (typeof REFUSALS)[keyof typeof REFUSALS] | 'failed' } {
  unstable_rethrow(error);
  if (error instanceof ForbiddenError) forbidden();
  if (error instanceof InterviewError) {
    if (error.code === 'interview_not_found') notFound();
    if (error.code in REFUSALS) return { status: 'refused', error: REFUSALS[error.code as keyof typeof REFUSALS] };
  }
  // The name only (AGENTS.md 1.2).
  log.error({ area: 'interviews', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'time offer failed');
  return { status: 'refused', error: 'failed' };
}

/** Which rule of the times the posted input broke; anything else malformed is `failed`. */
const malformed = (error: ZodError) => ({
  status: 'refused' as const,
  error: TIMES_PROBLEMS.find((reason) => error.issues[0]?.message === reason) ?? ('failed' as const),
});

/**
 * How the link goes to the interview's candidate: by email where sending is on and an address is on record, else the
 * recruiter copies it (as AIV-P1-204, AIV-P1-286). Decided here for the preview and again for the send, never by the browser.
 */
async function delivery(ctx: WorkspaceContext, interviewId: string) {
  const interview = await getInterviews().getInterview(ctx, interviewId);
  if (!interview) throw new InterviewError('interview_not_found');
  const email = getNotifications();
  // shortcut: the first email on record, as the invitation; let the recruiter choose when a candidate has several.
  const [to] = email ? await getCandidates().contactEmails(ctx, interview.candidateId) : [];
  const reason: LinkReason | null = !email ? 'off' : to ? null : 'noEmail';
  return { interview, reason, send: email && to ? { email, to } : null };
}

const preview = workspaceAction(
  'interview.schedule',
  async (ctx, { interviewId, interviewerUserId, times }: TimeOfferInput): Promise<TimeOfferPreview> => {
    const checked = await getInterviews().checkTimes(ctx, {
      interviewId,
      interviewerUserId,
      times: times.map((at) => new Date(at)),
    });
    if (checked.status === 'clash')
      return { status: 'clash', at: checked.at.toISOString(), clashAt: checked.clashAt.toISOString() };
    return {
      status: 'ready',
      offerId: randomUUID(),
      linkReason: (await delivery(ctx, interviewId)).reason,
      expiresAt: checked.expiresAt.toISOString(),
    };
  },
  { input: timeOfferSchema },
);

/**
 * Checks the times as scheduling does and says how the link will go out (AIV-P1-312). Stores and sends nothing. Admins and
 * recruiters on the job; anyone else gets the 403 page, another workspace's interview the 404 page.
 */
export async function previewTimeOffer(input: unknown): Promise<TimeOfferPreview> {
  const parsed = timeOfferSchema.safeParse(input);
  if (!parsed.success) return malformed(parsed.error);
  try {
    return await preview(parsed.data);
  } catch (error) {
    return refused(error);
  }
}

const offer = workspaceAction(
  'interview.schedule',
  async (ctx, { offerId, interviewId, interviewerUserId, times }: SendTimeOfferInput): Promise<TimeOfferResult> => {
    const { interview, reason, send } = await delivery(ctx, interviewId);
    const job = await getJobs().getJob(ctx, interview.jobId);
    const person = await getCandidates().getPerson(ctx, interview.candidateId);
    if (!job || !person) throw new InterviewError('interview_not_found');
    const result = await getInterviews().offerTimes(
      ctx,
      {
        offerId,
        interviewId,
        interviewerUserId,
        times: times.map((at) => new Date(at)),
        channel: send ? 'email' : 'link',
      },
      async (offered) => {
        // The replaced offer's link is dead: its email does not leave, if it has not yet.
        if (offered.replacedId && offered.replacedId !== offerId)
          await getNotifications()?.notifications.cancelQueued(ctx, offered.replacedId, 'interview-times');
        if (!send) return;
        const { notifications, origin } = send.email;
        // SAFETY: queued only here, from the person's confirm in the preview (AGENTS.md 1.5), with the offer or not at all.
        await notifications.queueEmail(
          { tx: ctx.tx, workspaceId: ctx.workspaceId },
          {
            template: 'interview-times',
            to: send.to,
            causedBy: offerId,
            sender: await senderFor(ctx),
            data: {
              jobTitle: job.title,
              firstName: person.displayName === UNNAMED_APPLICANT ? null : firstNameOf(person.displayName),
              round: interview.round,
              roundName: interview.roundName,
              times: offered.times,
              expiresAt: offered.expiresAt,
              link: `${origin}${pickPath(offered.token)}`,
              deleteUrl: notifications.deleteUrl(ctx.workspaceId, interview.candidateId),
            },
          },
        );
      },
    );
    // Confirmed twice: the one email is on its way.
    if (result.status === 'repeated') return { status: 'sent' };
    if (result.status === 'clash')
      return { status: 'clash', at: result.at.toISOString(), clashAt: result.clashAt.toISOString() };
    // The token leaves the server once, in the email or in this answer to the person who sent it; never logged.
    return reason ? { status: 'linked', path: pickPath(result.token), reason } : { status: 'sent' };
  },
  { input: sendTimeOfferSchema },
);

/**
 * "Send" in the preview (AIV-P1-312), only from a person's confirm: stores the offer, which replaces the interview's
 * earlier one and its link, and emails the candidate the link in the same transaction, or returns it once to copy.
 * Confirmed again with the same preview it sends nothing more, or makes a new link to copy. Audited last by the
 * interviews module. Books nothing. Who as `previewTimeOffer`. Logs ids and error names only.
 */
export async function sendTimeOffer(input: unknown): Promise<TimeOfferResult> {
  const parsed = sendTimeOfferSchema.safeParse(input);
  if (!parsed.success) return malformed(parsed.error);
  let result;
  try {
    result = await offer(parsed.data);
  } catch (error) {
    return refused(error);
  }
  if (result.status === 'sent' || result.status === 'linked') {
    log.info({ area: 'interviews', interviewId: parsed.data.interviewId }, 'interview times offered');
    revalidatePath('/app', 'layout');
  }
  return result;
}

const withdraw = workspaceAction(
  'interview.schedule',
  (ctx, { interviewId }: { interviewId: string }) =>
    // Its email does not leave, if it has not yet: the link in it is dead.
    getInterviews().withdrawTimes(ctx, interviewId, async (offerId) => {
      await getNotifications()?.notifications.cancelQueued(ctx, offerId, 'interview-times');
    }),
  { input: withdrawTimesSchema },
);

/**
 * "Withdraw the times" (AIV-P1-784), only from a person's confirm in the preview: the candidate's link opens nothing from
 * then on. A time chosen meanwhile stands (`changed`). Contacts nobody. Who as `previewTimeOffer`. Logs ids only.
 */
export async function withdrawTimeOffer(input: unknown): Promise<WithdrawTimesResult> {
  const parsed = withdrawTimesSchema.safeParse(input);
  if (!parsed.success) notFound();
  try {
    await withdraw(parsed.data);
  } catch (error) {
    const { error: reason } = refused(error);
    if (reason !== 'changed') return 'failed';
    // The page shows the booking that got in first.
    revalidatePath('/app', 'layout');
    return 'changed';
  }
  log.info({ area: 'interviews', interviewId: parsed.data.interviewId }, 'interview times withdrawn');
  revalidatePath('/app', 'layout');
  return 'withdrawn';
}
