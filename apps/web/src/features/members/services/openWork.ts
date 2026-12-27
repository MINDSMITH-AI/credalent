import 'server-only';
import type { JobResource, WorkspaceContext } from '@credalent/workspaces';
import { getCandidates } from '@/server/people';
import { getEvidence } from '@/server/evidence';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getSupport } from '@/server/support';
import type { OpenWork } from '../domain/person.ts';

/** A piece of open work with the job it belongs to; null for a support request, which belongs to none. */
export type PersonWork = OpenWork & { job: JobResource | null };

/**
 * What a person would leave behind (AIV-P2-213), each kind from its own module, one after another in the context's
 * transaction: the open jobs they are hiring owner of, the interviews they still hold (with their offered times), the evidence requests they made that wait for an answer, and their open support requests.
 * Each module authorises `member.invite`; the caller has too. With `receivers`, for a removal: nobody can book an
 * interview for this person from then on (`listOpenInterviewsOf`).
 */
export async function openWorkOf(
  ctx: WorkspaceContext,
  userId: string,
  receivers?: readonly string[],
): Promise<PersonWork[]> {
  const jobs = new Map((await getJobs().listJobs(ctx)).map((job) => [job.id, job]));
  const interviews = await getInterviews().listOpenInterviewsOf(ctx, userId, receivers);
  const requests = await getEvidence().listOpenRequestsOf(ctx, userId);
  const support = await getSupport().listOpenOf(ctx, userId);
  const people = await getCandidates().getPeople(ctx, [
    ...new Set([...interviews, ...requests].map((item) => item.candidateId)),
  ]);
  const onJob = (jobId: string) => ({ jobId, clientId: jobs.get(jobId)?.clientId ?? null });
  const about = ({ candidateId, jobId }: { candidateId: string; jobId: string }) =>
    [people.get(candidateId)?.displayName, jobs.get(jobId)?.title].filter(Boolean).join(', ');
  return [
    ...[...jobs.values()]
      // A closed job has no work left: its owner is cleared with the removal, as before.
      .filter((job) => job.hiringOwnerUserId === userId && job.stage !== 'closed')
      .map((job) => ({ kind: 'job' as const, id: job.id, label: job.title, not: [], job: onJob(job.id) })),
    ...interviews.map((i) => ({
      kind: 'interview' as const,
      id: i.id,
      label: about(i),
      // Someone on the round already has an interview of their own there.
      not: i.onRound,
      held: i.held,
      job: onJob(i.jobId),
    })),
    ...requests.map((r) => ({
      kind: 'evidence_request' as const,
      id: r.id,
      label: about(r),
      not: [],
      job: onJob(r.jobId),
    })),
    ...support.map((s) => ({ kind: 'support_request' as const, id: s.id, label: s.title ?? '', not: [], job: null })),
  ];
}
