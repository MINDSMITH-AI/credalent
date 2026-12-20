import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { displayNamesInWorkspace } from '@credalent/candidates/composition';
import type { IntakeContract } from '@credalent/intake';
import { getMatching } from './matching';
import { createIntake } from '@credalent/intake/composition';
import { getCandidates } from './people';
import { getDb } from './db';
import { getDecisions } from './decisions';
import { getEvidence } from './evidence';
import { getInterviews } from './interviews';
import { invitee } from './invitations';
import { getJobs } from './jobs';
import { getWorkspaces } from './workspace';

let intake: IntakeContract | undefined;
/** The app's one intake module instance; every call takes the request context from `inActiveWorkspace`. */
export const getIntake = (): IntakeContract =>
  (intake ??= createIntake(
    getWorkspaces(),
    getCandidates(),
    getJobs(),
    displayNamesInWorkspace,
    createAudit(getDb()),
    () => new Date(),
    // Choosing for interview (AIV-P1-114). Each call authorises the member itself; called lazily, so the modules build
    // in any order.
    { createInterview: (ctx, input) => getInterviews().createInterview(ctx, input) },
    // Removing from a job (AIV-P1-465): anyone in a pack stays, and an open evidence request closes with the removal.
    {
      packedCandidates: async (ctx, jobId) =>
        new Set((await getDecisions().listPacks(ctx, jobId)).flatMap((pack) => pack.candidateIds)),
      closeOpenRequest: async (ctx, candidateId, jobId) => {
        const request = await getEvidence().getOpenRequest(ctx, candidateId, jobId);
        if (request) await getEvidence().closeRequest(ctx, request.id);
        return request !== null;
      },
    },
    // Adding existing people to a job (AIV-P2-156): who can still be added.
    { eligiblePeople: async (ctx, jobId) => (await getMatching().listEligible(ctx, jobId)).eligible },
    invitee,
  ));
