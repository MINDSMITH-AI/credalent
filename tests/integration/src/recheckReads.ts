import { contactableAsSystem, personRecordsAsSystem } from '@credalent/candidates/composition';
import { latestDecisionAsSystem, shareWaitsAsSystem } from '@credalent/decisions/composition';
import { readRequestAsSystem } from '@credalent/evidence/composition';
import { readApplicationStageAsSystem } from '@credalent/intake/composition';
import { readJobAsSystem } from '@credalent/jobs/composition';
import type { RecheckReads } from '@credalent/notifications/composition';
import { activeMemberAsSystem, canSeeJobAsSystem, accessRequestWaitsAsSystem } from '@credalent/workspaces/composition';

/** The send-time re-check's reads as the worker wires them (apps/backend/worker/src/main.ts, AIV-P2-075). */
export const recheckReads: RecheckReads = {
  requestCandidate: async (tx, workspaceId, requestId) =>
    (await readRequestAsSystem(tx, workspaceId, requestId))?.candidateId ?? null,
  decision: latestDecisionAsSystem,
  shareWaits: shareWaitsAsSystem,
  stage: async (tx, workspaceId, personId, jobId) =>
    (await readApplicationStageAsSystem(tx, workspaceId, personId, jobId))?.stage ?? null,
  member: async (tx, workspaceId, userId, jobId) => {
    if (!jobId) return activeMemberAsSystem(tx, workspaceId, userId);
    const job = await readJobAsSystem(tx, workspaceId, jobId);
    return !!job && canSeeJobAsSystem(tx, workspaceId, userId, { jobId, clientId: job.clientId });
  },
  person: contactableAsSystem,
  records: personRecordsAsSystem,
  supportAccessWaits: (tx, workspaceId, accessId, userId) =>
    accessRequestWaitsAsSystem(tx, workspaceId, accessId, userId, new Date('2026-11-21T09:12:00+04:00')),
  requestWaits: async (tx, workspaceId, requestId) =>
    (await readRequestAsSystem(tx, workspaceId, requestId))?.status === 'answered',
  requestAsks: async (tx, workspaceId, requestId) =>
    ['sent', 'opened'].includes((await readRequestAsSystem(tx, workspaceId, requestId))?.status ?? ''),
  jobStage: async (tx, workspaceId, jobId) => (await readJobAsSystem(tx, workspaceId, jobId))?.stage ?? null,
};
