// Fixture: the approvals contract built outside server/operatorTeam.ts and the worker.
declare const createApprovals: (db: unknown) => unknown;
export const approvals = createApprovals(null);
