// Builds the ops module for an app (ADR-002: only apps import this).
import type { AuditContract } from '@credalent/audit';
import type { Db } from '@credalent/db/client';
import { approvalUseCases } from './application/approvals.ts';
import { bellUseCases } from './application/bell.ts';
import { businessUseCases } from './application/business.ts';
import { modelChangeUseCases } from './application/modelChanges.ts';
import { operatorUseCases, type OperatorPorts } from './application/operators.ts';
import { roleRequestUseCases } from './application/roleRequests.ts';
import { settingsUseCases } from './application/settings.ts';
import { teamUseCases } from './application/team.ts';
import type {
  ApprovalsContract,
  BellSettingsContract,
  BusinessRecordsContract,
  ModelChangesContract,
  OperatorTeamContract,
  OpsSettingsContract,
  RoleRequestsContract,
  TeamConsoleContract,
} from './contracts/index.ts';
import {
  exampleOpsStore,
  type ExampleMonth,
  type ExampleOperator,
  type ExampleVisitDay,
} from './infrastructure/exampleSeed.ts';
import {
  approvalStore,
  bellStore,
  businessStore,
  modelChangeStore,
  operatorStore,
  roleRequestStore,
  settingsStore,
} from './infrastructure/repository.ts';

/** The business seed's example rows (AIV-P2-225): each call is one transaction. Used by `tools/seed` only. */
export function exampleOpsRecords(db: Pick<Db, 'transaction'>, audit: Pick<AuditContract, 'recordPlatform'>) {
  const run = <T>(work: (store: ReturnType<typeof exampleOpsStore>) => Promise<T>) =>
    db.transaction((tx) => work(exampleOpsStore(tx, audit)));
  return {
    lastVisitDay: () => run((s) => s.lastVisitDay()),
    /** All or nothing, so `lastVisitDay` never sees half a history. */
    visits: (days: readonly ExampleVisitDay[]) => run((s) => s.visits(days)),
    months: (months: readonly ExampleMonth[]) => run((s) => s.months(months)),
    teamMember: (member: ExampleOperator) => run((s) => s.teamMember(member)),
  };
}

/** The platform settings on the app's pool: a platform table, not workspace-owned, so no workspace scope. */
export function createOpsSettings(db: Db, audit: Pick<AuditContract, 'recordPlatform'>): OpsSettingsContract {
  return settingsUseCases({ inTransaction: (work) => db.transaction((tx) => work(settingsStore(tx, audit))) });
}

/** The website's role requests on the app's pool (AIV-P5-016): a platform table, so no workspace scope. */
export const createRoleRequests = (
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date,
): RoleRequestsContract =>
  roleRequestUseCases({ now, inTransaction: (work) => db.transaction((tx) => work(roleRequestStore(tx, audit))) });

/** The scoring model change log on the app's pool (AIV-P5-073): a platform table, so no workspace scope. */
export const createModelChanges = (
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date,
): ModelChangesContract =>
  modelChangeUseCases({ now, inTransaction: (work) => db.transaction((tx) => work(modelChangeStore(tx, audit))) });

/** The operator team on the app's pool (AIV-P2-198): a platform table, so no workspace scope. */
export function createOperatorTeam(
  // A transaction works too: a check made inside one takes no second connection.
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
  ports: Pick<OperatorPorts, 'configuredOwners' | 'now'>,
): OperatorTeamContract {
  const { within: _, ...team } = operatorUseCases({
    ...ports,
    inTransaction: (work) => db.transaction((tx) => work(operatorStore(tx, audit))),
  });
  return team;
}

/** Who is on the team now, for the worker's emails (AIV-P2-231): the one team read an app outside the console may make. */
export const operatorsInForce = (...team: Parameters<typeof createOperatorTeam>) =>
  createOperatorTeam(...team).inForce();

/**
 * What the console does to the team (AIV-P2-202, AIV-P2-203): invitations, role changes, pauses, removals, sign-outs,
 * each checked against the team rules for the person who acts. `handOver` moves a removed person's open work.
 */
export function createTeamConsole(
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
  ports: Pick<OperatorPorts, 'configuredOwners' | 'now' | 'handOver'>,
): TeamConsoleContract {
  return teamUseCases({
    ...ports,
    inTransaction: (work) => db.transaction((tx) => work(operatorStore(tx, audit))),
  });
}

/** Each operator's own bell on the app's pool (AIV-P2-230): a platform table, so no workspace scope. */
export const createBellSettings = (
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
): BellSettingsContract =>
  bellUseCases({ inTransaction: (work) => db.transaction((tx) => work(bellStore(tx, audit))) });

/** The bell's reading of its sources, and the worker's emails about them (AIV-P2-230, AIV-P2-231). */
export { bellEmailSweep, readBell } from './application/bell.ts';

/** The business dashboard's own records on the app's pool (AIV-P2-222): platform tables, so no workspace scope. */
export function createBusinessRecords(
  db: Pick<Db, 'transaction'>,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date,
): BusinessRecordsContract {
  return businessUseCases({ now, inTransaction: (work) => db.transaction((tx) => work(businessStore(tx, audit))) });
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
