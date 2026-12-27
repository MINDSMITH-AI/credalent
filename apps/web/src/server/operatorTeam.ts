import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { Tx } from '@credalent/db/client';
import type { ApprovalsContract, OperatorTeamContract, TeamConsoleContract } from '@credalent/ops';
import { createApprovals, createOperatorTeam, createTeamConsole } from '@credalent/ops/composition';
import { clock } from './clock';
import { getDb } from './db';
import { env } from './env';

/** The team's reads and the sign-in write. Its unchecked writes (`add`, `change`, `remove`) are the seed's, never the app's. */
type TeamReads = Pick<OperatorTeamContract, 'roleOf' | 'emailsWhoMay' | 'signedIn' | 'list'>;

let team: TeamReads | undefined;
/**
 * The operator team (AIV-P2-198, ADR-029): who is an operator and with which role. Its own file because both the
 * sign-in callback (auth.ts) and the policy (operator.ts, which imports auth.ts) read it.
 */
export const getOperatorTeam = (): TeamReads =>
  (team ??= createOperatorTeam(getDb(), createAudit(getDb()), {
    configuredOwners: () => env().platformOperators,
    now: clock,
  }));

/**
 * The team's role read on a transaction the caller holds (support access, AIV-P2-061: a second pooled connection there
 * can deadlock a busy pool). Reads only: the app builds the team's contracts in this file and server/operator.ts alone
 * (architecture rule `operator-team-built-in-server`).
 */
export const operatorRoleOn = (tx: Tx, email: string) =>
  createOperatorTeam(tx, createAudit(getDb()), { configuredOwners: () => env().platformOperators, now: clock }).roleOf(
    email,
  );

let invitations: Pick<TeamConsoleContract, 'findInvitation' | 'acceptInvitation'> | undefined;
/**
 * An invitation link's two uses by the invited person, who is not an operator yet (AIV-P2-202): reading it and
 * accepting it. Everything else the console does to the team is built in operator.ts, behind platformOperator().
 */
export const getTeamInvitations = (): Pick<TeamConsoleContract, 'findInvitation' | 'acceptInvitation'> =>
  (invitations ??= createTeamConsole(getDb(), createAudit(getDb()), {
    configuredOwners: () => env().platformOperators,
    now: clock,
  }));

let approvals: ApprovalsContract | undefined;
/** A second person's OK (AIV-P2-200, ADR-029 point 8), on the same configured Owners and clock as the team. */
export const getApprovals = (): ApprovalsContract =>
  (approvals ??= createApprovals(getDb(), createAudit(getDb()), {
    configuredOwners: () => env().platformOperators,
    now: clock,
  }));
