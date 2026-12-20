import 'server-only';
import type { MatchingContract } from '@credalent/assessment';
import { createMatching } from '@credalent/assessment/composition';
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
