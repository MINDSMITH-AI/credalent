import 'server-only';
import type { MyApplication } from '@credalent/candidate-accounts';
import { findMyRequest, listMyApplications, type MyApplicationsPorts } from '@credalent/candidate-accounts/composition';
import { survivingPersonAsSystem } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { PortalKey } from '@credalent/evidence';
import { readApplicationStageAsSystem } from '@credalent/intake/composition';
import { readInterviewStatesAsSystem } from '@credalent/interviews/composition';
import { readListingAsSystem } from '@credalent/jobs/composition';
import { getCandidateAccounts } from './candidateAccounts';
import { getDb } from './db';
import { getPortal } from './portal';

const ports = (): MyApplicationsPorts => ({
  accounts: getCandidateAccounts(),
  inWorkspace: (workspaceId, work) => withWorkspace(getDb(), workspaceId, work),
  survivingPerson: survivingPersonAsSystem,
  application: readApplicationStageAsSystem,
  interviews: (tx, workspaceId, application) => readInterviewStatesAsSystem(tx, workspaceId, application, new Date()),
  request: (...args) => getPortal().requestFor(...args),
  listing: readListingAsSystem,
});

/** The signed-in candidate's own applications (AIV-P3-012); `userId` comes from the candidate session only. */
export const getMyApplications = (userId: string): Promise<MyApplication[]> => listMyApplications(ports(), userId);

/** The portal's key for one of the candidate's own requests (AIV-P3-013), or null for any other id. */
export const getMyRequest = (userId: string, requestId: string): Promise<PortalKey | null> =>
  findMyRequest(ports(), userId, requestId);
