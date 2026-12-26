// The only public surface of @credalent/ops (ADR-002, ADR-012 point 9). No ranking module may import it (AGENTS.md 1.8).
import type { AddOperatorInput, ChangeOperatorInput, RemoveOperatorInput } from '../application/operators.ts';
import type { businessUseCases } from '../application/business.ts';
import type { SetApprovalRequiredInput } from '../application/settings.ts';
import type { OperatorAction, OperatorRole } from '../domain/permissions.ts';

export { OpsError } from '../domain/settings.ts';
export type { OpsErrorCode } from '../domain/settings.ts';
export type { SetApprovalRequiredInput } from '../application/settings.ts';
export { OperatorError } from '../domain/operators.ts';
export type { OperatorErrorCode } from '../domain/operators.ts';
export {
  needsSecondPerson,
  OPERATOR_ACTIONS,
  OPERATOR_PERMISSIONS,
  OPERATOR_ROLES,
  operatorMay,
} from '../domain/permissions.ts';
export type { OperatorAction, OperatorRole } from '../domain/permissions.ts';
export type { AddOperatorInput, ChangeOperatorInput, RemoveOperatorInput } from '../application/operators.ts';

export {
  AUDIENCES,
  BusinessError,
  COST_KEYS,
  DIRECT_COSTS,
  monthFieldsSchema,
  monthSchema,
  SOURCES,
} from '../domain/business.ts';
export type {
  Audience,
  BusinessErrorCode,
  BusinessMonth,
  CostKey,
  MonthFields,
  Source,
  VisitCount,
} from '../domain/business.ts';
export { gulfDay, gulfMonth } from '../application/business.ts';
export type { SaveMonthInput, SetDecisionInput } from '../application/business.ts';

/**
 * The business dashboard's own records (AIV-P2-222). `saveMonth` and `setDecisionOn` are for operators whose role allows
 * them: callers check the platformOperator policy first. Both are audited last; the entry names the month, never an amount.
 * Throw `BusinessError`.
 */
export type BusinessRecordsContract = ReturnType<typeof businessUseCases>;

/** Platform settings (AIV-P2-039). Changes are for operators only: callers check the platformOperator policy first. */
export interface OpsSettingsContract {
  /** Whether a new sign-up's workspace waits for approval; on until an operator turns it off. */
  approvalRequired(): Promise<boolean>;
  /**
   * Turns the approval switch on or off with the operator's reason, audited last in the platform log
   * (`ops.approval_mode_changed`, before and after) in the same transaction. Approves or rejects nothing on its own.
   * Throws `OpsError` (`reason_required`, `unchanged`).
   */
  setApprovalRequired(input: SetApprovalRequiredInput): Promise<void>;
}

/**
 * The operator team (AIV-P2-198, ADR-029): who is an operator and with which role. Changes are for operators whose role
 * allows them: callers check the platformOperator policy first.
 */
export interface OperatorTeamContract {
  /**
   * The role the verified, lower-case email holds now, or null: not on the team, paused, past their last day, or no
   * valid PLATFORM_OPERATOR_EMAILS (then nobody is an operator). An email in that list is always an Owner. Read on
   * every request, never cached.
   */
  roleOf(email: string): Promise<OperatorRole | null>;
  /** The emails of everyone on the team now whose role may do the action, by the same rules as `roleOf`. */
  emailsWhoMay(action: OperatorAction): Promise<string[]>;
  /**
   * A sign-in of this email: records the identity user id and, when one was proven, the second factor's time on their
   * row, and gives a configured Owner their row. Answers whether they are an operator now. Audits nothing.
   */
  signedIn(input: { email: string; userId: string; mfaAt: Date | null }): Promise<boolean>;
  /** Adds a person, audited `operator.added` last. Throws `OperatorError` (`already_on_team`, `owner_no_last_day`). */
  add(input: AddOperatorInput): Promise<string>;
  /**
   * Changes a person's role, pause or last day under a row lock, audited `operator.changed` last with the values before
   * and after. Throws `OperatorError` (`not_found`, `configured_owner`, `unchanged`, `owner_no_last_day`, `two_owners`).
   */
  change(input: ChangeOperatorInput): Promise<void>;
  /** Removes a person, audited `operator.removed` last. Throws `OperatorError` (`not_found`, `configured_owner`, `two_owners`). */
  remove(input: RemoveOperatorInput): Promise<void>;
}
