import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { queueInterviewerEmail } from '@/features/interviews/index.ts';
import { queueApprovalRequest } from '@/features/rubric/server.ts';
import { getEvidence } from '@/server/evidence';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getOAuth } from '@/server/oauth';
import { getAudit } from '@/server/operator';
import { getSupport } from '@/server/support';
import { getTeams } from '@/server/teams';
import { getWorkspaces } from '@/server/workspace';
import { workKey, type RemovePersonInput, type RemoveResult } from '../domain/person.ts';
import { openWorkOf, type PersonWork } from './openWork.ts';

/** Thrown inside the removal's transaction to refuse it; the action answers `answer`, and nothing is stored. */
export class RemovalRefused extends Error {
  readonly answer: Extract<RemoveResult, { ok: false }>;
  constructor(answer: Extract<RemoveResult, { ok: false }>) {
    super('removal refused');
    this.answer = answer;
  }
}

/** Gives one piece of work to `to` through its own module, which audits it (AGENTS.md 3.6 names this exception). */
async function handOver(
  ctx: WorkspaceContext,
  item: PersonWork,
  { from, to }: { from: string; to: string },
  mayInterview: (userId: string, job: NonNullable<PersonWork['job']>) => boolean,
) {
  if (item.kind === 'job') {
    // As the job header does: the new hiring owner gets the job's grant, and a scoring guide waiting for approval.
    await getJobs().changeHiringOwner(ctx, item.id, to, {
      alongside: async () => {
        const versions = (await getJobs().listRubricVersions(ctx, item.id)) ?? [];
        const waiting = versions.find((version) => version.status === 'awaiting_approval');
        if (waiting) await queueApprovalRequest(ctx, waiting);
      },
    });
  } else if (item.kind === 'interview') {
    // A hiring owner or interviewer who does not have the job yet gets it with the interview.
    if (item.job && !mayInterview(to, item.job))
      await getWorkspaces().grantJobAccess(ctx, { userId: to, jobId: item.job.jobId });
    await getInterviews().handOverInterview(ctx, item.id, { from, to }, () => queueInterviewerEmail(ctx, item.id));
  } else if (item.kind === 'evidence_request') await getEvidence().handOverRequest(ctx, item.id, { from, to });
  else await getSupport().passOn(ctx, item.id, { from, to });
}

/**
 * Hands over a person's open work and removes them, all in the caller's one transaction (AIV-P2-060, AIV-P2-213):
 * anything that fails leaves every piece of work and the person where they were. The members are held first, so nobody
 * chosen can be removed, paused or change role meanwhile; the work is read again here, so what they were given after
 * the preview refuses the removal. Then the steps every removal takes: closed jobs lose their hiring owner, their
 * ChatGPT and Claude connections are revoked (AIV-P1-225) and Microsoft Teams disconnected (AIV-P1-198), each audited;
 * the removal's audit entry is the last write.
 * shortcut: work another request stores between that read and this commit is not seen (it has not committed); it keeps
 * the removed person's name until an admin gives it on. Hold the member row where work is made if that is ever met.
 */
export async function removeMember(ctx: WorkspaceContext, { userId, give }: RemovePersonInput): Promise<void> {
  const workspaces = getWorkspaces();
  // SAFETY: the owner and admins only, never the owner or oneself, before anything about the person is read.
  await workspaces.holdPerson(ctx, userId);
  const work = await openWorkOf(ctx, userId);
  const receiver = new Map(give.map((item) => [workKey(item), item.to]));
  // SAFETY: work nobody was chosen for refuses the removal, however the call was made.
  const left = work.filter((item) => !receiver.has(workKey(item)));
  if (left.length > 0)
    throw new RemovalRefused({ ok: false, error: 'left', left: left.map(({ kind, label }) => ({ kind, label })) });
  const mayHold = await workspaces.whoMayHold(ctx);
  const given = work.map((item) => ({ item, to: receiver.get(workKey(item)) as string }));
  // SAFETY: only an active member whose role and jobs allow it takes a piece of work, whatever the page offered.
  if (given.some(({ item, to }) => to === userId || item.not.includes(to) || !mayHold(to, item.kind, item.job)))
    throw new RemovalRefused({ ok: false, error: 'receiver' });
  for (const { item, to } of given)
    // Read for each: a job given above may already have brought the grant.
    await handOver(ctx, item, { from: userId, to }, await workspaces.whoMayInterview(ctx));

  // What is left in their name is closed: no scoring guide email goes to them, and an admin names the next owner.
  for (const job of await getJobs().listJobs(ctx))
    if (job.hiringOwnerUserId === userId) await getJobs().changeHiringOwner(ctx, job.id, null);
  // A grant is the person's, not the workspace's, so it goes even when they belong to another workspace: they connect
  // again from there. Their other workspaces cannot be read inside this one's transaction (ADR-005 point 4).
  const as = { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } } as const;
  for (const grantId of await getOAuth().revokeGrantsOf(userId, ctx))
    await getAudit().record(as, {
      action: 'connector.grant_revoked',
      subject: { type: 'member', id: userId },
      note: 'membership_ended',
      after: { grantId },
    });
  await getTeams().endTeamsConnection(ctx, userId, 'membership_ended');
  await workspaces.removeMember(ctx, userId);
}
