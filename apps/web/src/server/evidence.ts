import 'server-only';
import { createSearchIndex } from '@credalent/ai/search';
import { createAudit } from '@credalent/audit/composition';
import { readPersonAsSystem, workspaceNamesAsSystem } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { EvidenceContract } from '@credalent/evidence';
import {
  createEvidence,
  readInspectedItemIdsAsSystem,
  readItemIdsButNotesAsSystem,
} from '@credalent/evidence/composition';
import { createStepsCleanFileReader } from '@credalent/files/composition';
import { createCandidateJobResolver, createPeopleInReach } from '@credalent/intake/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { aiOrUnavailable } from './ai';
import { getDb } from './db';
import { env } from './env';
import { blobStore } from './files';
import { getApprovedRubricReads, getJobs } from './jobs';
import { getWorkspaces } from './workspace';

let evidence: EvidenceContract | undefined;
/** The app's one evidence module instance (AIV-P1-033 reads a candidate's evidence to cite); every call takes the request context. */
export const getEvidence = (): EvidenceContract =>
  (evidence ??= createEvidence(
    getWorkspaces(),
    createAudit(getDb()),
    undefined,
    createCandidateJobResolver(getJobs()),
    // Drafting an evidence request's message (AIV-P1-038) and an invitation (AIV-P2-157), lazy: an app with no AI shows the template.
    { ai: aiOrUnavailable('evidence.draftRequest'), readPerson: readPersonAsSystem },
    // Evidence by meaning in the top-bar search (AIV-P1-162), lazy: with no AI its Evidence group says it is unavailable.
    {
      searchSimilar: createSearchIndex({ db: getDb(), ai: aiOrUnavailable('search.embed'), now: () => new Date() })
        .searchSimilar,
      names: workspaceNamesAsSystem,
    },
    // Competency asks name a competency of the job's approved rubric, in its own words (AIV-P1-455, AIV-P1-466).
    getApprovedRubricReads().approvedRubric,
    // A recruiter in a group reaches a candidate's evidence only through the jobs they see (ADR-029 point 11).
    createPeopleInReach(getWorkspaces()),
    {
      // A CV's links are counted before a re-read (AIV-P1-703): the file's row in its own transaction, then the Blob read.
      readFile: async (workspaceId, fileId) => {
        const blobs = blobStore();
        return blobs
          ? createStepsCleanFileReader(blobs)((work) => withWorkspace(getDb(), workspaceId, work), workspaceId, fileId)
          : 'rejected';
      },
      stuckMs: env().CV_PARSE_STUCK_MINUTES * 60_000,
    },
  ));

/**
 * Which evidence items are more than the candidate's word, unauthorised: only for items cited by a record the caller has
 * already authorised, such as a decision pack's summaries after `getPack` (AIV-P1-306).
 */
export const readInspectedItemIds = (ctx: WorkspaceContext, itemIds: readonly string[]) =>
  readInspectedItemIdsAsSystem(ctx.tx, ctx.workspaceId, itemIds);

/** Which of these items are held and not an interviewer's note (AIV-P1-785); unauthorised, as `readInspectedItemIds`. */
export const readItemIdsButNotes = (ctx: Pick<WorkspaceContext, 'tx' | 'workspaceId'>, itemIds: readonly string[]) =>
  readItemIdsButNotesAsSystem(ctx.tx, ctx.workspaceId, itemIds);
