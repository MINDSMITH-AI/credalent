import { getWorkspaces } from '@/server/workspace';
import { teamGate } from '../members/teamGate.ts';

// Groups are the owner's and admins', and a leader's own (AIV-P2-216): a recruiter who leads nothing, a hiring owner and
// an interviewer get the 403 here, above the loading state.
export default teamGate((ctx) => getWorkspaces().listGroups(ctx));
