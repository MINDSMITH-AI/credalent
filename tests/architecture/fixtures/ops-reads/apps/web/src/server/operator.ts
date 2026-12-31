// Not console code by path: the composition root that wires the console's reads holds the pool.
import { createWorkspaceDirectory } from '@credalent/workspaces/composition';
import { getDb } from './db';

export const reads = () => createWorkspaceDirectory(getDb());
import '@credalent/candidates';
// The deletion request queue alone is allowed; anything imported beside it is not.
import { createDeletionQueue, type DeletionQueue } from '@credalent/candidates/composition';
import { createDeletionQueue as queue, createCandidates } from '@credalent/candidates/composition';
// AIV-P5-023: the evidence module's work counts alone are allowed; anything imported beside them is not.
import { createEvidenceBacklog } from '@credalent/evidence/composition';
// AIV-P2-252: the mapping runs' named import passes too, alone or beside the work counts.
import { createEvidenceBacklog, createMappingRunReads } from '@credalent/evidence/composition';
import { createEvidenceBacklog as counts, createEvidence } from '@credalent/evidence/composition';
