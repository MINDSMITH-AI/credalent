import { readPersonAsSystem } from '@credalent/candidates/composition';
import { candidateIdentifiersAsSystem } from '@credalent/evidence/composition';

// A candidate's identifiers, read only to remove them from sources before a model sees them (ADR-006 point 7).
export const identifiersOf = async (
  tx: Parameters<typeof readPersonAsSystem>[0],
  workspaceId: string,
  candidateId: string,
) => (await candidateIdentifiersAsSystem(readPersonAsSystem, tx, workspaceId, candidateId)) ?? null;
