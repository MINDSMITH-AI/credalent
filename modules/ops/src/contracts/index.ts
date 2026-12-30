// The only public surface of @credalent/ops (ADR-002, ADR-012 point 9). No ranking module may import it (AGENTS.md 1.8).
import type { Tx } from '@credalent/db/client';
import type { AgreeInput, AskInput, RefuseInput, WithdrawInput } from '../application/approvals.ts';
import type { ApprovalRequest } from '../domain/approvals.ts';
import type {
  AddOperatorInput,
  ChangeOperatorInput,
  RemoveOperatorInput,
  TeamMember,
} from '../application/operators.ts';
import type { bellUseCases } from '../application/bell.ts';
import type { businessUseCases } from '../application/business.ts';
import type { modelChangeUseCases } from '../application/modelChanges.ts';
import type { roleRequestUseCases } from '../application/roleRequests.ts';
import type { SetAlertLinesInput, SetApprovalRequiredInput } from '../application/settings.ts';
import type { AlertLines } from '../domain/settings.ts';
import type { teamUseCases } from '../application/team.ts';
import type { OperatorAction, OperatorRole } from '../domain/permissions.ts';

export { MODEL_REASON_MIN, MODEL_SENTENCE_MAX, MODEL_VERSION_FORM, ModelChangeError } from '../domain/modelChanges.ts';
export type { ModelChange, ModelChangeRefusal, NewModelChange } from '../domain/modelChanges.ts';
export {
  DECLINE_NOTE_MIN,
  ROLE_REQUEST_RETENTION_DAYS,
  ROLE_REQUEST_STATUSES,
  RoleRequestError,
} from '../domain/roleRequests.ts';
export type { NewRoleRequest, RoleRequestRecord, RoleRequestStatus } from '../domain/roleRequests.ts';
export { OpsError } from '../domain/settings.ts';
export type { OpsErrorCode } from '../domain/settings.ts';
export type { SetAlertLinesInput, SetApprovalRequiredInput } from '../application/settings.ts';
export { alertLinesSchema } from '../domain/settings.ts';
export type { AlertLineChanges, AlertLines } from '../domain/settings.ts';
export { ApprovalError } from '../domain/approvals.ts';
export type { ApprovalErrorCode, ApprovalRequest } from '../domain/approvals.ts';
export type { AgreeInput, AskInput, RefuseInput, WithdrawInput } from '../application/approvals.ts';
export { OperatorError, operatorEmailsOf } from '../domain/operators.ts';
export type { OperatorErrorCode } from '../domain/operators.ts';
export {
  needsSecondPerson,
  OPERATOR_ACTIONS,
  OPERATOR_PERMISSIONS,
  OPERATOR_ROLES,
  operatorMay,
} from '../domain/permissions.ts';
export type { OperatorAction, OperatorRole } from '../domain/permissions.ts';
export type {
  AddOperatorInput,
  ChangeOperatorInput,
  RemoveOperatorInput,
  TeamMember,
} from '../application/operators.ts';
export type { InviteInput, Invited, TeamOptions, TeamPerson } from '../application/team.ts';
export { INVITATION_DAYS } from '../domain/invitations.ts';
export type { OperatorInvitation } from '../domain/invitations.ts';
export { resendNeedsAsking, TEAM_ACTIONS, TEAM_REFUSALS, teamRule } from '../domain/teamRules.ts';
export type { TeamAction, TeamActor, TeamRefusal, TeamRuling, TeamTarget } from '../domain/teamRules.ts';

/**
 * What the console does to the operator team (AIV-P2-202, AIV-P2-203): invitations by email, a role change, a pause, a
 * removal with its hand-over, a sign-out. Each use case reads the acting person's role from their own row and asks the
 * team rules (`teamRule`) before it writes, runs a second person's agreement where the rules need one, and audits last.
 * Callers check the platformOperator policy first; the use cases refuse (`OperatorError`) whatever the caller checked.
 */
export type TeamConsoleContract = ReturnType<typeof teamUseCases>;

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
export { gulfDay } from '@credalent/i18n/gulf-day';
export { gulfMonth } from '../application/business.ts';
export type { SaveMonthInput, SetDecisionInput } from '../application/business.ts';

/**
 * The business dashboard's own records (AIV-P2-222). `saveMonth` and `setDecisionOn` are for operators whose role allows
 * them: callers check the platformOperator policy first. Both are audited last; the entry names the month, never an amount.
 * Throw `BusinessError`.
 */
export type BusinessRecordsContract = ReturnType<typeof businessUseCases>;

export type { BellSettings, BellSources } from '../application/bell.ts';
export type { NeedsItem, NeedsKind, NewsItem, NewsKind, NewsWhat } from '../domain/bell.ts';
/**
 * Each operator's own bell (AIV-P2-230, AIV-P2-231): when they last opened it and whether they want its email. The user
 * id is the session's own, never the form's. Opening is not audited (ADR-028 point 11); the switch is.
 */
export type BellSettingsContract = ReturnType<typeof bellUseCases>;

/**
 * The website's role requests (AIV-P5-016). `store` is called only by the public form, after its rate limit; the rest
 * are for operators: callers check the platformOperator policy first. `markHandled` and `decline` are audited last
 * (`role_request.handled`, `role_request.declined` with the note) and throw `RoleRequestError`; `purge` deletes requests
 * older than the retention, each audited `role_request.expired` by its id only.
 */
export type RoleRequestsContract = ReturnType<typeof roleRequestUseCases>;

/**
 * The scoring model change log (AIV-P5-073). Callers check the platformOperator policy first: `list` for 'quality.view',
 * the rest for 'quality.run'. `add` and `correct` are audited last (`model_change.added`, `model_change.corrected` with
 * the reason as note and the earlier and new sentence); `preview` writes nothing. They throw `ModelChangeError`.
 */
export type ModelChangesContract = ReturnType<typeof modelChangeUseCases>;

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
  /** The scoring quality alert lines (AIV-P5-024); the defaults until an operator changes them. */
  alertLines(): Promise<AlertLines>;
  /**
   * Stores the changed alert lines with the operator's reason, audited last in the platform log (`ops.alert_lines_changed`,
   * before and after) in the same transaction. Changes no score, rubric or ranking. Throws `OpsError`
   * (`reason_required`, `unchanged`) or a `ZodError` for a line out of range.
   */
  setAlertLines(input: SetAlertLinesInput): Promise<void>;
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
  /** Everyone whose role is in force now, by the rules of `roleOf`: who the bell's emails go to (AIV-P2-231). */
  inForce(): Promise<TeamMember[]>;
  /**
   * A sign-in of this email: records the identity user id and, when one was proven, the second factor's time on their
   * row, and gives a configured Owner their row. Answers whether they are an operator now. Audits nothing.
   */
  signedIn(input: { email: string; userId: string; mfaAt: Date | null }): Promise<boolean>;
  /**
   * Everyone on the team for the team list (AIV-P2-201): role, pause, last day and when a second factor was last proven.
   * A configured Owner is an Owner whatever their row says and is listed even before their first sign-in; their row
   * shows only while the list names them. Holds employees' emails: for the roles that manage the team only.
   */
  list(): Promise<TeamMember[]>;
  /**
   * `add`, `change` and `remove` are the writes with no acting person, for the seed and tests: they check no team rule
   * but the configured Owners and the two-owner count. The console changes the team through `TeamConsoleContract` only.
   * Adds a person, audited `operator.added` last. Throws `OperatorError` (`already_on_team`, `owner_no_last_day`).
   */
  add(input: AddOperatorInput): Promise<string>;
  /**
   * Changes a person's role, pause or last day under a row lock, audited `operator.changed` last with the values before
   * and after. Throws `OperatorError` (`not_found`, `configured_owner`, `unchanged`, `owner_no_last_day`, `two_owners`).
   */
  change(input: ChangeOperatorInput): Promise<void>;
  /** Removes a person, audited `operator.removed` last. Throws `OperatorError` (`not_found`, `configured_owner`, `two_owners`). */
  remove(input: RemoveOperatorInput): Promise<void>;
}

/**
 * A second person's OK (AIV-P2-200, ADR-029 point 8): an action one operator may not do alone is asked for, and applied
 * only when a different operator agrees. Callers check the platformOperator policy first.
 */
export interface ApprovalsContract {
  /**
   * Stores the request for exactly this action and input, open for 24 hours, audited `approval.asked` last. Changes
   * nothing else. One request is open per action and input: asking again for a change that is already waiting stores
   * nothing and answers with that request (`alreadyWaiting`), whoever asked for it.
   */
  ask(input: AskInput): Promise<{ id: string; alreadyWaiting: boolean }>;
  /** The requests nobody has decided and that have not expired, oldest first. */
  waiting(): Promise<ApprovalRequest[]>;
  /**
   * The agreement, on the transaction of the change it allows (`tx`), before that change's own writes: one guarded
   * update marks the request agreed and used only while it is undecided, unexpired and for exactly `action` and `input`,
   * then `approval.agreed` names the decider. Throws `ApprovalError`, so the caller's transaction rolls back and nothing
   * changes: `same_person` (the asker), `role_refused` (the decider's role may not do the action now, or lacks one of
   * `alsoNeeds`, the further rights what the request applies needs; the asker must hold those too), `asker_gone`
   * (the asker is paused, removed, past their last day, or their role no longer may), `not_usable` (unknown, expired,
   * refused, already used, or for another action or input).
   */
  agree(tx: Tx, input: AgreeInput): Promise<void>;
  /**
   * Refuses a waiting request, audited `approval.refused` last. Throws `ApprovalError` as `agree` does, except
   * `asker_gone`: a request whose asker has left can still be refused.
   */
  refuse(input: RefuseInput): Promise<void>;
  /**
   * "Take back" (AIV-P2-227): the person who asked closes their own waiting request as `withdrawn`, audited
   * `approval.withdrawn` last; it can never be agreed after, and the same change can be asked again at once. Throws
   * `ApprovalError`: `not_asker` (anyone else), `not_usable` (unknown, decided, expired or already taken back).
   */
  withdraw(input: WithdrawInput): Promise<void>;
}
