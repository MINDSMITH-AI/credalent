import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { ApprovalsContract, OperatorTeamContract } from '@credalent/ops';
import { createApprovals, createOperatorTeam } from '@credalent/ops/composition';
import { clock } from './clock';
import { getDb } from './db';
import { env } from './env';

let team: OperatorTeamContract | undefined;
/**
 * The operator team (AIV-P2-198, ADR-029): who is an operator and with which role. Its own file because both the
 * sign-in callback (auth.ts) and the policy (operator.ts, which imports auth.ts) read it.
 */
export const getOperatorTeam = (): OperatorTeamContract =>
  (team ??= createOperatorTeam(getDb(), createAudit(getDb()), {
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
