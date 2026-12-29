// The erasure participants (AIV-P1-406, ADR-002): every module that holds a person's data, in the order they run.
// `files` is first: intake and evidence run after it, as their rows name its files. A module with a person or candidate
// column registers here or is exempted, with its reason, in tests/architecture/src/erasure.test.ts.
import type { AuditContract } from '@credalent/audit';
import { personErasure as assessment } from '@credalent/assessment/composition';
import { personErasure as audit } from '@credalent/audit/composition';
import { createErasureHandlers, personErasure as candidates } from '@credalent/candidates/composition';
import { personErasure as decisions } from '@credalent/decisions/composition';
import { personErasure as evidence, personFileIds as evidenceFiles } from '@credalent/evidence/composition';
import { createFilesErasure, type BlobStore } from '@credalent/files/composition';
import { personErasure as intake, personFileIds as intakeFiles } from '@credalent/intake/composition';
import { personErasure as interviews } from '@credalent/interviews/composition';
import { personErasure as notifications } from '@credalent/notifications/composition';
import { personErasure as support } from '@credalent/support/composition';
import { personErasure as workspaces } from '@credalent/workspaces/composition';

export const erasureParticipants = (blobs: Pick<BlobStore, 'delete'> | undefined) => [
  createFilesErasure({
    blobs,
    fileIdsOf: async (tx, workspaceId, personId) => [
      ...(await intakeFiles(tx, workspaceId, personId)),
      ...(await evidenceFiles(tx, workspaceId, personId)),
    ],
  }),
  intake,
  evidence,
  assessment,
  interviews,
  decisions,
  notifications,
  support,
  workspaces,
  audit,
  candidates,
];

/** The handlers of `PersonErasureRequested.v1`, one per participant. */
export const createPersonErasureHandlers = (config: {
  blobs: Pick<BlobStore, 'delete'> | undefined;
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
  now: () => Date;
}) => createErasureHandlers({ participants: erasureParticipants(config.blobs), audit: config.audit, now: config.now });
