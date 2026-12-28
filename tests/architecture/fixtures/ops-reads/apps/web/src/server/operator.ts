// Not console code by path: the composition root that wires the console's reads holds the pool.
import { createWorkspaceDirectory } from '@credalent/workspaces/composition';
import { getDb } from './db';

export const reads = () => createWorkspaceDirectory(getDb());
import '@credalent/candidates';
// The deletion request queue alone is allowed; anything imported beside it is not.
import { createDeletionQueue, type DeletionQueue } from '@credalent/candidates/composition';
import { createDeletionQueue as queue, createCandidates } from '@credalent/candidates/composition';
