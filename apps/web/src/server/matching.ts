import 'server-only';
import type { MatchingContract, MatchRunContract } from '@credalent/assessment';
import { createMatching, createMatchRuns } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createMatchEvidence } from '@credalent/evidence/composition';
import { createApplicationReads } from '@credalent/intake/composition';
import { createApprovedRubricReads, readJobAsSystem } from '@credalent/jobs/composition';
import { getDb } from './db';
import { getDecisions } from './decisions';
import { getEvidence } from './evidence';
import { getIntake } from './intake';
import { getJobs } from './jobs';
import { getCandidates } from './people';
import { getWorkspaces } from './workspace';

let matching: MatchingContract | undefined;
/** The app's one eligibility read (AIV-P2-155), built when first called, so it and intake may refer to each other. */
export const getMatching = (): MatchingContract =>
  (matching ??= createMatching(getWorkspaces(), {
    jobs: getJobs(),
    evidence: getEvidence(),
    candidates: getCandidates(),
    intake: getIntake(),
    decisions: getDecisions(),
  }));

let matchRuns: MatchRunContract | undefined;
/** The app's one match run use case (AIV-P2-021): the web starts and reads; the worker does the checking. */
export const getMatchRuns = (): MatchRunContract =>
  (matchRuns ??= createMatchRuns(getWorkspaces(), createAudit(getDb()), {
    matching: getMatching(),
    jobs: getJobs(),
    evidence: createMatchEvidence(),
    approvedRubric: createApprovedRubricReads().approvedRubric,
    jobOpen: async (tx, workspaceId, jobId) => (await readJobAsSystem(tx, workspaceId, jobId))?.stage !== 'closed',
    candidatesForJobs: createApplicationReads().candidatesForJobs,
  }));
