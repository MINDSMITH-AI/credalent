import 'server-only';
import { ForbiddenError } from '@credalent/workspaces';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getJobs } from '@/server/jobs';
import { clientName, getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { calibrationProgress } from '../domain/jobHeader.ts';
import { loadJobFacts } from './jobFacts.ts';
import { loadSwitcherJobs } from './loadSwitcher.ts';

const jobId = z.uuid();

/**
 * The job page header (AIV-P1-011). `missing` is 'notFound' for a job the workspace does not have (another
 * workspace's, or no such id), and 'forbidden' when a job-scoped member (hiring owner, interviewer) cannot see it:
 * row-level security hides an ungranted job, so neither says whether it exists. Null when the user has no workspace
 * yet (the recruiter layout shows that page instead).
 */
export async function loadJobHeader(id: string) {
  if (!jobId.safeParse(id).success) return { missing: 'notFound' as const };
  const result = await inActiveWorkspace(async (ctx) => {
    const header = await getJobs().getJobHeader(ctx, id);
    // The picker is the admin's alone (`job.change_owner`); their members are read here, in the same transaction.
    const members =
      header && ctx.role === 'admin'
        ? (await getWorkspaces().listMembers(ctx)).filter((m) => m.status === 'active' && m.role === 'hiring_owner')
        : null;
    // "Hiring owner: invited Huda Client, not yet accepted" (AIV-P1-280): the newest open invitation for this job's
    // hiring owner while it has none, for admins and recruiters, who invite.
    const [invited] =
      header && !header.job.hiringOwnerUserId && (ctx.role === 'admin' || ctx.role === 'recruiter')
        ? await getWorkspaces().listJobInvitations(ctx, id)
        : [];
    const jobScoped = ctx.role !== 'admin' && ctx.role !== 'recruiter';
    // A hire is recorded on a decided pack: the close confirm's default reason says so (AIV-P1-290). Only admins and
    // recruiters close a job, and a closed job offers reopen, so only an open job's admins and recruiters read it.
    // shortcut: reads each decided pack in full to learn whether a hire is recorded; add a hire flag to listPacks'
    // summary when the decisions contract next changes.
    const decided =
      header && !jobScoped && header.job.stage !== 'closed'
        ? (await getDecisions().listPacks(ctx, id)).filter((p) => p.status === 'decided')
        : [];
    const hired = (await Promise.all(decided.map((p) => getDecisions().getPack(ctx, p.id)))).some(
      (pack) => (pack?.hires.length ?? 0) > 0,
    );
    // Calibrate's step line (AIV-P2-071): interviewers may not read it (`calibration.view`), so theirs says "Optional".
    const calibration =
      header && ctx.role !== 'interviewer'
        ? await getAssessment()
            .calibrationSummary(ctx, id)
            .then((summary) => calibrationProgress(summary, ctx.userId))
            .catch((error: unknown) => {
              if (error instanceof ForbiddenError) return null;
              throw error;
            })
        : null;
    return {
      header,
      calibration,
      // "Client: Falcon Pay" on an agency's job (AIV-P1-165), for the members who may list clients.
      client: await clientName(ctx, header?.job.clientId ?? null),
      // The same facts as the Jobs list's (AIV-P1-283), in the same transaction.
      facts: header ? (await loadJobFacts(ctx, [header.job.id])).get(header.job.id) : undefined,
      hired,
      // shortcut: the list is read with the job on every job page, so a job added in another tab shows after a reload; fetch it
      // when the switcher opens if the extra read shows in the page's time.
      switcher: header ? await loadSwitcherJobs(ctx) : [],
      members,
      invited,
      jobScoped,
    };
  });
  if (!result) return null;
  const { header, calibration, client, facts, hired, switcher, members, invited, jobScoped } = result.value;
  if (!header || !facts) return { missing: jobScoped ? ('forbidden' as const) : ('notFound' as const) };
  const owner = header.job.hiringOwnerUserId && (await getIdentity().getUser(header.job.hiringOwnerUserId));
  // shortcut: one identity read per hiring-owner member, as the members screen does; batch it with identity.
  const options =
    members &&
    (await Promise.all(
      members.map(async (m) => {
        const user = await getIdentity().getUser(m.userId);
        return { userId: m.userId, name: m.title || user?.displayName || user?.email || '' };
      }),
    ));
  const ownerChange = options && { currentUserId: header.job.hiringOwnerUserId, options };
  return {
    header,
    calibration,
    client,
    facts,
    hired,
    switcher,
    ownerChange,
    hiringOwner: owner ? (owner.displayName ?? owner.email) : null,
    invitedOwner: invited
      ? { invitationId: invited.id, name: invited.name ?? invited.email, copyAgain: invited.channel === 'link' }
      : null,
    // Inviting emails the link where sending is on; off, the inviter copies it (AIV-P1-205).
    // Adding candidates is `candidate.create`: admins and recruiters; the action checks it again (AIV-P1-019).
    canImport: !jobScoped,
  };
}
