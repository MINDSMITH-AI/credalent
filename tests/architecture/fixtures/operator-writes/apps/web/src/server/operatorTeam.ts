// Fixture: one of the two files that may build the team's contracts.
declare const createOperatorTeam: (db: unknown) => unknown;
export const team = createOperatorTeam(null);
// And the approvals contract: built here, which is allowed.
declare const createApprovals: (db: unknown) => unknown;
export const approvals = createApprovals(null);
export const getApprovals = () => approvals;
