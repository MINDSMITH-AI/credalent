// The worker may build the team to read who is on it (AIV-P2-231), and nothing more.
const team = createOperatorTeam(db, audit, ports);
export const people = () => team.inForce();
export const drop = () => team.remove({ actorId, operatorId });
