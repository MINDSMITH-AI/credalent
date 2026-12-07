import type { MyApplication } from '@credalent/candidate-accounts';
import { listMyApplications } from '@credalent/candidate-accounts/composition';
import { survivingPersonAsSystem } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db/with-workspace';
import { requestWaitingAsSystem } from '@credalent/evidence/composition';
import { readApplicationStageAsSystem } from '@credalent/intake/composition';
import { readInterviewStatesAsSystem } from '@credalent/interviews/composition';
import { readListingAsSystem } from '@credalent/jobs/composition';
import { getCandidateAccounts } from './candidateAccounts';
import { getDb } from './db';

/** The signed-in candidate's own applications (AIV-P3-012); `userId` comes from the candidate session only. */
export function getMyApplications(userId: string): Promise<MyApplication[]> {
  const now = new Date();
  return listMyApplications(
    {
      accounts: getCandidateAccounts(),
      inWorkspace: (workspaceId, work) => withWorkspace(getDb(), workspaceId, work),
      survivingPerson: survivingPersonAsSystem,
      application: readApplicationStageAsSystem,
      interviews: (tx, workspaceId, applicationId) => readInterviewStatesAsSystem(tx, workspaceId, applicationId, now),
      requestWaiting: (tx, workspaceId, candidateId, jobId) =>
        requestWaitingAsSystem(tx, workspaceId, candidateId, jobId, now),
      listing: readListingAsSystem,
    },
    userId,
  );
}
