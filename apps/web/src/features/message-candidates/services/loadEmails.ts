import 'server-only';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { emailsForCandidate } from '@/server/notifications';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { deliveryOf, kindOf, type TimelineEmail } from '../domain/message.ts';

/**
 * "Emails" on a candidate's profile for one job (AIV-P2-073): the emails queued to them about that job, newest first,
 * for the members who send them (`candidate.message`: admins and recruiters on the job). Null, for anyone else or a
 * person with no application on the job, and when there are none (the block is absent). 'failed' when the read failed
 * (logged by its error's type only): the block says so and offers "Try again". Never a subject or a text.
 */
export async function loadEmails(candidateId: string, jobId: string): Promise<TimelineEmail[] | null | 'failed'> {
  try {
    return await readEmails(candidateId, jobId);
  } catch (error) {
    // A 403 or a redirect to sign-in is the page's own answer, not this block's.
    unstable_rethrow(error);
    log.error(
      { area: 'message-candidates', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'emails load failed',
    );
    return 'failed';
  }
}

async function readEmails(candidateId: string, jobId: string): Promise<TimelineEmail[] | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const job = await getJobs().getJob(ctx, jobId);
    if (!job) return null;
    try {
      await getWorkspaces().authorize(ctx, 'candidate.message', { jobId: job.id, clientId: job.clientId });
    } catch (error) {
      if (error instanceof ForbiddenError) return null;
      throw error;
    }
    // `emailsForCandidate` is not authorised itself: only a person on this job, which the member may message.
    const onJob = (await getIntake().listApplicationsForJob(ctx, job.id)).some((a) => a.personId === candidateId);
    if (!onJob) return null;
    const emails = (await emailsForCandidate(ctx, candidateId)).filter((e) => e.jobId === job.id);
    return emails.length
      ? emails.map((e) => ({
          messageId: e.messageId,
          kind: kindOf(e.template),
          at: e.at,
          status: deliveryOf(e),
          sendAfter: e.sendAfter,
        }))
      : null;
  });
  return result?.value ?? null;
}
