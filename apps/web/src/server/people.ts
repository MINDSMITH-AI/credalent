import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import {
  confirmDeletion,
  createCandidates,
  openDeletionConfirmation,
  survivorsAsSystem,
} from '@credalent/candidates/composition';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import { applicationRecords, createCandidateJobResolver, createPeopleInReach } from '@credalent/intake/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { workspaceNameAsSystem } from '@credalent/workspaces/composition';
import { getDb } from './db';
import { getDecisions } from './decisions';
import { getEvidence } from './evidence';
import { getIntake } from './intake';
import { getInterviews } from './interviews';
import { getJobs } from './jobs';
import { getNotifications } from './notifications';
import { getAudit } from './operator';
import { getWorkspaces } from './workspace';

let candidates: CandidatesContract | undefined;
/**
 * The app's one candidates module instance, with duplicate merge wired (AIV-P1-018): applications and evidence move by
 * intake's and evidence's own calls; team notes are authorised against the candidate's application (AIV-P1-208); archiving
 * reads each module's live process through its contract, as the member (AIV-P2-140). Every call takes the request context
 * from `inActiveWorkspace`.
 */
export const getCandidates = (): CandidatesContract =>
  (candidates ??= createCandidates(getWorkspaces(), undefined, {
    audit: createAudit(getDb()),
    applications: applicationRecords,
    evidence: createEvidenceRecords(),
    candidateJob: createCandidateJobResolver(getJobs()),
    // A recruiter in a group reaches a person only through the jobs they see (ADR-029 point 11).
    peopleInReach: createPeopleInReach(getWorkspaces()),
    liveProcess: {
      applications: (ctx, personIds) => getIntake().listApplicationsOfPeople(ctx, personIds),
      jobs: async (ctx) =>
        (await getJobs().listJobs(ctx)).map((j) => ({ id: j.id, title: j.title, closed: j.stage === 'closed' })),
      ongoingInterviews: (ctx) => getInterviews().listInterviews(ctx, 'ongoing'),
      undecidedInPacks: async (ctx, jobId) =>
        (await getDecisions().listPacks(ctx, jobId)).filter((p) => p.status === 'ready').flatMap((p) => p.candidateIds),
      openRequests: async (ctx, jobId) => (await getEvidence().listOpenRequests(ctx, jobId)).map((r) => r.candidateId),
    },
  }));

/** Who each merged-away record is now (AIV-P1-799); unauthorised: only for ids of a record already authorised. */
export const survivorsOf = (ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>, personIds: readonly string[]) =>
  survivorsAsSystem(ctx.tx, ctx.workspaceId, personIds);

/**
 * Opening a verified delete-data link (AIV-P1-408), in the link's workspace under row-level security: emails a one-time
 * code to the candidate's address on file, never shown on the page, queued in the same transaction as the code it
 * carries. `unavailable` where no email can be sent (OUTBOUND off) or no address is on file: nothing is stored then.
 */
export async function openCandidateDeletion(
  workspaceId: string,
  candidateId: string,
): Promise<'sent' | 'locked' | 'already' | 'unavailable'> {
  const outbound = getNotifications();
  // shortcut: where sending is off (the pilot) the candidate is told to reply to the recruiter's email; give the page
  // its own path when the pilot asks for one or turns OUTBOUND on.
  if (!outbound) return 'unavailable';
  return withWorkspace(getDb(), workspaceId, async (tx) => {
    const opened = await openDeletionConfirmation(tx, workspaceId, candidateId, new Date());
    if (opened.status === 'unknown') return 'unavailable';
    if (opened.status === 'pending') return 'sent';
    if (opened.status !== 'issued') return opened.status;
    const workspace = (await workspaceNameAsSystem(tx, workspaceId)) ?? 'Credalent';
    await outbound.notifications.queueEmail(
      { tx, workspaceId },
      {
        template: 'deletion-code',
        to: opened.to,
        // The candidate's own opening of the link is the only action behind this email.
        causedBy: uuidv7(),
        sender: { name: workspace, shortName: workspace, email: null, workspace },
        data: { code: opened.code },
      },
    );
    return 'sent';
  });
}

/**
 * The code from that email (AIV-P1-408): the right one records the candidate's deletion request once, in the link's
 * workspace, audited as the candidate; a wrong one is counted. The caller has verified the link's signature.
 */
export const confirmCandidateDeletion = (workspaceId: string, candidateId: string, code: string) =>
  withWorkspace(getDb(), workspaceId, (tx) =>
    confirmDeletion(tx, workspaceId, candidateId, code, getAudit(), new Date()),
  );
