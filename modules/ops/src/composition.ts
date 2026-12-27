// Builds the ops module for an app (ADR-002: only apps import this).
import type { AuditContract } from '@credalent/audit';
import type { Db } from '@credalent/db/client';
import { approvalUseCases } from './application/approvals.ts';
import { operatorUseCases, type OperatorPorts } from './application/operators.ts';
import { settingsUseCases } from './application/settings.ts';
import type { ApprovalsContract, OperatorTeamContract, OpsSettingsContract } from './contracts/index.ts';
import { approvalStore, operatorStore, settingsStore } from './infrastructure/repository.ts';

/** The platform settings on the app's pool: a platform table, not workspace-owned, so no workspace scope. */
export function createOpsSettings(db: Db, audit: Pick<AuditContract, 'recordPlatform'>): OpsSettingsContract {
  return settingsUseCases({ inTransaction: (work) => db.transaction((tx) => work(settingsStore(tx, audit))) });
}

/** The operator team on the app's pool (AIV-P2-198): a platform table, so no workspace scope. */
export function createOperatorTeam(
  // A transaction works too: a check made inside one takes no second connection.
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
  ports: Pick<OperatorPorts, 'configuredOwners' | 'now'>,
): OperatorTeamContract {
  return operatorUseCases({
    ...ports,
    inTransaction: (work) => db.transaction((tx) => work(operatorStore(tx, audit))),
  });
}

/** A second person's OK (AIV-P2-200) on the app's pool; `agree` runs on the transaction of the change it allows. */
export function createApprovals(
  db: Db,
  audit: Pick<AuditContract, 'recordPlatform'>,
  ports: Pick<OperatorPorts, 'configuredOwners' | 'now'>,
): ApprovalsContract {
  const { agree, ...cases } = approvalUseCases({
    ...ports,
    inTransaction: (work) => db.transaction((tx) => work(approvalStore(tx, audit))),
  });
  return { ...cases, agree: (tx, input) => agree(approvalStore(tx, audit), input) };
}
