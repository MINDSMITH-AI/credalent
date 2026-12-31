import 'server-only';
import type { FirstAdminResult } from '@/features/ops/domain/firstAdmin.ts';
import type { CustomerVat, InvoiceListRow } from '@/features/ops/domain/invoices.ts';
import type { OverrideCounts, QualitySignals, ReleaseEffects, ReleaseMoves } from '@credalent/assessment';
import { createQualitySignals, createReleaseEffects } from '@credalent/assessment/composition';
import type { OverrideReads } from '@credalent/decisions';
import { createOverrideReads } from '@credalent/decisions/composition';
import type { AuditContract, PlatformEntry, PlatformEntryQuery } from '@credalent/audit';
import { createEvidenceBacklog, createMappingRunReads } from '@credalent/evidence/composition';
import { createAudit } from '@credalent/audit/composition';
import { createEmailDeliveryCounts } from '@credalent/notifications/composition';
import { createDeletionQueue, type DeletionQueue } from '@credalent/candidates/composition';
import { listParked, requeueParked, WORKSPACE_OUTBOXES } from '@credalent/db/retention';
import {
  countryNames,
  CURRENCY,
  type AddCountryInput,
  type AddRateInput,
  type RetireCountryInput,
  type VatMasterContract,
  type VatRecord,
} from '@credalent/billing';
import type {
  ChangePlanInput,
  GivePlacesInput,
  EndSubscriptionFields,
  EndSubscriptionInput,
  EndSubscriptionPreview,
  CancelEndInput,
  DeleteSubscriptionPreview,
  SubscriptionRemovalInput,
  ComplimentaryFields,
  EditDraftPlanInput,
  Feature,
  FeatureFields,
  FeatureMasterContract,
  FirstInvoice,
  Plan,
  PlanChangeFields,
  PlanChangePreview,
  PlanContract,
  PlanFields,
  SubscriptionConsole,
  SubscriptionOverview,
  WorkspaceSubscriptionFields,
  BillingDetails,
  CreditChoice,
  FinanceSettings,
  InvoiceDocument,
  InvoiceTerms,
  ManualLine,
} from '@credalent/billing';
import type { Tx } from '@credalent/db';
import type {
  CatalogueChange,
  CatalogueEditor,
  CatalogueEditorView,
  CatalogueUsageReads,
  CatalogueUse,
  CatalogueVersionDetail,
  DraftCompetencyInput,
  DraftEval,
  EvalRunRecord,
  DraftJobTypeInput,
  DraftFamilyInput,
  DraftRoleFamilyInput,
  DraftSkillInput,
  DraftPlatformCompetencyInput,
  AddSkillAliasInput,
  RejectProposalInput,
  SkillProposal,
  SkillReview,
  DraftPackInput,
  EntryStateInput,
  EvalRequestInput,
  FlaggedListing,
  JobCounts,
  ListingFlag,
  AppealDecisionInput,
  ListingAppeal,
  ListingModeration,
  ModerationDecisionInput,
} from '@credalent/jobs';
import {
  CatalogueError,
  CatalogueImportError,
  jobTypeLabel,
  catalogueFile,
  mergeUse,
  SEED_ACTOR,
  type CatalogueFile,
  type FileScope,
} from '@credalent/jobs';
import { log } from '@credalent/observability';
import {
  type AlertLineChanges,
  type AlertLines,
  ApprovalError,
  gulfDay,
  needsSecondPerson,
  OperatorError,
  operatorMay,
  type OperatorAction as OperatorPermission,
  type OperatorInvitation,
  type OperatorRole,
  resendNeedsAsking,
  type RoleRequestStatus,
  teamRule,
  type SaveMonthInput,
  type SetDecisionInput,
  type TeamConsoleContract,
  type TeamOptions,
  type BellSettingsContract,
  type NeedsItem,
  type NeedsKind,
  type NewsItem,
  type NewsKind,
} from '@credalent/ops';
import { createBellSettings, createTeamConsole, readBell } from '@credalent/ops/composition';
import {
  createCatalogueEditor,
  createCatalogueUsage,
  createJobCounts,
  createListingModeration,
  createSkillReview,
} from '@credalent/jobs/composition';
import {
  STATUS_CHANGES,
  type AiBudgetConsole,
  type AiCallUse,
  type AiTokenUse,
  type CompanyPeopleConsole,
  type DirectorySearch,
  type ExtendTrialInput,
  type StatusChange,
  type WorkspaceDirectory,
  type WorkspaceSummary,
} from '@credalent/workspaces';
import {
  activeMemberAsSystem,
  createAiBudgetConsole,
  createAiCallReads,
  createCompanyPeople,
  createWorkspaceDirectory,
  clientsAsSystem,
  supportClientsAsSystem,
  supportInvitationsAsSystem,
  supportMembersAsSystem,
  supportSettingsAsSystem,
  membersByRoleAsSystem,
} from '@credalent/workspaces/composition';
import {
  MIN_REASON_LENGTH,
  OWNER_CHANGE_WAIT_DAYS,
  ownerChangeRefusal,
  SupportAccessError,
  WorkspaceError,
  trialDaysLeft,
  type OwnerChangeFacts,
  type OwnerReplacement,
  type SupportSection,
  type WorkspaceType,
} from '@credalent/workspaces';
import type { CompanyOwnerCard, CompanyPlaces, OwnerInput, PlacesPreview } from '@/features/ops/domain/company.ts';
import { SubscriptionError } from '@credalent/billing';
import { personLabel } from '@credalent/identity';
import { supportApiKeysAsSystem } from '@credalent/identity/composition';
import { supportRoundsAsSystem, supportTeamsAsSystem } from '@credalent/interviews/composition';
import { supportGuidesAsSystem, supportJobsAsSystem } from '@credalent/jobs/composition';
import { openSupportRequests, problemWorkspaces, supportErrorContextAsSystem } from '@credalent/support/composition';
import {
  emailsTable,
  errorsTable,
  guidesTable,
  integrationsTable,
  invitationsTable,
  jobsTable,
  membersTable,
  settingsTable,
  type SetupPeople,
  type SetupTable,
} from '@/features/ops/domain/setup.ts';
import { SupportError, type SupportConsole, type SupportRequest } from '@credalent/support';
import { createSupportConsole } from '@credalent/support/composition';
import {
  BroadcastError,
  composeSchema,
  SECOND_PERSON_OVER,
  TARGETS,
  type ComposeInput,
  type RuleKey,
  statusOf,
  type TemplateData,
} from '@credalent/notifications';
import {
  createMessageConsole,
  queueOperatorEmail,
  queueSignInHelp,
  storeNotification,
  supportDeliveriesAsSystem,
  type BroadcastReads,
  type ListFilter,
  queueReplacementInvitation,
} from '@credalent/notifications/composition';
import { firstOfEach } from '@/features/ops/domain/bell.ts';
import { ROLE_REQUEST_PAGE_SIZE, type RoleRequestList } from '@/features/ops/domain/roleRequests.ts';
import { accessPanelOf, type SupportAccessPanel } from '@/features/ops/domain/supportAccess.ts';
import {
  byLoad,
  type CustomerRequest,
  type ProblemInput,
  type SupportDetail,
  type SupportProblem,
  type SupportProblemDetail,
  type SupportQueue,
  type SupportRow,
  type TeamMember,
} from '@/features/ops/domain/support.ts';
import { forbidden, notFound, redirect } from 'next/navigation';
import type { VersionRow } from '@/features/ops/domain/catalogueHistory.ts';
import { cache } from 'react';
import type { Book, Company } from '@/features/ops-business/domain/book.ts';
import { addMonths, monthOf } from '@/features/ops-business/domain/months.ts';
import type { DashboardReads } from '@/features/ops/domain/dashboard.ts';
import {
  dataRows,
  deletionCounts,
  deletionRows,
  requestEnding,
  isFinished,
  type CloseDeletionRequest,
  type ErasureStart,
  type MarkDeletionRequest,
} from '@/features/ops/domain/privacy.ts';
import type { PrivacyRow } from '@/features/ops/components/PrivacyQueue.tsx';
import type { ParkedRow } from '@/features/ops/components/ParkedEvents.tsx';
import {
  qualityMonths,
  qualitySince,
  type WorkspaceQuality,
  type WorkspaceRanking,
} from '@/features/ops/domain/quality.ts';
import { requestSummary, type RequestPreview, type WaitingRequest } from '@/features/ops/domain/secondPerson.ts';
import type { InvitationResult, TeamRow } from '@/features/ops/domain/team.ts';
import type { InvitedPerson, InviteInput } from '@/features/ops/domain/teamInvite.ts';
import { personMay, type TeamPersonFacts } from '@/features/ops/domain/teamPerson.ts';
import { statusChangeAction } from '@/features/ops/domain/workspaces.ts';
import { EMAIL_STUCK_MINUTES, HEALTH_DAYS, RECENT_MINUTES, type HealthReads } from '@/features/ops/domain/health.ts';
import { correctionBell } from './correctionBell';
import { getIdentity, getSessionUserId, sessionProof } from './auth';
import { withWorkspace } from '@credalent/db/with-workspace';
import { clock } from './clock';
import { getDb } from './db';
import { databaseDown } from './maintenance';
import { env } from './env';
import { getCatalogue, getJobs } from './jobs';
import { getNotifications, getTestMessages, outboundOn } from './notifications';
import { getApprovals, getOperatorTeam } from './operatorTeam';
import { getBusinessRecords, getSalesReads } from './business';
import { supportAnswerEmail } from './supportAnswerEmail';
import { getSupportAccess } from './supportAccess';
import { getFeatureMaster } from './featureMaster';
import { getPlans } from './plans';
import { getInvoices, getVatMaster } from './invoices';
import { createConsoleSubscriptions } from './subscriptions';
import { pilotMode } from './flags';
import { getPlatformSettings } from './platformSettings';
import type { CompanyPeopleView, CompanyPersonRow } from '@/features/ops/domain/companyPeople.ts';
import { uuidv7 } from '@credalent/db/uuidv7';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { getRoleRequests } from './roleRequests';
import {
  classifyTerm,
  CONSOLE_GROUP_MAX,
  NO_RESULTS,
  type ConsoleResults,
} from '@/features/ops/domain/consoleSearch.ts';
import { getModelChanges } from './modelChanges';
import { ModelChangeError, type ModelChange, type NewModelChange } from '@credalent/ops';
import type { ModelChangeResult } from '@/features/ops/domain/modelChanges.ts';
import { getWorkspaces } from './workspace';
import { membersLock } from './features';

// The platformOperator policy (AIV-P2-035, ADR-012; AIV-P2-198 and 199, ADR-029): the operator console at /ops is for
// the people who run Credalent, each with one role: the Owners named in PLATFORM_OPERATOR_EMAILS and the team in
// ops.operator. It is not a workspace role and grants nothing inside any workspace.

/**
 * Whether the identity user's stored email (verified and lower-case, ADR-009 point 4) is on the operator team now. Read
 * on every call, never cached in the session, so a paused, ended or removed operator stops on the next request.
 */
export async function isPlatformOperator(userId: string): Promise<boolean> {
  return (await operatorUser(userId)) !== null;
}

/** The identity user with their operator role when they are on the team now, else null. */
async function operatorUser(userId: string) {
  // No list, an empty list or an invalid one: nobody is an operator (fails closed), and no database read is needed.
  if (env().platformOperators.size === 0) return null;
  const user = await getIdentity().getUser(userId);
  const role = user && (await getOperatorTeam().roleOf(user.email));
  return role ? { user, role } : null;
}

/** Whether the caller's operator role may do this, for a 403 page's wording: never a 403 or a redirect. */
export async function consoleOperatorMay(action: OperatorPermission): Promise<boolean> {
  const userId = await getSessionUserId();
  const found = userId === null ? null : await operatorUser(userId);
  return found !== null && operatorMay(found.role, action);
}

/** Whether the caller is an operator, whatever their role, for the console's 403 page: never a 403 or a redirect. */
export async function isConsoleOperator(): Promise<boolean> {
  const userId = await getSessionUserId();
  return userId !== null && (await isPlatformOperator(userId));
}

/**
 * Who is asking: memoised for one request only (layout, page and metadata share one check); every new request reads the
 * role again.
 */
const operatorSession = cache(async (): Promise<PlatformOperator> => {
  const userId = await getSessionUserId();
  // signInPath('/ops', '') as a literal, which typed routes accept; a deeper /ops path keeps its own return in the proxy.
  if (!userId) redirect('/sign-in?next=%2Fops');
  const found = await operatorUser(userId);
  if (!found) forbidden();
  const { user, role } = found;
  const proof = await sessionProof();
  // A session signed in before this person became an operator lacks the one-hour idle limit (AIV-P2-060): sign in again.
  if (!proof?.operator) redirect('/sign-in?next=%2Fops');
  // ADR-012 point 10: no second factor proven at sign-in (a tenant sign-in without MFA), no console.
  if (proof.mfaAt === null) redirect('/sign-in?next=%2Fops&error=mfa_required');
  // AIV-P2-052: the operator's own name and email for the shell, from the same read; the email is the name when
  // there is no display name. Only ever the caller's own (ADR-012 point 1 keeps the list itself out of pages).
  return { userId, name: user.displayName?.trim() || user.email, email: user.email, role };
});

/**
 * The policy every /ops page, layout, server action and route handler awaits before anything else, naming the operator
 * action it needs (architecture-test enforced; the map is ADR-029 point 6). No session goes to sign-in and back to /ops;
 * a signed-in non-operator, or an operator whose role may not do the action, gets the 403 page, or a 403 from an action
 * or route handler, and nothing of the console.
 */
export async function platformOperator(action: OperatorPermission): Promise<PlatformOperator> {
  const operator = await operatorSession();
  if (!operatorMay(operator.role, action)) forbidden();
  return operator;
}

/** The signed-in operator: their opaque id and role, and their own name and email for the console shell. */
export type PlatformOperator = { userId: string; name: string; email: string; role: OperatorRole };

let audit: AuditContract | undefined;
/** The audit module for operator actions: `recordPlatform`, and `record` inside the target workspace (ADR-012). */
export const getAudit = (): AuditContract => (audit ??= createAudit(getDb()));

let reads: { workspaces: WorkspaceDirectory; jobs: JobCounts; ai: AiBudgetConsole } | undefined;
// The console's metadata reads (ADR-012 point 6): only this file wires them to the pool (ops-metadata-contracts-only).
const opsReads = () =>
  (reads ??= {
    workspaces: createWorkspaceDirectory(getDb(), { showEndedTrials: !pilotMode(), now: clock }),
    jobs: createJobCounts(getDb()),
    ai: createAiBudgetConsole(getDb(), getAudit()),
  });

/**
 * A workspace's platform facts with its job count and AI token use: metadata only, never a member or candidate
 * (ADR-012 point 7). `ai` is null when the usage store cannot be read ("Not yet available", AGENTS.md 1.7).
 */
type WorkspaceFacts = WorkspaceSummary & {
  jobs: number;
  ai: AiTokenUse | null;
  trial?: { daysLeft: number; seats: number | null; used: number } | null;
};

// The UTC day on the server's clock, the same day the AI client charges (packages/ai client.ts).
const utcToday = () => new Date().toISOString().slice(0, 10);

const withFacts = async (summary: WorkspaceSummary, aiDays: number): Promise<WorkspaceFacts> => {
  const [jobs, ai] = await Promise.all([
    opsReads().jobs.countJobs(summary.id),
    opsReads()
      .ai.usage(summary.id, utcToday(), aiDays)
      .catch((error: unknown) => {
        // The error type only: a database error can quote parameters (AGENTS.md 1.2).
        log.warn(
          { area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' },
          'ai usage unavailable',
        );
        return null;
      }),
  ]);
  // The pilot shows no plan or trial (ADR-023 point 1).
  const running =
    !pilotMode() && summary.status === 'active' && summary.trialEndsOn && trialDaysLeft(summary.trialEndsOn, clock());
  const trial =
    typeof running === 'number' && running >= 0
      ? { daysLeft: running, seats: summary.trialSeats ?? null, used: summary.placeMembers ?? 0 }
      : null;
  return { ...summary, jobs, ai, trial };
};

/** One page of the workspaces list, with today's AI tokens. Checks the policy itself too, so no caller can skip it. */
export async function listWorkspaceFacts(
  search: DirectorySearch,
  sort?: 'ai',
): Promise<{ total: number; rows: WorkspaceFacts[] }> {
  await platformOperator('workspaces.view');
  if (sort === 'ai') {
    // shortcut: sorting by today's AI tokens reads every matching workspace's usage before paging (ADR-012 point 6);
    // fine up to a few hundred workspaces, upgrade with aivera_ops.
    const { total, summaries } = await opsReads().workspaces.listSummaries({
      ...search,
      offset: 0,
      limit: Number.MAX_SAFE_INTEGER,
    });
    const rows = await Promise.all(summaries.map((summary) => withFacts(summary, 1)));
    const tokens = (row: WorkspaceFacts) => row.ai?.days[0]?.tokens ?? -1;
    const sorted = rows.toSorted((a, b) => tokens(b) - tokens(a));
    return { total, rows: sorted.slice(search.offset, search.offset + search.limit) };
  }
  const { total, summaries } = await opsReads().workspaces.listSummaries(search);
  return { total, rows: await Promise.all(summaries.map((summary) => withFacts(summary, 1))) };
}

/** How many active workspaces are on a running trial, for the list's header (AIV-P5-056). A count only. */
export async function countOnTrial(): Promise<number | null> {
  await platformOperator('workspaces.view');
  if (pilotMode()) return null;
  const facts = await opsReads().workspaces.listForBell();
  return facts.filter((w) => w.status === 'active' && w.trialEndsOn && trialDaysLeft(w.trialEndsOn, clock()) >= 0)
    .length;
}

const inviteUrl = (origin: string, token: string) => `${origin}/invite?${new URLSearchParams({ token })}`;

/** Whether another workspace has the name, for the create dialog's preview (AIV-P5-056). */
export async function newWorkspaceNameTaken(name: string): Promise<boolean> {
  await platformOperator('workspaces.set_up');
  return getWorkspaces().workspaceNameTaken(name);
}

/**
 * Creates a customer's workspace on trial and invites its first admin, as the signed-in operator, who becomes no member
 * (AIV-P5-056). The invitation email is queued in the workspace's own transaction; where sending is off the link is
 * given once to copy, never stored or logged.
 */
export async function createWorkspaceForCustomer(input: {
  requestKey: string;
  name: string;
  type: WorkspaceType;
  adminEmail: string;
}): Promise<{ link: string | null; emailed: boolean }> {
  const by = await platformOperator('workspaces.set_up');
  const outbound = getNotifications();
  const workspace = { id: input.requestKey, name: input.name };
  const created = await getWorkspaces().createForCustomer(
    { operatorId: by.userId, ...input },
    outbound
      ? ({ tx, invitation, token }) => queueFirstAdminInvitation(outbound, by, workspace, tx, invitation, token)
      : undefined,
  );
  return { link: !outbound && created ? inviteUrl(env().AUTH_URL ?? '', created.token) : null, emailed: !!outbound };
}

type FirstAdminSend = Parameters<CompanyPeopleConsole['resendFirstAdmin']>[1];
type FirstAdminOutcome = Awaited<ReturnType<CompanyPeopleConsole['resendFirstAdmin']>>;

/** The first admin's invitation as a new workspace sends it: from the operator, for that workspace. */
async function queueFirstAdminInvitation(
  outbound: NonNullable<ReturnType<typeof getNotifications>>,
  by: Asker,
  workspace: { id: string; name: string },
  tx: Parameters<FirstAdminSend>[0],
  invitation: Parameters<FirstAdminSend>[1],
  token: string,
  replaced?: string,
): Promise<void> {
  const ctx = { tx, workspaceId: workspace.id };
  const email = {
    template: 'member-invitation' as const,
    to: invitation.email,
    causedBy: invitation.id,
    sender: { ...teamSender(by), workspace: workspace.name },
    data: {
      role: invitation.role,
      scope: null,
      expiresAt: invitation.expiresAt,
      link: inviteUrl(outbound.origin, token),
    },
  };
  if (replaced) await queueReplacementInvitation(outbound.notifications, ctx, replaced, email);
  else await outbound.notifications.queueEmail(ctx, email);
}

/**
 * The first admin's invitation of a workspace nobody has joined (AIV-P5-084); null once anyone has, or for a workspace
 * that is not active. For the roles that set up workspaces. Checks the policy itself too.
 */
export async function getFirstAdminInvitation(workspaceId: string) {
  await platformOperator('workspaces.set_up');
  return companyPeopleConsole().firstAdminInvitation(workspaceId);
}

/** Sends a first admin's new link: emailed where email is on, else returned once, never stored or logged. */
async function sendFirstAdmin(
  { workspaceId, invitationId }: { workspaceId: string; invitationId: string },
  change: (base: { operatorId: string; channel: 'email' | 'link' }, send: FirstAdminSend) => Promise<FirstAdminOutcome>,
): Promise<FirstAdminResult> {
  const by = await platformOperator('workspaces.set_up');
  const outbound = getNotifications();
  const summary = await opsReads().workspaces.getSummary(workspaceId);
  if (!summary) throw new WorkspaceError('invitation_invalid');
  let link: string | null = null;
  const result = await change(
    { operatorId: by.userId, channel: outbound ? 'email' : 'link' },
    async (tx, invitation, token) => {
      if (outbound) await queueFirstAdminInvitation(outbound, by, summary, tx, invitation, token, invitationId);
      else link = inviteUrl(env().AUTH_URL ?? '', token);
    },
  );
  // Never the link of a change that was rolled back.
  return result === 'sent' ? { ok: true, link } : { ok: false, error: result };
}

/** "Send again" for a workspace nobody has joined (AIV-P5-084). */
export async function resendFirstAdminInvitation(input: {
  workspaceId: string;
  invitationId: string;
  seen: Date;
}): Promise<FirstAdminResult> {
  return sendFirstAdmin(input, (base, send) => companyPeopleConsole().resendFirstAdmin({ ...input, ...base }, send));
}

/** "Change address" for a workspace nobody has joined (AIV-P5-084). */
export async function changeFirstAdminAddress(input: {
  workspaceId: string;
  invitationId: string;
  email: string;
}): Promise<FirstAdminResult> {
  return sendFirstAdmin(input, (base, send) => companyPeopleConsole().changeFirstAdmin({ ...input, ...base }, send));
}

/** One workspace's facts with its last 7 UTC days of AI tokens, or null when there is none. Checks the policy too. */
export const getWorkspaceFacts = cache(async (workspaceId: string): Promise<WorkspaceFacts | null> => {
  await platformOperator('workspaces.view');
  const summary = await opsReads().workspaces.getSummary(workspaceId);
  return summary && withFacts(summary, 7);
});

/**
 * Sets a workspace's daily AI budget (null: the platform default), audited with the operator from the session in the
 * platform log and the workspace's (AIV-P2-038). Checks the policy itself too. Input is validated by the caller.
 */
export async function setWorkspaceAiBudget(input: {
  workspaceId: string;
  dailyBudget: number | null;
  reason: string;
}): Promise<void> {
  const { userId } = await platformOperator('ai_limit.change');
  await opsReads().ai.setDailyBudget({ operatorId: userId, ...input });
}

type OperatorActionName =
  | (typeof STATUS_CHANGES)[StatusChange]['action']
  | 'ai_budget.changed'
  | 'workspace.plan_changed'
  | 'workspace.trial_extended'
  | 'workspace.created_by_operator'
  | 'subscription.ended'
  | 'subscription.deleted'
  | 'subscription.restored'
  | 'subscription.end_cancelled'
  | 'support_access.requested'
  | 'support_access.withdrawn';
const OPERATOR_ACTIONS: readonly string[] = [
  ...Object.values(STATUS_CHANGES).map((c) => c.action),
  'ai_budget.changed',
  'workspace.plan_changed',
  'workspace.trial_extended',
  'workspace.created_by_operator',
  'subscription.ended',
  'subscription.deleted',
  'subscription.restored',
  'subscription.end_cancelled',
  'support_access.requested',
  'support_access.withdrawn',
];
const isOperatorAction = (action: string): action is OperatorActionName => OPERATOR_ACTIONS.includes(action);
const PRICED_ACTION = /^workspace\.(?:plan_changed|trial_extended)$|^subscription\./;

/** An operator's action on a workspace, as its detail page lists it: what, when and the operator's reason. */
export type OperatorAction = { action: OperatorActionName; occurredAt: Date; reason: string | null };

/**
 * The status and AI budget changes operators made to a workspace, oldest first, from its own audit log (`listOperatorEntries`, read
 * inside withWorkspace(<it>) as the app role, ADR-012 points 6 and 8). Never a member's entry. Checks the policy too.
 */
export async function listOperatorActions(workspaceId: string): Promise<OperatorAction[]> {
  const { role } = await platformOperator('workspaces.view');
  const entries = await getAudit().listOperatorEntries(workspaceId);
  // A plan, trial or subscription change, and its reason, can name a price: for the roles that see plans and prices only.
  const prices = operatorMay(role, 'plans.manage');
  return entries.flatMap(({ action, occurredAt, note }) =>
    isOperatorAction(action) && (prices || !PRICED_ACTION.test(action))
      ? // The creation's note is fixed text that only repeats the action's name, so it is not a reason to show.
        [{ action, occurredAt, reason: action === 'workspace.created_by_operator' ? null : note }]
      : [],
  );
}

/** Who a guarded change is applied as: the signed-in operator, or the one who asked once a second person agreed. */
type Asker = Pick<PlatformOperator, 'userId' | 'name' | 'email'>;
/** The second person's agreement, run in the change's own transaction (`ApprovalsContract.agree`). */
type Agreed = (tx: Tx) => Promise<void>;

const live = () => catalogueEditor().live;

/**
 * Every change that an operator role may need a second person for (AIV-P2-200, ADR-029 point 8), by the kind a request
 * stores. Nothing else in the console applies them: `guarded` (a role that may do it alone) and `agreeRequest` (a second
 * person agreed) are the only callers, so there is no route around the agreement. The one exception is a message for up
 * to 500 people, which needs no second person and which `sendMessage` applies; its module refuses a bigger one there.
 */
const CHANGES = {
  // Approve and reject touch no listing: a workspace waiting for approval could never publish one.
  status: async (
    by: Asker,
    input: { workspaceId: string; change: StatusChange; reason: string; reasonForMembers?: boolean },
    agreed?: Agreed,
  ) => {
    const { workspaceId, change, reason, reasonForMembers = false } = input;
    const pause = change === 'suspend' ? true : change === 'reactivate' ? false : null;
    const also =
      pause === null
        ? await decisionEmail(workspaceId, change, reason, by)
        : (tx: Tx) => getJobs().pausePublicListings(tx, workspaceId, pause);
    await getWorkspaces().changeStatus(
      { operatorId: by.userId, workspaceId, change, reason, reasonForMembers },
      // The agreement in the change's own transaction, before its other writes here and its audit entries: a request
      // that cannot be used throws, and the whole change rolls back.
      agreed || also ? async (tx) => (await agreed?.(tx), await also?.(tx)) : undefined,
    );
  },
  pack: (by: Asker, input: DraftPackInput, agreed?: Agreed) => live().saveDraftPack(by.userId, input, agreed),
  competency: (by: Asker, input: DraftCompetencyInput, agreed?: Agreed) =>
    live().saveDraftCompetency(by.userId, input, agreed),
  jobType: (by: Asker, input: DraftJobTypeInput, agreed?: Agreed) => live().saveDraftJobType(by.userId, input, agreed),
  family: (by: Asker, input: DraftFamilyInput, agreed?: Agreed) => live().saveDraftFamily(by.userId, input, agreed),
  roleFamily: (by: Asker, input: DraftRoleFamilyInput, agreed?: Agreed) =>
    live().saveDraftRoleFamily(by.userId, input, agreed),
  skill: (by: Asker, input: DraftSkillInput, agreed?: Agreed) => live().saveDraftSkill(by.userId, input, agreed),
  platformCompetency: (by: Asker, input: DraftPlatformCompetencyInput, agreed?: Agreed) =>
    live().saveDraftPlatformCompetency(by.userId, input, agreed),
  skillAlias: (by: Asker, input: AddSkillAliasInput, agreed?: Agreed) => live().addSkillAlias(by.userId, input, agreed),
  entryState: (by: Asker, input: EntryStateInput, agreed?: Agreed) => live().setEntryState(by.userId, input, agreed),
  import: (by: Asker, input: { version: number; reason: string; file: CatalogueFile }, agreed?: Agreed) =>
    live().importCatalogue(by.userId, { ...input, revision: 0 }, agreed),
  // The operator team (AIV-P2-202, AIV-P2-203). The team module checks its own rules for the person who acts, whoever
  // calls: making or removing an Owner without the agreement is refused there too.
  teamInvite: (by: Asker, input: InviteInput, agreed?: Agreed) => inviteAs(by, input, { ...(agreed && { agreed }) }),
  teamRole: (by: Asker, input: { operatorId: string; role: OperatorRole }, agreed?: Agreed) =>
    changeRoleAs(by, input, { ...(agreed && { agreed }) }),
  teamRemove: (by: Asker, input: { operatorId: string; toUserId: string | null }, agreed?: Agreed) =>
    teamConsole().remove({ actorId: by.userId, ...input }, { ...(agreed && { agreed }) }),
  // A company's places and its owner (AIV-P2-205). The billing and workspaces modules check their own rules under
  // their locks: never fewer places or another plan, and a new owner who is an active admin of that workspace.
  places: (by: Asker, input: PlacesInput, agreed?: Agreed) => givePlacesAs(by, input, agreed),
  companyOwner: (by: Asker, input: OwnerInput, agreed?: Agreed) => replaceOwnerAs(by, input, agreed),
  // A hand-written message (AIV-P2-226), new or, with `id`, a planned one changed. The module refuses one for more than
  // 500 people unless `agreed` runs in its transaction, so `sendMessage` may apply a smaller one with no second person.
  message: async (by: Asker, input: { id: string | null; message: ComposeInput }, agreed?: Agreed) => {
    const { messages } = messageConsole();
    if (input.id === null) await messages.create(by.userId, input.message, agreed);
    else await messages.change(by.userId, input.id, input.message, agreed);
  },
};
type Kind = keyof typeof CHANGES;
type InputOf<K extends Kind> = Parameters<(typeof CHANGES)[K]>[1];

// The master data kinds, by the live save each one is.
const SAVES = {
  pack: 'saveDraftPack',
  competency: 'saveDraftCompetency',
  jobType: 'saveDraftJobType',
  family: 'saveDraftFamily',
  roleFamily: 'saveDraftRoleFamily',
  skill: 'saveDraftSkill',
  platformCompetency: 'saveDraftPlatformCompetency',
  skillAlias: 'addSkillAlias',
  entryState: 'setEntryState',
  import: 'importCatalogue',
} as const satisfies Partial<Record<Kind, string>>;

/**
 * What a master data save would change, from the save itself run and rolled back (nothing is saved, audited or
 * published); null for a change that is not master data. Throws the save's own refusal, as the save would.
 */
const wouldChange = (kind: Kind, operatorId: string, input: unknown): Promise<readonly CatalogueChange[]> | null =>
  kind in SAVES
    ? live().dryRun(
        SAVES[kind as keyof typeof SAVES],
        operatorId,
        // The input is the kind's own, validated when asked; an import carries its revision as the save does.
        (kind === 'import' ? { ...(input as object), revision: 0 } : input) as never,
      )
    : null;
type ResultOf<K extends Kind> = Awaited<ReturnType<(typeof CHANGES)[K]>>;

/**
 * A team change run and rolled back (`check`), before a second person is asked: one its rules refuse (an address
 * already on the team, fewer than two Owners left, open work with nobody to take it) is refused to the form and never
 * waits. Nothing is written, sent or audited.
 */
const TEAM_CHECKS: {
  [K in 'teamInvite' | 'teamRole' | 'teamRemove']: (by: Asker, input: InputOf<K>) => Promise<unknown>;
} = {
  teamInvite: (by, input) => teamConsole().invite({ actorId: by.userId, ...input }, { check: true }),
  teamRole: (by, input) => teamConsole().changeRole({ actorId: by.userId, ...input }, { check: true }),
  teamRemove: (by, input) => teamConsole().remove({ actorId: by.userId, ...input }, { check: true }),
};
const isTeamKind = (kind: Kind): kind is keyof typeof TEAM_CHECKS => kind in TEAM_CHECKS;

/**
 * A change to a company checked before a second person is asked (AIV-P2-205), from the rules its module applies again
 * under its lock: one they refuse (fewer places, a subscription that moved on, a new owner who is not an active admin,
 * an owner who could not be told) is refused to the form and never waits. Nothing is written.
 */
const COMPANY_CHECKS: { [K in 'places' | 'companyOwner']: (input: InputOf<K>) => Promise<void> } = {
  // Every refusal the change itself has, the reason's and a missing VAT rule too: a request nobody could agree to,
  // or one that keeps an address in its reason, is never stored.
  places: async ({ requestKey: _key, ...input }) => {
    if (pilotMode()) notFound();
    await subscriptionConsole().checkPlaces(input);
  },
  companyOwner: async ({ workspaceId, toUserId, reason }) => {
    if (reason.trim().length < MIN_REASON_LENGTH) throw new WorkspaceError('reason_required');
    const facts = await getWorkspaces().ownerChangeFacts(workspaceId);
    if (!facts) throw new WorkspaceError('not_found');
    const refusal = ownerChangeRefusal(facts, toUserId, getNotifications() !== null);
    if (refusal) throw new WorkspaceError(refusal);
  },
};
const isCompanyKind = (kind: Kind): kind is keyof typeof COMPANY_CHECKS => kind in COMPANY_CHECKS;

/** The change was not applied: it waits for a second person to agree (AIV-P2-200). */
export type Waiting = 'waiting';

// The one cast: `kind` picks the function its input belongs to, which TypeScript cannot follow through the index.
const apply = <K extends Kind>(kind: K, by: Asker, input: InputOf<K>, agreed?: Agreed) =>
  (CHANGES[kind] as (by: Asker, input: InputOf<K>, agreed?: Agreed) => Promise<ResultOf<K>>)(by, input, agreed);

/**
 * The entry to every change in `CHANGES`: a role that may do `action` alone applies it; a role that needs a second
 * person only asks, and nothing changes until a different operator agrees (ADR-029 point 8). 403 for any other role.
 * Asking for a master data save first runs it and rolls it back, so a save its rules refuse (a duplicate, a taken key,
 * a stale version, a fairness rule) is refused to the form and never waits; asking again for a change that is already
 * waiting stores nothing more.
 */
async function guarded<K extends Kind>(
  action: OperatorPermission,
  kind: K,
  input: InputOf<K>,
): Promise<ResultOf<K> | Waiting> {
  const operator = await platformOperator(action);
  if (!needsSecondPerson(operator.role, action)) return apply(kind, operator, input);
  // Only a change that would succeed becomes a request: its rules refuse it here, to the form, as they always did.
  // One request of a kind per target: a second reason, request key or hand-over choice would pass the approvals' hash,
  // so it stores nothing more and answers as the first did.
  // shortcut: a waiting request nobody can agree to any more (its asker removed, its receiver gone, new open work)
  // still blocks a new ask until it is taken back, refused or 24 hours pass; and the check and the insert are two
  // transactions, so two asks at once can both be stored. Upgrade to a unique index on the target in ops.
  // SAFETY: mutation check: removed this return -> "a second ask with another reason" failed (operator.test.ts)
  if (await waitingAsk(kind, input)) return 'waiting';
  if (isTeamKind(kind)) await (TEAM_CHECKS[kind] as (by: Asker, input: unknown) => Promise<unknown>)(operator, input);
  else if (isCompanyKind(kind)) await (COMPANY_CHECKS[kind] as (input: unknown) => Promise<void>)(input);
  else await wouldChange(kind, operator.userId, input);
  await getApprovals().ask({ actorId: operator.userId, action, input: { kind, input } });
  return 'waiting';
}

/** The rights a message itself needs beyond writing one: "act now", and naming workspaces (ADR-029 point 6). */
const messageRights = ({ kind, scope }: Pick<ComposeInput, 'kind' | 'scope'>): OperatorPermission[] => [
  ...(kind === 'act_now' ? (['news.act_now'] as const) : []),
  ...(scope === 'chosen' ? (['workspaces.view'] as const) : []),
];

/**
 * The rights a stored change needs beyond its request's own action, of the person who asked and of the one who agrees
 * (AIV-P2-226): the approvals contract checks only the request's action, so a role that may send to many but not "act
 * now" could otherwise agree to an "act now" message.
 */
const alsoNeeds = (change: { kind: Kind; input: unknown } | null): OperatorPermission[] =>
  change?.kind === 'message' ? messageRights((change.input as InputOf<'message'>).message) : [];

const KINDS = Object.keys(CHANGES) as Kind[];

/**
 * What a waiting request is about, by kind, for the kinds where another ask about the same thing is the same ask. The
 * others (master data, a message, a new person, a role) are compared whole, by the approvals' own hash.
 */
const ASK_TARGETS: { [K in Kind]?: (input: InputOf<K>) => string } = {
  status: ({ workspaceId, change }) => `${workspaceId} ${change}`,
  places: ({ workspaceId }) => workspaceId,
  companyOwner: ({ workspaceId }) => workspaceId,
  teamRemove: ({ operatorId }) => operatorId,
};

/** The input of the request that already waits for a second person about the same thing, if one does. */
async function waitingAsk<K extends Kind>(kind: K, input: Partial<InputOf<K>>): Promise<InputOf<K> | null> {
  const target = ASK_TARGETS[kind] as ((input: unknown) => string) | undefined;
  if (!target) return null;
  for (const request of await getApprovals().waiting()) {
    const change = storedChange(request.input);
    if (change?.kind === kind && target(change.input) === target(input)) return change.input as InputOf<K>;
  }
  return null;
}
/** What a request stores: the kind of change and its input, as it was validated when asked. */
const storedChange = (stored: unknown): { kind: Kind; input: unknown } | null => {
  const { kind, input } = (stored ?? {}) as { kind?: unknown; input?: unknown };
  return typeof kind === 'string' && (KINDS as string[]).includes(kind) ? { kind: kind as Kind, input } : null;
};

/**
 * "Agree" on a waiting request (AIV-P2-200): applies exactly the change that was asked, as the operator who asked, with
 * the agreement marked used in the change's own transaction, before its audit entries, so two clicks apply once and a request that cannot be used
 * changes nothing. 403 for the person who asked or a role that may not do the action; throws `ApprovalError` for a
 * request that can no longer be used, or the change's own refusal.
 */
export async function agreeRequest(requestId: string): Promise<void> {
  const decider = await platformOperator('console.open');
  const request = (await getApprovals().waiting()).find((r) => r.id === requestId);
  const change = request && storedChange(request.input);
  if (!request || !change) throw new ApprovalError('not_usable');
  await platformOperator(request.action);
  if (request.askedBy === decider.userId) forbidden();
  const asker = await getIdentity().getUser(request.askedBy);
  if (!asker) throw new ApprovalError('asker_gone');
  await apply(
    change.kind,
    { userId: asker.id, name: asker.displayName?.trim() || asker.email, email: asker.email },
    // Validated when it was asked, and by the module that applies it; the agreement binds it by its hash.
    change.input as InputOf<Kind>,
    async (tx) => {
      await getApprovals().agree(tx, {
        actorId: decider.userId,
        requestId,
        action: request.action,
        input: request.input,
        // The rights the change itself needs, of both people, checked with the action under the agreement's locks.
        alsoNeeds: alsoNeeds(change),
      });
    },
  );
}

/**
 * What agreeing to a waiting request would do, for its preview (AIV-P2-200): a master data save's changes against the
 * live version, field by field, computed now from the stored input by running the save and rolling it back; `refused`
 * when the save would no longer go through (the version moved on, the name was taken since). 403 for a role that may
 * not do the request's action. For a message to more than 500 people (AIV-P2-226): who it is for (the chosen
 * workspaces by name, the known problem by its title), how many people that is now, how important, when, all of its
 * words and, for a change, the planned message it replaces; `refused` when it could no longer be sent (its time has
 * passed, nobody is left to tell, the planned message it changes has gone). Platform data only: never a member.
 */
export async function previewRequest(requestId: string): Promise<RequestPreview> {
  await platformOperator('console.open');
  const request = (await getApprovals().waiting()).find((r) => r.id === requestId);
  const change = request && storedChange(request.input);
  if (!request || !change) throw new ApprovalError('not_usable');
  await platformOperator(request.action);
  if (isCompanyKind(change.kind)) return companyPreview(change.kind, change.input as never);
  if (change.kind === 'message') {
    for (const right of alsoNeeds(change)) await platformOperator(right);
    const { id, message } = change.input as InputOf<'message'>;
    try {
      const count = await messageConsole().messages.expected(message, id);
      const { problemId, workspaceIds, ...shown } = message;
      // The audience as it was chosen, by name, read now: the second person agrees to these workspaces or this problem,
      // not to a number. `alsoNeeds` above has asked `workspaces.view` of them for a chosen list.
      const [names, problem, replaced] = await Promise.all([
        message.scope === 'chosen'
          ? opsReads().workspaces.listSummaries({ query: '', offset: 0, limit: Number.MAX_SAFE_INTEGER })
          : null,
        // By its id, not from the list of open problems: a problem fixed while the request waits still names the
        // audience, which `problemWorkspaces` goes on reading whatever its status.
        message.scope === 'problem' && problemId
          ? supportConsole()
              .getProblem(problemId)
              .then((found) => ({ title: found.problem.title, fixed: found.problem.status !== 'open' }))
              .catch((error: unknown) => {
                if (error instanceof SupportError && ['not_found', 'invalid_input'].includes(error.code)) return null;
                throw error;
              })
          : null,
        id === null ? null : messageConsole().messages.get(id),
      ]);
      const chosen = new Set(workspaceIds);
      return {
        changes: null,
        refused: false,
        message: {
          ...shown,
          count,
          // The opaque id keys the row on the page (two workspaces may share a name); it is never shown.
          workspaces:
            names?.summaries
              .flatMap(({ id: workspaceId, name }) => (chosen.has(workspaceId) ? [{ id: workspaceId, name }] : []))
              .toSorted((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id)) ?? [],
          problem,
          replaces: replaced
            ? { title: replaced.title, sendAt: replaced.sendAt, held: replaced.heldAt !== null }
            : null,
        },
      };
    } catch (error) {
      if (!(error instanceof BroadcastError)) throw error;
      log.warn({ area: 'ops', 'error.type': error.name }, 'request preview refused');
      return { changes: null, refused: true };
    }
  }
  try {
    const changes = await wouldChange(change.kind, request.askedBy, change.input);
    return { changes: changes && [...changes], refused: false };
  } catch (error) {
    // Only the save's own refusal means "it would no longer go through"; a failed read must not tell anyone to refuse.
    if (!(error instanceof CatalogueError || error instanceof CatalogueImportError)) throw error;
    // The name only: a refusal can quote the request's text (AGENTS.md 1.2).
    log.warn({ area: 'ops', 'error.type': error.name }, 'request preview refused');
    return { changes: null, refused: true };
  }
}

/** "Refuse" on a waiting request: nothing changes, and the request can no longer be agreed. 403 as `agreeRequest`. */
export async function refuseRequest(requestId: string): Promise<void> {
  const { userId } = await platformOperator('console.open');
  // The same further rights as agreeing: a role that could not agree to the request cannot close it either.
  const request = (await getApprovals().waiting()).find((r) => r.id === requestId);
  await getApprovals().refuse({
    actorId: userId,
    requestId,
    alsoNeeds: alsoNeeds(request ? storedChange(request.input) : null),
  });
}

/**
 * "Take back" on the caller's own waiting request (AIV-P2-227): nothing changes and nobody can agree to it after. The
 * approvals contract refuses anyone but the person who asked (`ApprovalError('not_asker')`, a 403 in the action).
 */
export async function withdrawRequest(requestId: string): Promise<void> {
  const { userId } = await platformOperator('console.open');
  await getApprovals().withdraw({ actorId: userId, requestId });
}

/**
 * The requests waiting for a second person that the caller's role may act on, oldest first, each with what agreeing
 * would do; null when they could not be read. Platform data only: a workspace's name, the asker's reason, a master data
 * entry's name, never a candidate or a member.
 */
export async function waitingRequests(): Promise<WaitingRequest[] | null> {
  const { userId, role } = await platformOperator('console.open');
  const read = async () => {
    const waiting = (await getApprovals().waiting()).filter(
      // The person who asked always sees their own, whatever their role is now: they may only take it back, which the
      // contract allows the asker alone. Anyone else sees only what their role could agree to.
      (r) =>
        r.askedBy === userId ||
        [r.action, ...alsoNeeds(storedChange(r.input))].every((right) => operatorMay(role, right)),
    );
    return Promise.all(
      waiting.map(async ({ id, input, askedBy, askedAt, expiresAt }) => {
        const { workspaceId, operatorId, ...summary } = requestSummary(storedChange(input));
        return {
          id,
          ...summary,
          // A workspace is named by its platform name, read now; a master data entry by the name in the request.
          ...(workspaceId && { subject: (await opsReads().workspaces.getSummary(workspaceId))?.name ?? null }),
          // A person on the team by their name, or their work email while they have none. Roles that may make an Owner
          // read these, and the person who asked reads their own request whatever their role is now.
          ...(operatorId && { subject: await personName(operatorId) }),
          askedByName: await nameOf(askedBy),
          askedAt,
          expiresAt,
          mine: askedBy === userId,
        };
      }),
    );
  };
  return read().catch(failed('second-person'));
}

/** Whether this status change already waits for a second person (AIV-P2-237), so the page does not offer it again. */
export async function statusChangeWaiting(workspaceId: string, change: StatusChange): Promise<boolean> {
  await platformOperator('workspaces.view');
  return (await waitingAsk('status', { workspaceId, change })) !== null;
}

/**
 * Suspends or reactivates a workspace (AIV-P2-037), or approves or rejects one waiting for approval (AIV-P2-039), as the
 * signed-in operator: through the workspaces contract inside withWorkspace(<it>), with its public listings hidden or
 * shown, or the creator's email queued, in the same transaction, and audited in both logs. A change the role may not do
 * alone (suspending, ADR-029 point 6) is only asked for: it answers `'waiting'` and nothing changes. Checks the policy
 * itself too. Throws `WorkspaceError` from the contract.
 */
export const applyStatusChange = (workspaceId: string, change: StatusChange, reason: string) =>
  guarded(statusChangeAction(change), 'status', {
    workspaceId,
    change,
    reason,
    // Stored with a request, so one asked for while the console promised members would not see it never shows it.
    ...(change === 'suspend' && { reasonForMembers: true }),
  });

/**
 * "Your Credalent workspace is approved" or "… was not approved" (with the reason) to the creator, from the operator,
 * queued in the decision's transaction, so none is sent unless it commits. Undefined where sending is off (the pilot,
 * AIV-P1-165: the operator emails the creator by hand, docs/runbooks/operator-console.md), or when the workspace is no
 * longer waiting (the change then refuses it) or has no creator. Read before the transaction, which holds a connection.
 */
async function decisionEmail(
  workspaceId: string,
  change: StatusChange,
  reason: string,
  operator: Asker,
): Promise<((tx: Tx) => Promise<void>) | undefined> {
  const email = getNotifications();
  if (!email) return undefined;
  // shortcut: reads every pending workspace to find one, as listPending does; fine while a handful wait. Add a
  // single-workspace creator read to the directory when the queue grows.
  const pending = (await opsReads().workspaces.listPending()).find((p) => p.summary.id === workspaceId);
  if (!pending) return undefined;
  const creator = pending.creatorUserId ? await getIdentity().getUser(pending.creatorUserId) : null;
  if (!creator) {
    // The opaque id only, so the operator can tell the creator by hand (AGENTS.md 1.2).
    log.warn({ area: 'ops', 'workspace.id': workspaceId }, 'decision email not queued: no creator');
    return undefined;
  }
  // Not senderFor: that reads a member in a workspace context, and the operator is not a member of this workspace.
  const sender = {
    name: operator.name,
    shortName: operator.name.split(' ')[0] ?? operator.name,
    email: operator.email,
    workspace: pending.summary.name,
  };
  // A workspace leaves pending_approval once, so its id names the one decision that caused the email.
  const common = { to: creator.email, causedBy: workspaceId, sender };
  return async (tx) => {
    await email.notifications.queueEmail(
      { tx, workspaceId },
      change === 'approve'
        ? { ...common, template: 'workspace-approved', data: { link: `${email.origin}/app` } }
        : { ...common, template: 'workspace-rejected', data: { reason } },
    );
  };
}

/** A workspace waiting for approval with its creator's email (a recruiter's, so the operator can contact them). */
export type PendingApprovalFacts = Pick<WorkspaceSummary, 'id' | 'name' | 'type' | 'createdAt'> & {
  creatorEmail: string | null;
};

/**
 * Workspaces waiting for approval, oldest first (AIV-P2-039): metadata and the creator's email, never a member list or
 * candidate data. Checks the policy itself too.
 */
export async function listPendingApprovals(): Promise<PendingApprovalFacts[]> {
  await platformOperator('workspaces.approve');
  const pending = await opsReads().workspaces.listPending();
  return Promise.all(
    pending.map(async ({ summary: { id, name, type, createdAt }, creatorUserId }) => ({
      id,
      name,
      type,
      createdAt,
      creatorEmail: creatorUserId ? ((await getIdentity().getUser(creatorUserId))?.email ?? null) : null,
    })),
  );
}

const failed =
  (read: string, message = 'dashboard read failed') =>
  (error: unknown) => {
    // The error type only: a database error can quote parameters (AGENTS.md 1.2).
    log.warn({ area: 'ops', read, 'error.type': error instanceof Error ? error.name : 'unknown' }, message);
    return null;
  };

/**
 * The console home's reads (AIV-P2-051): each workspace's status and today's AI tokens, each in its own
 * withWorkspace(<it>) through the named contracts (ADR-012 point 6), and the live master data version. Only ids, numbers, times and states come back; a failed read is null so only its tile shows the error. Checks the policy itself too.
 */
export async function dashboardReads(): Promise<DashboardReads> {
  const { role } = await platformOperator('console.open');
  // A figure the role may not see is not read (AIV-P2-199): undefined, and its tile is not drawn.
  const statuses = operatorMay(role, 'workspaces.view') ? opsReads().workspaces.listStatuses() : undefined;
  const today = utcToday();
  const [workspaces, ai, catalogue, privacy] = await Promise.all([
    statuses?.catch(failed('workspaces')),
    statuses?.then((all) => Promise.all(all.map(({ id }) => opsReads().ai.usage(id, today, 1)))).catch(failed('ai')),
    operatorMay(role, 'master_data.view')
      ? catalogueEditor()
          .getEditor()
          .then(({ published }) => ({ version: published.version }))
          .catch(failed('catalogue'))
      : undefined,
    operatorMay(role, 'privacy.handle')
      ? readDeletionRequests().then(deletionCounts).catch(failed('privacy'))
      : undefined,
  ]);
  return { workspaces, ai, catalogue, privacy };
}

/** Every workspace's summary, for the console reads that go through each workspace in turn. */
// shortcut: reads every workspace, as the AI sort of the workspaces list does; fine up to a few hundred (ADR-012
// point 6), upgrade with aivera_ops.
const allWorkspaces = async () =>
  (await opsReads().workspaces.listSummaries({ query: '', offset: 0, limit: Number.MAX_SAFE_INTEGER })).summaries;

let deletions: DeletionQueue | undefined;
// The deletion request queue (AIV-P1-404): only this file builds it (the architecture rule lets no other candidates
// import into the console).
const deletionQueue = () => (deletions ??= createDeletionQueue(getDb(), getAudit(), undefined, correctionBell));

/** Every workspace's deletion requests, each read in its own withWorkspace(<it>): ids and times only. */
async function readDeletionItems(workspaces?: readonly { id: string; name: string }[]) {
  const lists = await Promise.all(
    (workspaces ?? (await allWorkspaces())).map(async ({ id, name }) =>
      (await deletionQueue().listDeletionRequests(id)).map((r) => ({ ...r, workspaceId: id, workspaceName: name })),
    ),
  );
  return lists.flat();
}

/** The queue's rows, oldest first: one per request (AIV-P5-018). */
const readDeletionRequests = async () => deletionRows(await readDeletionItems(), new Date());

/** The queue for /ops/privacy (AIV-P1-404), with the handling operator's own display name. Checks the policy too. */
export async function deletionRequestQueue(): Promise<PrivacyRow[]> {
  await platformOperator('privacy.handle');
  const [rows, data] = await Promise.all([readDeletionRequests(), deletionQueue().listPrivacyRequests()]);
  const operators = [...new Set(rows.flatMap((r) => r.handledBy ?? []))];
  const names = new Map(
    await Promise.all(
      operators.map(async (id) => [id, (await getIdentity().getUser(id))?.displayName?.trim() || null] as const),
    ),
  );
  // AIV-P5-061: correction requests in the same queue, oldest first. The workspaces still to answer are named,
  // as a deletion's is (ADR-012): the operator chases them, and reads nothing inside.
  const waiting = data.some((d) => d.waitingWorkspaceIds.length);
  const workspaces = new Map((waiting ? await allWorkspaces() : []).map((w) => [w.id, w.name]));
  return [
    ...rows.map((r) => ({ ...r, handledByName: r.handledBy && (names.get(r.handledBy) ?? r.handledBy) })),
    ...dataRows(
      data.map(({ waitingWorkspaceIds, ...d }) => ({
        ...d,
        waitingNames: waitingWorkspaceIds.map((id) => workspaces.get(id) ?? id),
      })),
      new Date(),
    ),
  ].toSorted((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
}

/** "Send to the workspaces" on a verified correction (AIV-P5-061): their admins see the description, never the console. */
export async function sendPrivacyRequest(requestId: string): Promise<'sent' | 'gone'> {
  const { userId } = await platformOperator('privacy.handle');
  return deletionQueue().sendPrivacyRequest({ operatorId: userId, requestId });
}

/** "Close request" on a correction no workspace will finish (AIV-P5-061): the candidate is told nothing. */
export async function closePrivacyRequest(input: { requestId: string; reason: string }): Promise<'closed' | 'gone'> {
  const { userId } = await platformOperator('privacy.handle');
  return deletionQueue().closePrivacyRequest({ operatorId: userId, ...input });
}

/** An operator sets where a deletion request stands, with a reason, audited in both logs (AIV-P1-404). */
export async function markDeletionRequest(input: MarkDeletionRequest): Promise<'marked' | 'erasing' | 'not_erased'> {
  const { userId } = await platformOperator('privacy.handle');
  return deletionQueue().markDeletionRequest({ operatorId: userId, ...input });
}

/** An operator closes a request without an erasure (AIV-P5-086), audited in both logs. */
export async function closeDeletionRequest(input: CloseDeletionRequest): Promise<void> {
  const { userId } = await platformOperator('privacy.handle');
  await deletionQueue().closeDeletionRequest({ operatorId: userId, ...input });
}

type DeletionPart = Awaited<ReturnType<typeof readDeletionItems>>[number];

/**
 * Starts the erasure in each of a queue row's workspaces that `waits`, each in its own transaction: one that fails
 * leaves the others started, and confirming again tries only what still waits.
 */
async function startErasures(
  requestId: string,
  waits: (part: DeletionPart) => boolean,
  start: (part: DeletionPart) => Promise<string>,
): Promise<ErasureStart> {
  // A row's id is its one record's or the account deletion's: the parts are found here, never taken from the page.
  const parts = (await readDeletionItems()).filter(
    (p) => (p.requestId === requestId || p.accountRequestId === requestId) && waits(p),
  );
  const results: (string | null)[] = [];
  for (const part of parts) results.push(await start(part).catch(failed('privacy', 'erasure not started')));
  const failures = results.filter((r) => r === null).length;
  if (failures && failures === parts.length) throw new Error('erasure not started');
  if (failures) return 'partly';
  // Closed, or run again by someone else, between the page and now.
  return results.some((r) => r !== 'closed' && r !== 'running') ? 'started' : 'gone';
}

/** An operator approves a deletion request in each workspace it reaches (AIV-P5-086), audited in both logs. */
export async function approveDeletionRequest(requestId: string): Promise<ErasureStart> {
  const { userId } = await platformOperator('privacy.handle');
  return startErasures(
    requestId,
    (p) => p.status !== 'closed',
    (p) =>
      deletionQueue().approveDeletionRequest({
        operatorId: userId,
        workspaceId: p.workspaceId,
        requestId: p.requestId,
      }),
  );
}

/** An operator runs a stuck erasure again (AIV-P5-085): the modules that reported are not repeated. */
export async function rerunErasure(requestId: string): Promise<ErasureStart> {
  const { userId } = await platformOperator('privacy.handle');
  return startErasures(
    requestId,
    (p) => p.stuck,
    (p) => deletionQueue().rerunErasure({ operatorId: userId, workspaceId: p.workspaceId, requestId: p.requestId }),
  );
}

/** Every workspace's parked events (AIV-P1-425), oldest first: ids, type and reason only. Checks the policy too. */
export async function parkedEvents(): Promise<ParkedRow[]> {
  await platformOperator('events.requeue');
  const lists = await Promise.all(
    (await allWorkspaces()).map(async ({ id, name }) =>
      (await withWorkspace(getDb(), id, (tx) => listParked(tx, WORKSPACE_OUTBOXES))).map((event) => ({
        ...event,
        workspaceId: id,
        workspaceName: name,
      })),
    ),
  );
  return lists.flat().toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
}

/**
 * Sends a parked event again (AIV-P1-425), audited in both logs in the same transaction, the workspace's entry last,
 * with the reason it was parked as the note. Nothing happens when it is no longer parked. Checks the policy too.
 */
export async function requeueParkedEvent(input: { workspaceId: string; schema: string; id: string }): Promise<void> {
  const { userId } = await platformOperator('events.requeue');
  const { workspaceId } = input;
  await withWorkspace(getDb(), workspaceId, async (tx) => {
    const event = (await listParked(tx, WORKSPACE_OUTBOXES)).find(
      (e) => e.schema === input.schema && e.id === input.id,
    );
    if (!event || !(await requeueParked(tx, event.schema, event.id, clock()))) return;
    const entry = {
      action: 'outbox.event_requeued',
      subject: { type: 'outbox_event', id: event.id },
      note: event.reason,
    } as const;
    await getAudit().recordPlatform({ actorId: userId, ...entry, after: { workspaceId } }, tx);
    await getAudit().record({ tx, workspaceId, actor: { type: 'operator', id: userId } }, entry);
  });
}

/** Every customer's workspace by id and name, for the invoices (server/invoices.ts). Checks the policy itself too. */
export async function invoiceCustomers(): Promise<{ id: string; name: string }[]> {
  await billingConsole('subscription.change');
  return (await allWorkspaces()).map(({ id, name }) => ({ id, name }));
}

/** Each customer's subscription as it stands, for the Billing page (AIV-P5-053). Metadata only (ADR-012 point 7). */
export async function workspaceSubscriptions(): Promise<{ workspaceId: string; subscription: SubscriptionOverview }[]> {
  await billingConsole('subscription.change');
  const all = await Promise.all(
    (await allWorkspaces()).map(async ({ id }) => ({
      workspaceId: id,
      subscription: await subscriptionConsole().subscriptionOf(id),
    })),
  );
  return all.flatMap(({ workspaceId, subscription }) => (subscription ? [{ workspaceId, subscription }] : []));
}

let moderation: ListingModeration | undefined;
// Moderation of job listings (AIV-P5-026, #530): only this file calls its decision (operator-only-writes).
const listingModeration = () => (moderation ??= createListingModeration(getDb(), getAudit(), clock, clientsAsSystem));

/** Whether a moderation decision emails the owner here (OUTBOUND); off, the operator tells them. Checks the policy too. */
export async function moderationEmailsOn(): Promise<boolean> {
  await platformOperator('listings.moderate');
  return outboundOn();
}

/** A flagged listing in the moderation queue, with its workspace by id and name. */
export type QueuedListing = FlaggedListing & { workspaceId: string; workspaceName: string };

/**
 * The moderation queue (AIV-P5-026, #530): every workspace's published listings a rule flags and no person has decided,
 * oldest first, each read in its own withWorkspace(<it>) through the jobs contract (ADR-012 point 6). Public listing
 * words only, never a candidate. Reading it changes nothing. Checks the policy itself too.
 */
export async function moderationQueue(): Promise<QueuedListing[]> {
  await platformOperator('listings.moderate');
  const lists = await Promise.all(
    (await allWorkspaces()).map(async ({ id, name }) =>
      (await listingModeration().listFlagged(id)).map((listing) => ({
        ...listing,
        workspaceId: id,
        workspaceName: name,
      })),
    ),
  );
  return lists.flat().toSorted((a, b) => a.postedAt.getTime() - b.postedAt.getTime());
}

/**
 * An operator's decision on a flagged listing as the signed-in operator (#530): through the jobs contract inside
 * withWorkspace(<it>), "Remove" unpublishing as AIV-P1-015 does, the owner's email queued and both audit entries written
 * in the same transaction. Checks the policy itself too. Throws `JobError` (`not_in_queue`) from the contract.
 */
export async function decideListing(
  input: { workspaceId: string; jobId: string; shown: ListingFlag[] } & ModerationDecisionInput,
): Promise<void> {
  const operator = await platformOperator('listings.moderate');
  await listingModeration().decideListing(
    { operatorId: operator.userId, ...input },
    input.decision === 'no_problem'
      ? undefined
      : await moderationEmail({ ...input, decision: input.decision }, operator),
  );
}

/** An appeal in the moderation queue, with its workspace, and whether this operator must leave it to another one. */
export type QueuedAppeal = ListingAppeal & { workspaceId: string; workspaceName: string; leaveToAnother: boolean };

/** Whether nobody else on the team may moderate, so this operator decides the appeals of their own decisions too. */
const onlyModerator = async ({ email }: PlatformOperator) =>
  (await getOperatorTeam().emailsWhoMay('listings.moderate')).every((each) => each === email);

/**
 * Every workspace's appeals no person has decided, oldest first (AIV-P5-062), read as `moderationQueue` reads listings:
 * the job's own words and the owner's explanation, never who wrote it. Checks the policy itself too.
 */
export async function moderationAppeals(): Promise<QueuedAppeal[]> {
  const operator = await platformOperator('listings.moderate');
  // One public read says which workspaces have anything waiting, so the rest open no transaction.
  const [alone, workspaces, waiting] = await Promise.all([
    onlyModerator(operator),
    allWorkspaces(),
    listingModeration().flaggedEverywhere(),
  ]);
  const ids = new Set(waiting.map((w) => w.workspaceId));
  const lists = await Promise.all(
    workspaces
      .filter(({ id }) => ids.has(id))
      .map(async ({ id, name }) =>
        (await listingModeration().listAppeals(id)).map((appeal) => ({
          ...appeal,
          workspaceId: id,
          workspaceName: name,
          leaveToAnother: appeal.decidedBy === operator.userId && !alone,
        })),
      ),
  );
  return lists.flat().toSorted((a, b) => a.appealedAt.getTime() - b.appealedAt.getTime());
}

/**
 * The signed-in operator's decision on an appeal (AIV-P5-062), with the email to whoever appealed and both audit entries
 * in the same transaction. Checks the policy itself too. Throws `JobError` (`appeal_own`, `not_in_queue`).
 */
export async function decideListingAppeal(
  input: { workspaceId: string; jobId: string; decisionId: string; shown: ListingFlag[] } & AppealDecisionInput,
): Promise<void> {
  const operator = await platformOperator('listings.moderate');
  const [onlyOperator, appeals] = await Promise.all([
    onlyModerator(operator),
    listingModeration().listAppeals(input.workspaceId),
  ]);
  const appeal = appeals.find((a) => a.decisionId === input.decisionId);
  const send = appeal && (await listingEmail({ ...input, userId: appeal.appealedBy }, operator));
  await listingModeration().decideAppeal(
    { ...input, operatorId: operator.userId, onlyOperator },
    send &&
      ((tx, { published }) =>
        send(tx, {
          decision: input.outcome === 'accepted' ? 'appeal_accepted' : 'appeal_kept',
          jobTitle: appeal.title,
          reason: input.reason,
          published,
        })),
  );
}

/**
 * "A Credalent operator asked for a change to your job listing" or "... took your job listing off the candidate site" to
 * the job's creator, with the message, the reason and the link to appeal, queued in the decision's transaction. Undefined
 * where nothing is sent, or when the listing left the queue (the decision then refuses).
 */
async function moderationEmail(
  input: { workspaceId: string; jobId: string } & Exclude<ModerationDecisionInput, { decision: 'no_problem' }>,
  operator: PlatformOperator,
): Promise<((tx: Tx, decisionId: string) => Promise<void>) | undefined> {
  if (!getNotifications()) return undefined;
  const listing = (await listingModeration().listFlagged(input.workspaceId)).find((l) => l.jobId === input.jobId);
  const send = listing && (await listingEmail({ ...input, userId: listing.ownerUserId }, operator));
  if (!send) return undefined;
  const { decision, message, reason, jobId } = input;
  const origin = env().AUTH_URL;
  return (tx, decisionId) =>
    send(tx, {
      decision,
      jobTitle: listing.title,
      message,
      reason,
      ...(origin && { link: `${origin}/app/jobs/${jobId}/appeal/${decisionId}` }),
    });
}

/**
 * Queues a `listing-moderated` email from the operator to a member. Undefined where sending is off (the pilot: the
 * operator tells them by hand) or the person is gone. Read before the transaction, which holds a connection.
 */
async function listingEmail(
  { workspaceId, jobId, userId }: { workspaceId: string; jobId: string; userId: string },
  operator: PlatformOperator,
) {
  const email = getNotifications();
  if (!email) return undefined;
  const [summary, member] = await Promise.all([
    opsReads().workspaces.getSummary(workspaceId),
    getIdentity().getUser(userId),
  ]);
  if (!summary) return undefined;
  if (!member) {
    // The opaque ids only, so the operator can tell the owner by hand (AGENTS.md 1.2).
    // shortcut: the decision still goes through and the card says the owner was emailed; a job's creator is an identity
    // user that is never deleted today, so this does not happen. Refuse the decision here once identity users can be.
    log.warn({ area: 'ops', 'workspace.id': workspaceId, 'job.id': jobId }, 'moderation email not queued');
    return undefined;
  }
  const sender = {
    name: operator.name,
    shortName: operator.name.split(' ')[0] ?? operator.name,
    email: operator.email,
    workspace: summary.name,
  };
  return async (tx: Tx, data: TemplateData['listing-moderated']) => {
    await email.notifications.queueEmail(
      { tx, workspaceId },
      { to: member.email, causedBy: jobId, sender, template: 'listing-moderated', data },
    );
  };
}

let quality: QualitySignals | undefined;
let overrides: OverrideReads | undefined;

/**
 * Every workspace's scoring quality for /ops/quality: AI verdict and interview outcome counts over the last 30 days
 * (AIV-P1-127), and calibration agreement and overridden decisions by month for six months (AIV-P5-024). Counts only,
 * each workspace read in its own withWorkspace(<it>) as the app role (ADR-012 point 6), with its name. Never a
 * candidate, member, job, competency, score or reason. Checks the policy itself too.
 */
export async function qualityReads(now = new Date()): Promise<(WorkspaceQuality & WorkspaceRanking)[]> {
  await platformOperator('quality.view');
  const signals = (quality ??= createQualitySignals(getDb()));
  const decided = (overrides ??= createOverrideReads(getDb()));
  const since = qualitySince(now);
  const from = qualityMonths(now).since;
  const all = await allWorkspaces();
  const read: (WorkspaceQuality & WorkspaceRanking)[] = [];
  // 4 workspaces at a time, one read each, so a long list never holds the pool (as catalogueUsage).
  for (let i = 0; i < all.length; i += 4)
    read.push(
      ...(await Promise.all(
        all.slice(i, i + 4).map(async ({ id, name }) => ({
          id,
          name,
          counts: await signals.countsFor(id, since),
          agreement: await signals.agreementFor(id, from),
          overrides: await decided.overridesFor(id, from),
        })),
      )),
    );
  return read;
}

// 4 workspaces at a time, one read after another each, so a long list never holds the pool (as qualityReads).
async function fourAtATime<T, R>(items: readonly T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += 4) out.push(...(await Promise.all(items.slice(i, i + 4).map(read))));
  return out;
}

let releases: { runs: ReturnType<typeof createMappingRunReads>; effects: ReleaseEffects } | undefined;

/**
 * Every workspace's count of what each prompt or model release moved, and of how often a person corrected each prompt
 * version's answers (AIV-P2-252). A release is the first mapping run on a version on the platform; nobody types a marker. Counts only,
 * each workspace read in its own withWorkspace(<it>) as the app role (ADR-012 point 6), with its name: the audit log
 * gives the changed items as ids and times and the run behind each result, the evidence module the runs as ids and
 * times, and the assessment module the counts. Never a candidate, job or score; fewer than 5 people read "too few". Checks the policy itself too.
 */
export async function releaseReads(): Promise<
  { id: string; name: string; releases: ReleaseMoves[]; overrides: OverrideCounts[] }[]
> {
  await platformOperator('quality.view');
  const { runs, effects } = (releases ??= {
    runs: createMappingRunReads(getDb()),
    effects: createReleaseEffects(getDb()),
  });
  const all = await allWorkspaces();
  // shortcut: every workspace's runs are held at once, as ids and times, to date each version's first run on the
  // platform; fine up to a few hundred workspaces (ADR-012 point 6), upgrade with aivera_ops.
  const facts = await fourAtATime(all, async ({ id, name }) => {
    const changed = await getAudit().listSubjectsOf(id, 'evidence.level_changed');
    const found = await runs.factsFor(
      id,
      changed.map((entry) => ({ itemId: entry.subjectId, at: entry.occurredAt })),
    );
    const causes = await getAudit().listScoreCauses(id, 'evidence');
    return {
      id,
      name,
      ...found,
      causes: causes.map((cause) => ({ resultId: cause.resultId, mappingId: cause.causeId })),
    };
  });
  const first = new Map<string, { promptVersion: string; model: string; at: Date }>();
  for (const { promptVersion, model, createdAt: at } of facts.flatMap((f) => f.runs)) {
    const key = `${promptVersion} ${model}`;
    const seen = first.get(key);
    if (!seen || at < seen.at) first.set(key, { promptVersion, model, at });
  }
  const firstRuns = [...first.values()];
  return fourAtATime(facts, async ({ id, name, runs: mapped, changes, causes }) => ({
    id,
    name,
    ...(await effects.effectsFor(id, { runs: mapped, changes, causes, firstRuns })),
  }));
}

/** Every workspace's id and name, for the workspace picker of /ops/ai (AIV-P2-253): platform metadata only. */
export async function aiWorkspaces(): Promise<{ id: string; name: string }[]> {
  await platformOperator('quality.view');
  return (await allWorkspaces()).map(({ id, name }) => ({ id, name })).toSorted((a, b) => a.name.localeCompare(b.name));
}

const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/**
 * Every workspace's AI ledger rows since `before` (a UTC day, the start of the period before the one shown), and its
 * verdicts on AI output in the period (`since`) and from `before` on, for /ops/ai (AIV-P2-253). Counts only, each
 * workspace read in its own withWorkspace(<it>) as the app role (ADR-012 point 6), with its name. Never a candidate,
 * member, job or text. Checks the policy itself too.
 */
export async function aiQualityReads(period: { since: Date; before: Date }): Promise<
  {
    id: string;
    name: string;
    use: AiCallUse;
    feedback: WorkspaceQuality['counts']['feedback'];
    feedbackFromBefore: WorkspaceQuality['counts']['feedback'];
  }[]
> {
  await platformOperator('quality.view');
  const ledger = createAiCallReads(getDb());
  const signals = (quality ??= createQualitySignals(getDb()));
  return fourAtATime(await allWorkspaces(), async ({ id, name }) => ({
    id,
    name,
    use: await ledger.useFor(id, utcDay(period.before)),
    feedback: (await signals.countsFor(id, period.since)).feedback,
    feedbackFromBefore: (await signals.countsFor(id, period.before)).feedback,
  }));
}

/**
 * Every workspace's AI ledger rows since `before`, with how many people-and-jobs were mapped, packs decided and hires
 * recorded since `since`, for the cost section of /ops/ai (AIV-P2-253). Counts only, each workspace in its own withWorkspace(<it>) (ADR-012 point 6). Checks the policy itself too.
 */
export async function aiCostReads(period: {
  since: Date;
  before: Date;
}): Promise<{ id: string; name: string; use: AiCallUse; assessed: number; packs: number; hires: number }[]> {
  await platformOperator('quality.view');
  const ledger = createAiCallReads(getDb());
  const { runs } = (releases ??= {
    runs: createMappingRunReads(getDb()),
    effects: createReleaseEffects(getDb()),
  });
  const decided = (overrides ??= createOverrideReads(getDb()));
  return fourAtATime(await allWorkspaces(), async ({ id, name }) => ({
    id,
    name,
    use: await ledger.useFor(id, utcDay(period.before)),
    assessed: await runs.assessedSince(id, period.since),
    ...(await decided.decidedFor(id, period.since)),
  }));
}

/** The scoring quality alert lines (AIV-P5-024). Checks the policy itself too. */
export async function alertLines(): Promise<AlertLines> {
  await platformOperator('quality.view');
  return getPlatformSettings().alertLines();
}

/** Stores new alert lines as the signed-in operator, with their reason, audited. Changes no score. */
export async function setAlertLines(lines: AlertLineChanges, reason: string): Promise<void> {
  const { userId } = await platformOperator('quality.run');
  await getPlatformSettings().setAlertLines({ operatorId: userId, lines, reason });
}

/**
 * Every workspace's waiting work and email send log as numbers, for /ops/health (AIV-P5-023), each workspace read in its
 * own withWorkspace(<it>) as the app role (ADR-012 point 6), with its name. Never a recipient, subject, candidate or job.
 * Checks the policy itself too.
 */
export async function healthReads(now = clock()): Promise<HealthReads> {
  await platformOperator('events.requeue');
  const backlog = createEvidenceBacklog(getDb());
  const emails = createEmailDeliveryCounts(getDb());
  const since = new Date(now.getTime() - HEALTH_DAYS * 86_400_000);
  // Today in the Gulf, which has no daylight saving.
  const dayStart = new Date(`${gulfDay(now)}T00:00:00+04:00`);
  const window = {
    now,
    since,
    recentSince: new Date(now.getTime() - RECENT_MINUTES * 60_000),
    dayStart,
    dayEnd: new Date(dayStart.getTime() + 86_400_000),
  };
  const dueBefore = new Date(now.getTime() - EMAIL_STUCK_MINUTES * 60_000);
  const all = await allWorkspaces();
  const workspaces: HealthReads['workspaces'] = [];
  // 2 at a time, one query chain each: half of the web pool's 4 (POOLS.web.main), so other requests are still served.
  // shortcut: one scoped read per workspace on every load; fine up to a few hundred (ADR-012 point 6).
  for (let i = 0; i < all.length; i += 2)
    workspaces.push(
      ...(await Promise.all(
        all.slice(i, i + 2).map(async ({ id, name, status }) => {
          const work = await backlog.countsFor(id, window);
          const paused = status === 'suspended';
          return { id, name, paused, ...work, emails: await emails.countsFor(id, since, dueBefore) };
        }),
      )),
    );
  return {
    appReady: !(await databaseDown()),
    credalentEmails: await emails.countsForCredalent(since, dueBefore),
    workspaces,
  };
}

let editor: CatalogueEditor | undefined;
// The catalogue editor (AIV-P2-045, ADR-013 point 15): only this file calls its writes (operator-only-writes).
const catalogueEditor = () => (editor ??= createCatalogueEditor(getDb(), getAudit()));

/** The latest published catalogue and the open draft, for /ops/master-data. Checks the policy itself too. */
export async function catalogueEditorView(): Promise<CatalogueEditorView> {
  await platformOperator('master_data.view');
  return catalogueEditor().getEditor();
}

/**
 * The master data saves as the signed-in operator (AIV-P2-045, 136). Each save publishes a version at once, so each
 * needs `master_data.publish` (ADR-029 point 6) and goes through `guarded`: a role that needs a second person only asks
 * (the answer is `'waiting'`, nothing is live), and the save is applied, as the operator who asked, when a different
 * operator agrees (AIV-P2-200). The input is validated again by the jobs module; each save is audited in the platform
 * log. Throws `CatalogueError` from the contract.
 */
export const saveCataloguePack = (input: DraftPackInput) => guarded('master_data.publish', 'pack', input);

export const saveCatalogueCompetency = (input: DraftCompetencyInput) =>
  guarded('master_data.publish', 'competency', input);

export const saveCatalogueJobType = (input: DraftJobTypeInput) => guarded('master_data.publish', 'jobType', input);

/** Adds a job family or edits its label (AIV-P1-556). */
export const saveCatalogueFamily = (input: DraftFamilyInput) => guarded('master_data.publish', 'family', input);

/** Places a job type, as a role, in a family (AIV-P1-556). */
export const saveCatalogueRoleFamily = (input: DraftRoleFamilyInput) =>
  guarded('master_data.publish', 'roleFamily', input);

/** Adds or edits a skill with its aliases and links; with `proposalId` it approves that queue proposal (AIV-P1-558). */
export const saveCatalogueSkill = (input: DraftSkillInput) => guarded('master_data.publish', 'skill', input);

/** Adds or edits a platform competency with its linked skills (AIV-P1-683). */
export const saveCataloguePlatformCompetency = (input: DraftPlatformCompetencyInput) =>
  guarded('master_data.publish', 'platformCompetency', input);

/** Merges a queue proposal into a skill as an alias (AIV-P1-558). */
export const mergeCatalogueSkillProposal = (input: AddSkillAliasInput) =>
  guarded('master_data.publish', 'skillAlias', input);

let review: SkillReview | undefined;
// The skills review queue (AIV-P1-558): listing and rejecting are only for /ops, so they are called from this file.
const skillReview = () => (review ??= createSkillReview(getDb(), getAudit()));

/** The proposals waiting for an operator, oldest first (AIV-P1-558). Checks the policy itself too. */
export async function pendingSkillProposals(): Promise<SkillProposal[]> {
  await platformOperator('master_data.view');
  return skillReview().listPending();
}

/** One proposal, pending or decided; null when there is none. Checks the policy itself too. */
export async function skillProposalById(id: string): Promise<SkillProposal | null> {
  await platformOperator('master_data.view');
  return skillReview().getProposal(id);
}

/** Rejects a proposal with the operator's reason (AIV-P1-558). Throws `ProposalError`. */
export async function rejectSkillProposal(input: RejectProposalInput): Promise<void> {
  const { userId } = await platformOperator('master_data.edit');
  await skillReview().rejectProposal(userId, input);
}

/** Moves a definition along its lifecycle with the operator's reason (AIV-P1-555), through `guarded` as the saves are. */
export const setCatalogueEntryState = (input: EntryStateInput) => guarded('master_data.publish', 'entryState', input);

/** The published catalogue as a file of `scope` (AIV-P1-567): definitions only, with its version number. */
export async function exportCatalogue(scope: FileScope): Promise<CatalogueFile> {
  await platformOperator('master_data.view');
  return catalogueFile((await catalogueEditor().getEditor()).published, scope);
}

/** What importing `file` would change against the published version, with nothing saved (AIV-P1-567). */
export async function previewCatalogueImport(file: CatalogueFile) {
  const { userId } = await platformOperator('master_data.edit');
  const { version } = (await catalogueEditor().getEditor()).published;
  return { version, changes: await catalogueEditor().live.previewCatalogueImport(userId, { version, file }) };
}

/**
 * Imports `file` as one new catalogue version with the operator's reason (AIV-P1-567): all of it or none. `version` is
 * the published version the preview showed. Through `guarded`, as the saves are: `'waiting'` when a second person must
 * agree first. Throws `CatalogueError` or `CatalogueImportError` from the contract.
 */
export const importCatalogue = (input: { version: number; reason: string; file: CatalogueFile }) =>
  guarded('master_data.publish', 'import', input);

let usage: CatalogueUsageReads | undefined;

/**
 * Where each definition is used, added up over every workspace (AIV-P1-555, ADR-012 point 6): each workspace is read in
 * its own withWorkspace(<it>) as the app role and only counts come back, never a workspace, job or candidate name.
 * Checks the policy itself too.
 */
export async function catalogueUsage(): Promise<CatalogueUse> {
  await platformOperator('master_data.view');
  const usageReads = (usage ??= createCatalogueUsage(getDb()));
  const { published } = await catalogueEditor().getEditor();
  const names = published.competencies.map((c) => c.name);
  // shortcut: one scoped read per workspace on every master data page, 4 at a time so a long list never holds the
  // pool (dev ran out of connections, 10 Dec 2026); cache or aggregate in SQL once there are a few hundred workspaces.
  const all = await allWorkspaces();
  const perWorkspace: Awaited<ReturnType<CatalogueUsageReads['workspaceUse']>>[] = [];
  for (let i = 0; i < all.length; i += 4)
    perWorkspace.push(...(await Promise.all(all.slice(i, i + 4).map(({ id }) => usageReads.workspaceUse(id, names)))));
  return mergeUse(perWorkspace, published);
}

/** The live version's eval state (AIV-P2-048, 136). Checks the policy itself too. */
export async function catalogueDraftEval(): Promise<DraftEval> {
  await platformOperator('quality.view');
  return catalogueEditor().getLiveEval();
}

/** Past eval runs with who asked for each. Checks the policy itself too. */
export async function catalogueEvalRuns(): Promise<(EvalRunRecord & { requesterName: string | null })[]> {
  await platformOperator('quality.view');
  const runs = await catalogueEditor().listEvalRuns();
  const ids = [...new Set(runs.map((r) => r.requestedBy))].filter((id) => id !== SEED_ACTOR);
  const names = new Map(await Promise.all(ids.map(async (id) => [id, await nameOf(id)] as const)));
  return runs.map((r) => ({ ...r, requesterName: names.get(r.requestedBy) ?? null }));
}

/** "Run the eval" on the draft as the signed-in operator (AIV-P2-048), audited. Throws `CatalogueError`. */
export async function requestCatalogueEval(input: EvalRequestInput): Promise<void> {
  const { userId } = await platformOperator('quality.run');
  await catalogueEditor().requestEval(userId, input);
}

/** A version's publisher by display name, or email when they have none; null for the seed or an unknown id. */
const publisherName = async (publishedBy: string) => (publishedBy === SEED_ACTOR ? null : nameOf(publishedBy));

/** A user's display name, or their email when they have none; null for an unknown id. Callers check the policy. */
const nameOf = async (userId: string) => {
  const user = await getIdentity().getUser(userId);
  return user ? user.displayName?.trim() || user.email : null;
};

/**
 * One page of published catalogue versions, newest first, with each publisher's name (AIV-P2-050). Platform metadata
 * only; read-only. Checks the policy itself too. A `ZodError` for a page that is not a positive integer.
 */
export async function listCatalogueVersions(page: number): Promise<{ total: number; rows: VersionRow[] }> {
  await platformOperator('master_data.view');
  const { total, rows } = await catalogueEditor().listVersions(page);
  return {
    total,
    rows: await Promise.all(rows.map(async (row) => ({ ...row, publisherName: await publisherName(row.publishedBy) }))),
  };
}

/** Published catalogue version `version` with its diff, or null when none has it (AIV-P2-050). Checks the policy too. */
export async function getCatalogueVersion(
  version: number,
): Promise<(Omit<CatalogueVersionDetail, 'summary'> & { summary: VersionRow }) | null> {
  await platformOperator('master_data.view');
  const detail = await catalogueEditor().getVersion(version);
  return (
    detail && {
      ...detail,
      summary: { ...detail.summary, publisherName: await publisherName(detail.summary.publishedBy) },
    }
  );
}

/**
 * Another operator's display name, or their email when they have none, for "Theo Platform changed this draft."; null
 * for an unknown id. Only ever one operator, never a list (ADR-012 point 1). Checks the policy too.
 */
export async function operatorName(userId: string): Promise<string | null> {
  await platformOperator('console.open');
  return nameOf(userId);
}

/**
 * The operator team for /ops/team and its roles page (AIV-P2-201): each person's role, when a second factor was last
 * proven and when they were last active, with their display name from identity. Employees' names and emails, never a
 * candidate's or a customer's: for the roles that manage the team only. Checks the policy itself too.
 */
export async function teamList(): Promise<{ rows: TeamRow[]; now: Date; emails: boolean }> {
  const { userId, role: mine } = await platformOperator('team.manage');
  const [members, invitations] = await Promise.all([getOperatorTeam().list(), teamConsole().invitations()]);
  const ids = members.flatMap((member) => (member.userId ? [member.userId] : []));
  const [names, active, inviters] = await Promise.all([
    Promise.all(ids.map(async (id) => [id, (await getIdentity().getUser(id))?.displayName?.trim() || null] as const)),
    getIdentity().lastActive(ids),
    Promise.all([...new Set(invitations.map((i) => i.invitedBy))].map(async (id) => [id, await nameOf(id)] as const)),
  ]);
  const nameOfUser = new Map(names);
  const invitedBy = new Map(inviters);
  const now = clock();
  const rows: TeamRow[] = members.map(({ id, email, role, paused, mfaAt, userId: member, configured }) => ({
    key: id,
    name: (member ? nameOfUser.get(member) : null) ?? null,
    email,
    role,
    paused,
    mfaAt,
    lastActiveAt: (member ? active.get(member) : null) ?? null,
    you: member === userId,
    // A configured Owner who has not signed in has no row yet: their key is their email, which no address may carry.
    openId: configured && member === null ? null : id,
  }));
  // The invitations not accepted yet (AIV-P2-202), after the team: who sent each, when, and whether its link ran out.
  for (const { id, email, role, invitedBy: by, createdAt, lastDay, usable } of invitations)
    rows.push({
      key: id,
      name: null,
      email,
      role,
      paused: false,
      mfaAt: null,
      lastActiveAt: null,
      you: false,
      openId: null,
      invited: { by: invitedBy.get(by) ?? null, at: createdAt, ...invitationMay(mine, role, usable, lastDay) },
    });
  // The server's time, so "today" reads the same on the server and in the browser.
  return { rows, now, emails: getNotifications() !== null };
}

let teamAdmin: TeamConsoleContract | undefined;
/**
 * What the console does to the operator team (AIV-P2-202, AIV-P2-203), with a removed person's open support requests
 * handed over in the removal's transaction. The module checks the team rules for the person who acts; every function
 * below checks the policy first.
 */
const teamConsole = (): TeamConsoleContract =>
  (teamAdmin ??= createTeamConsole(getDb(), getAudit(), {
    configuredOwners: () => env().platformOperators,
    now: clock,
    handOver: (tx, input) => supportConsole().handOver(tx, input),
  }));

/**
 * What the caller may do to a pending invitation, by the team rules the module applies again: an Admin is offered
 * nothing on an Owner invitation, and nobody "Send again" on an Owner invitation whose link no longer works, nor on one
 * whose last day has passed (it is invited again with a new day). `usable`: the link works now (in its 7 days, its
 * inviter still able to invite, its last day ahead); the list says "link ended" otherwise.
 */
function invitationMay(mine: OperatorRole, role: OperatorRole, usable: boolean, lastDay: string | null) {
  const may = (action: 'resend' | 'take_back') =>
    !('refused' in teamRule({ userId: '', role: mine }, action, { userId: null, role, configured: false }));
  const dayPassed = lastDay !== null && lastDay < clock().toISOString().slice(0, 10);
  return {
    expired: !usable,
    may: { sendAgain: may('resend') && !resendNeedsAsking(role, usable) && !dayPassed, takeBack: may('take_back') },
  };
}

/** The operator an email of the team is from: named in it, and its replies go to their work email. */
const teamSender = (by: Asker) => ({
  name: by.name,
  shortName: by.name.split(' ')[0] ?? by.name,
  email: by.email,
  workspace: 'Credalent',
});

/** The accept page's address for a link: the token in the query string only, which telemetry strips. */
const inviteLink = (origin: string, token: string) => `${origin}/invite/team?${new URLSearchParams({ token })}`;

/** The invitation email, queued in the invitation's own transaction; undefined where sending is off. */
function invitationEmail(by: Asker) {
  const outbound = getNotifications();
  if (!outbound) return undefined;
  return (tx: Tx, invitation: OperatorInvitation, token: string) =>
    queueOperatorEmail(outbound.notifications, tx, {
      template: 'operator-invitation',
      to: invitation.email,
      causedBy: invitation.id,
      sender: teamSender(by),
      data: {
        role: invitation.role,
        // A time inside the last UTC day, so the email names that day in any reader's zone east of it.
        lastDay: invitation.lastDay ? new Date(`${invitation.lastDay}T12:00:00.000Z`) : null,
        expiresAt: invitation.expiresAt,
        link: inviteLink(outbound.origin, token),
      },
    });
}

/** Where sending is off, a new link is given once to copy (as workspace invitations are); it is never stored or logged. */
const copyLink = (token: string | null) =>
  token !== null && getNotifications() === null ? inviteLink(env().AUTH_URL ?? '', token) : null;

async function inviteAs(by: Asker, input: InviteInput, options: TeamOptions): Promise<InvitedPerson[]> {
  const withLink = invitationEmail(by);
  const invited = await teamConsole().invite(
    { actorId: by.userId, ...input },
    { ...options, ...(withLink && { withLink }) },
  );
  return invited.map(({ invitation, token }) => ({
    email: invitation.email,
    link: copyLink(token),
    sent: token !== null,
  }));
}

async function changeRoleAs(by: Asker, input: { operatorId: string; role: OperatorRole }, options: TeamOptions) {
  const outbound = getNotifications();
  await teamConsole().changeRole(
    { actorId: by.userId, ...input },
    {
      ...options,
      // "Your role changed", queued with the change; where sending is off the person is simply not emailed.
      ...(outbound && {
        told: (tx, person) =>
          queueOperatorEmail(outbound.notifications, tx, {
            template: 'operator-role-changed',
            to: person.email,
            causedBy: person.id,
            sender: teamSender(by),
            data: { from: person.role, to: input.role, link: `${outbound.origin}/ops` },
          }),
      }),
    },
  );
}

/** A person on the team by their row's id: the name they gave, else their work email; null when they are gone. */
async function personName(operatorId: string): Promise<string | null> {
  const person = await teamConsole().person(operatorId);
  return person && ((person.userId ? await nameOf(person.userId) : null) ?? person.email);
}

/**
 * "Add people" (AIV-P2-202): one invitation per address, each with a single-use link valid 7 days, emailed in the same
 * transaction, or given back once to copy where sending is off. An Owner invitation is only asked for (`'waiting'`):
 * nothing is sent until a second Owner agrees. 403 for a role that may not invite, and for an Admin inviting an Owner.
 * Throws `OperatorError` (`already_on_team`, `owner_no_last_day`). Input is validated by the caller.
 */
export const inviteOperators = (input: InviteInput) =>
  guarded(input.role === 'owner' ? 'team.owner' : 'team.manage', 'teamInvite', input);

/** "Send again": a new link for a waiting invitation, the old one ends; emailed, or given once to copy. */
export async function resendOperatorInvitation(invitationId: string): Promise<InvitationResult> {
  const operator = await platformOperator('team.manage');
  const { token } = await teamConsole().resendInvitation(
    { actorId: operator.userId, invitationId },
    invitationEmail(operator),
  );
  return { ok: true, link: copyLink(token) };
}

/** "Take back": the invitation's link stops working at once. */
export async function takeBackOperatorInvitation(invitationId: string): Promise<void> {
  const { userId } = await platformOperator('team.manage');
  await teamConsole().takeBackInvitation({ actorId: userId, invitationId });
}

/**
 * One person in the team for /ops/team/[operatorId] (AIV-P2-203): who they are, what the caller may do to them by the
 * team rules, the open support requests they hold with who could take them, and their last entries in the platform
 * audit log (what and when only). Null when nobody on the team has this id. Employees' data: for the roles that manage
 * the team only. Checks the policy itself too.
 */
export async function teamPerson(operatorId: string): Promise<TeamPersonFacts | null> {
  const actor = await platformOperator('team.manage');
  const person = await teamConsole().person(operatorId);
  if (!person) return null;
  const { id, email, role, paused, lastDay, configured, userId, joinedAt } = person;
  const [requests, name, held, team, lately] = await Promise.all([
    getApprovals().waiting(),
    userId ? nameOf(userId) : null,
    userId ? supportConsole().heldBy(userId) : [],
    platformTeam(),
    userId ? getAudit().listPlatformEntries({ actorId: userId, pageSize: 5 }) : { entries: [] },
  ]);
  // What already waits about them (AIV-P2-237): every role asked is its own request.
  const asked = requests.flatMap((request) => {
    const change = storedChange(request.input);
    const input = change?.input as { operatorId?: string; role?: OperatorRole } | undefined;
    return change && input?.operatorId === id ? [{ kind: change.kind, role: input.role }] : [];
  });
  return {
    id,
    name: name === email ? null : name,
    email,
    role,
    paused,
    lastDay,
    configured,
    you: userId === actor.userId,
    joinedAt,
    signedIn: userId !== null,
    waiting: {
      roles: asked.flatMap(({ kind, role: to }) => (kind === 'teamRole' && to ? [to] : [])),
      remove: asked.some(({ kind }) => kind === 'teamRemove'),
    },
    may: personMay({ userId: actor.userId, role: actor.role }, { userId, role, configured, paused, lastDay }),
    held: held.map((request) => request.number),
    receivers: team
      .filter((member) => member.id !== userId)
      .map(({ id: receiver, name: named }) => ({ id: receiver, name: named })),
    lately: lately.entries.map((entry) => ({ id: entry.id, action: entry.action, at: entry.occurredAt })),
    userId,
    now: clock(),
    emails: getNotifications() !== null,
  };
}

/** The role a person holds now, to pick the action a change to them needs; 404-like refusal when they are gone. */
async function ownerInvolved(operatorId: string, role?: OperatorRole): Promise<boolean> {
  const person = await teamConsole().person(operatorId);
  if (!person) throw new OperatorError('not_found');
  return person.role === 'owner' || role === 'owner';
}

/**
 * "Save the change" on a person's role (AIV-P2-203), with "your role changed" emailed in the same transaction where
 * sending is on. Making or unmaking an Owner needs `team.owner`, so it is only asked for (`'waiting'`) until a second
 * Owner agrees. 403 for a role that may not, for an Admin acting on an Owner, for one's own role and for an Owner named
 * in configuration. Throws `OperatorError` (`not_found`, `unchanged`, `two_owners`).
 */
export async function changeOperatorRole(operatorId: string, role: OperatorRole) {
  await platformOperator('team.manage');
  const action = (await ownerInvolved(operatorId, role)) ? 'team.owner' : 'team.manage';
  return guarded(action, 'teamRole', { operatorId, role });
}

/** "Pause access" and "Resume access": a paused person's next request is refused; resuming gives the same role back. */
export async function pauseOperator(operatorId: string, paused: boolean): Promise<void> {
  const { userId } = await platformOperator('team.manage');
  await teamConsole().setPaused({ actorId: userId, operatorId, paused });
}

/** "Save the last day": sets or clears the UTC day a person's access ends by itself; an Owner has none. */
export async function setOperatorLastDay(operatorId: string, lastDay: string | null): Promise<void> {
  const { userId } = await platformOperator('team.manage');
  await teamConsole().setLastDay({ actorId: userId, operatorId, lastDay });
}

/** "Sign out everywhere": every session of the person, in any browser, is refused from its next request (#1199). */
export async function signOutOperator(operatorId: string): Promise<boolean> {
  const { userId } = await platformOperator('team.manage');
  return teamConsole().signOut({ actorId: userId, operatorId }, (id) => getIdentity().revokeSessions(id));
}

/**
 * "Remove from team" and "Hand over and remove" (AIV-P2-203): the person's open support requests go to `toUserId` and
 * their access ends, in one transaction; with open work and nobody chosen, or a receiver who can no longer take it,
 * nothing changes. Removing an Owner is only asked for (`'waiting'`) until a second Owner agrees. 403 as
 * `changeOperatorRole`. Throws `OperatorError` (`not_found`, `two_owners`, `hand_over_first`, `receiver_gone`).
 */
export async function removeOperator(operatorId: string, toUserId: string | null) {
  await platformOperator('team.manage');
  const action = (await ownerInvolved(operatorId)) ? 'team.owner' : 'team.manage';
  return guarded(action, 'teamRemove', { operatorId, toUserId });
}

/** Whether new sign-ups wait for approval, for the approvals page. Checks the policy itself too. */
export async function approvalRequired(): Promise<boolean> {
  await platformOperator('workspaces.approve');
  return getPlatformSettings().approvalRequired();
}

/** Turns the approval switch on or off as the signed-in operator, audited in the platform log (AIV-P2-039). */
export async function setApprovalRequired(required: boolean, reason: string): Promise<void> {
  const { userId } = await platformOperator('approval_mode.switch');
  await getPlatformSettings().setApprovalRequired({ operatorId: userId, required, reason });
}

/**
 * The billing screens of the console (AIV-P5-039): not found while the pilot runs, which shows no plan, price or limit
 * anywhere. The /ops/billing layout calls it before any page streams, so the status is a real 404. Checks the policy too.
 */
/** Whether the billing screens exist here, for the console's own navigation: they are not found while the pilot runs. */
export const billingScreens = (): boolean => !pilotMode();

export async function billingConsole(action: OperatorPermission): Promise<{ userId: string }> {
  const operator = await platformOperator(action);
  if (pilotMode()) notFound();
  return operator;
}

async function featureMasterFor(): Promise<{ userId: string; master: FeatureMasterContract }> {
  const { userId } = await billingConsole('plans.manage');
  return { userId, master: getFeatureMaster() };
}

export async function listFeatureMaster(): Promise<Feature[]> {
  return (await featureMasterFor()).master.list();
}

/** Adds a feature as the signed-in operator, audited in the platform log. Throws `FeatureError` for a refusal. */
export async function addFeatureToMaster(feature: Feature, reason: string): Promise<void> {
  const { userId, master } = await featureMasterFor();
  await master.addFeature({ operatorId: userId, reason, feature });
}

/** Edits a feature (never its key) as the signed-in operator, audited with before and after. */
export async function editFeatureInMaster(key: string, fields: FeatureFields, reason: string): Promise<void> {
  const { userId, master } = await featureMasterFor();
  await master.editFeature({ operatorId: userId, reason, key, fields });
}

// Countries and VAT (AIV-P5-074): the master holds no personal data and no tenant row, so its reads need no workspace.
async function vatMasterFor(): Promise<{ userId: string; master: VatMasterContract }> {
  const { userId } = await billingConsole('plans.manage');
  return { userId, master: getVatMaster() };
}

/** The countries, every published change with its publisher's name (null: the seed, '': an unknown id), and today. */
export async function countriesAndVat(): Promise<
  Omit<Awaited<ReturnType<VatMasterContract['list']>>, 'rules'> & {
    rules: (VatRecord & { publisher: string | null })[];
    today: string;
    operator: string | null;
  }
> {
  const { userId, master } = await vatMasterFor();
  const { rules, ...rest } = await master.list();
  const ids = [...new Set([userId, ...rules.map((r) => r.publishedBy)])].filter((id) => id !== SEED_ACTOR);
  const names = new Map(await Promise.all(ids.map(async (id) => [id, await nameOf(id)] as const)));
  return {
    ...rest,
    rules: rules.map((r) => ({
      ...r,
      publisher: r.publishedBy === SEED_ACTOR ? null : (names.get(r.publishedBy) ?? ''),
    })),
    today: gulfDay(clock()),
    operator: names.get(userId) ?? null,
  };
}

/** Adds a country in AED, named by its code, as the signed-in operator, audited. Throws `VatError` for a refusal. */
export async function addVatCountry({
  rule,
  ...input
}: Omit<AddCountryInput, 'operatorId' | 'rule'> & {
  rule: Omit<AddCountryInput['rule'], 'label' | 'currency'>;
}): Promise<void> {
  const { userId, master } = await vatMasterFor();
  const label = countryNames()[rule.countryKey] ?? '';
  await master.addCountry({ ...input, operatorId: userId, rule: { ...rule, label, currency: CURRENCY } });
}

/** A new treatment of a country from a later day, as the signed-in operator, audited. */
export async function addVatRate(input: Omit<AddRateInput, 'operatorId'>): Promise<void> {
  const { userId, master } = await vatMasterFor();
  await master.addRate({ ...input, operatorId: userId });
}

/** Retires a country from today, as the signed-in operator, audited. Nothing is deleted. */
export async function retireVatCountry(input: Omit<RetireCountryInput, 'operatorId'>): Promise<void> {
  const { userId, master } = await vatMasterFor();
  await master.retireCountry({ ...input, operatorId: userId });
}

async function plansFor(): Promise<{ userId: string; plans: PlanContract }> {
  const { userId } = await billingConsole('plans.manage');
  return { userId, plans: getPlans() };
}

export async function listPlans(): Promise<Plan[]> {
  return (await plansFor()).plans.list();
}

/** Saves a draft plan as the signed-in operator, audited in the platform log. Throws `PlanError` for a refusal. */
export async function createDraftPlan(fields: PlanFields): Promise<string> {
  const { userId, plans } = await plansFor();
  return plans.createPlan({ operatorId: userId, fields });
}

/** Changes a draft plan as the signed-in operator, audited with before and after. Throws `PlanError` for a refusal. */
export async function changeDraftPlan(input: Omit<EditDraftPlanInput, 'operatorId'>): Promise<void> {
  const { userId, plans } = await plansFor();
  await plans.editDraftPlan({ operatorId: userId, ...input });
}

/** Puts a draft plan on sale as the signed-in operator, with the reason, audited with before and after. */
export async function putPlanOnSale(planId: string, reason: string): Promise<void> {
  const { userId, plans } = await plansFor();
  await plans.putOnSale({ operatorId: userId, planId, reason });
}

/** Marks or unmarks the plan that workspaces with no subscription read, as the signed-in operator (AIV-P5-042). */
export async function changeDefaultPlan(planId: string, isDefault: boolean, reason: string): Promise<void> {
  const { userId, plans } = await plansFor();
  await plans.setDefaultPlan({ operatorId: userId, planId, isDefault, reason });
}

// A subscription is for a workspace or an account that exists. Both answers are metadata only: the directory's summary
// (ADR-012 point 6) and whether an identity user has this id, never a name or an email.
let subscriptions: SubscriptionConsole | undefined;
const subscriptionConsole = (): SubscriptionConsole =>
  (subscriptions ??= createConsoleSubscriptions({
    workspaceExists: async (id) => (await opsReads().workspaces.getSummary(id)) !== null,
    accountExists: async (id) => (await getIdentity().getUser(id)) !== null,
    // The one count of places taken, as the members limit reads it (AIV-P5-070): the active owner, admins and recruiters
    // and the open invitations for those roles (AIV-P2-207, ADR-029 point 12).
    seatsInUse: (id) => withWorkspace(getDb(), id, (tx) => getWorkspaces().seatsUsed({ tx, workspaceId: id })),
  }));

/**
 * How many workspaces have each feature, by key, for the feature master's Workspaces column (AIV-P5-039, AIV-P5-044):
 * bought add-ons and agreed overrides count. Counts only.
 */
export async function countWorkspacesPerFeature(): Promise<Record<string, number>> {
  await billingConsole('plans.manage');
  return subscriptionConsole().workspacesPerFeature();
}

/** The first invoice a workspace subscription would make, computed on the server from the plan. Writes nothing. */
export async function previewWorkspaceSubscription(fields: WorkspaceSubscriptionFields): Promise<FirstInvoice> {
  await billingConsole('subscription.change');
  return subscriptionConsole().previewWorkspaceSubscription(fields);
}

/** Starts a workspace subscription as the signed-in operator, once per `requestKey`, audited in the platform log. */
export async function startWorkspaceSubscription(
  requestKey: string,
  fields: WorkspaceSubscriptionFields,
): Promise<{ id: string }> {
  const { userId } = await billingConsole('subscription.change');
  return subscriptionConsole().createWorkspaceSubscription({ operatorId: userId, requestKey, fields });
}

/**
 * A workspace's subscription today (null without one), the plans it can move to and the clock's Gulf day (AIV-P5-057).
 * Metadata only. Null while the pilot runs, which shows no plan or trial (ADR-023 point 1): no account actions then.
 */
export async function getWorkspaceSubscription(
  workspaceId: string,
): Promise<{ subscription: SubscriptionOverview | null; plans: Plan[]; today: string } | null> {
  const { role } = await platformOperator('workspaces.view');
  // Plans and prices are for the roles that may change a subscription (ADR-029 point 6): others see no account actions.
  if (pilotMode() || !operatorMay(role, 'subscription.change')) return null;
  const [subscription, plans] = await Promise.all([
    subscriptionConsole().subscriptionOf(workspaceId),
    getPlans().list(),
  ]);
  return { subscription, plans, today: gulfDay(clock()) };
}

/** What changing a workspace's plan or seats would do, every amount computed on the server. Writes nothing. */
export async function previewPlanChange(fields: PlanChangeFields): Promise<PlanChangePreview> {
  await billingConsole('subscription.change');
  return subscriptionConsole().previewPlanChange(fields);
}

/** What ending a workspace's subscription on a day would do (AIV-P5-079). Writes nothing. Not found in the pilot. */
export async function previewSubscriptionEnd(fields: EndSubscriptionFields): Promise<EndSubscriptionPreview> {
  await billingConsole('subscription.change');
  return subscriptionConsole().previewEndSubscription(fields);
}

/** Ends a workspace's subscription from a day as the signed-in operator, audited in both logs. Not found in the pilot. */
export async function endWorkspaceSubscription(input: Omit<EndSubscriptionInput, 'operatorId'>): Promise<void> {
  const { userId } = await billingConsole('subscription.change');
  await subscriptionConsole().endSubscription({ ...input, operatorId: userId });
}

/** Who deleted a record, by name, for the console's "Deleted" lists (AIV-P2-240). */
const deleterNames = async (ids: readonly string[]) =>
  new Map(await Promise.all([...new Set(ids)].map(async (id) => [id, await nameOf(id)] as const)));

export type DeletedPlanRow = {
  id: string;
  name: string;
  audience: Plan['audience'];
  at: string;
  by: string | null;
  reason: string;
};

/** The soft-deleted plans (AIV-P2-240), newest first. */
export async function listDeletedPlans(): Promise<DeletedPlanRow[]> {
  const plans = await (await plansFor()).plans.deletedPlans();
  const names = await deleterNames(plans.flatMap((plan) => (plan.deleted ? [plan.deleted.by] : [])));
  return plans
    .toSorted((a, b) => (b.deleted?.at ?? '').localeCompare(a.deleted?.at ?? ''))
    .flatMap(({ id, name, audience, deleted }) =>
      deleted
        ? [
            {
              id,
              name,
              audience,
              at: gulfDay(new Date(deleted.at)),
              by: names.get(deleted.by) ?? null,
              reason: deleted.reason,
            },
          ]
        : [],
    );
}

/** How many workspaces keep the plan, and whether it is the default (which cannot be deleted). Writes nothing. */
export async function previewPlanDeletion(planId: string) {
  return (await plansFor()).plans.previewDeletePlan(planId);
}

export async function removePlan(planId: string, reason: string): Promise<void> {
  const { userId, plans } = await plansFor();
  await plans.deletePlan({ operatorId: userId, planId, reason });
}

export async function restoreDeletedPlan(planId: string, reason: string): Promise<void> {
  const { userId, plans } = await plansFor();
  await plans.restorePlan({ operatorId: userId, planId, reason });
}

export async function previewSubscriptionDeletion(workspaceId: string): Promise<DeleteSubscriptionPreview> {
  await billingConsole('subscription.change');
  return subscriptionConsole().previewDeleteSubscription(workspaceId);
}

export async function deleteWorkspaceSubscription(input: Omit<SubscriptionRemovalInput, 'operatorId'>): Promise<void> {
  const { userId } = await billingConsole('subscription.change');
  await subscriptionConsole().deleteSubscription({ ...input, operatorId: userId });
}

export async function restoreWorkspaceSubscription(input: Omit<SubscriptionRemovalInput, 'operatorId'>): Promise<void> {
  const { userId } = await billingConsole('subscription.change');
  await subscriptionConsole().restoreSubscription({ ...input, operatorId: userId });
}

export async function cancelWorkspaceSubscriptionEnd(input: Omit<CancelEndInput, 'operatorId'>): Promise<void> {
  const { userId } = await billingConsole('subscription.change');
  await subscriptionConsole().cancelSubscriptionEnd({ ...input, operatorId: userId });
}

export type DeletedSubscriptionRow = {
  id: string;
  workspaceId: string;
  customer: string;
  planName: string;
  at: string;
  by: string | null;
  reason: string;
};

/** Deleted subscriptions (AIV-P2-240), newest first, with the workspace's name. Metadata only (ADR-012 point 7). */
export async function listDeletedSubscriptions(company?: string): Promise<DeletedSubscriptionRow[]> {
  await billingConsole('subscription.change');
  const [all, workspaces] = await Promise.all([subscriptionConsole().deletedSubscriptions(), allWorkspaces()]);
  // SAFETY: mutation check: kept every row -> "lists only that company's deleted subscriptions" failed
  const deleted = company ? all.filter((row) => row.workspaceId === company) : all;
  const names = await deleterNames(deleted.map((row) => row.deletedBy));
  const customers = new Map(workspaces.map(({ id, name }) => [id, name]));
  return deleted.map(({ id, workspaceId, planName, deletedAt, deletedBy, reason }) => ({
    id,
    workspaceId,
    // A purged workspace has no name left: its row still says what was deleted.
    customer: customers.get(workspaceId) ?? workspaceId,
    planName,
    at: gulfDay(new Date(deletedAt)),
    by: names.get(deletedBy) ?? null,
    reason,
  }));
}

/** Changes a workspace's plan or seats as the signed-in operator, once per `requestKey`, audited in both logs. */
export async function changeWorkspacePlan(input: Omit<ChangePlanInput, 'operatorId'>): Promise<void> {
  const { userId } = await billingConsole('subscription.change');
  await subscriptionConsole().changePlan({ ...input, operatorId: userId });
}

/** "Give more places" as the card sends it: the key is made when the card opens, `basedOn` is the preview's. */
type PlacesInput = Omit<GivePlacesInput, 'operatorId'>;

const seatsUsed = (workspaceId: string) =>
  withWorkspace(getDb(), workspaceId, (tx) => getWorkspaces().seatsUsed({ tx, workspaceId }));

/**
 * A member as the console names them: the name they gave, else their sign-in email (ADR-029 point 7). `label` is for
 * an email to someone else: the name, or the address masked, never a colleague's whole address.
 */
const personOf = async (userId: string | null) => {
  const user = userId ? await getIdentity().getUser(userId) : null;
  return (
    user && {
      id: user.id,
      name: user.displayName?.trim() || user.email,
      label: personLabel(user),
      email: user.email,
    }
  );
};

const teamPage = (origin: string) => `${origin}/app/settings/members/roles`;

/**
 * The Places card of a company's people page (AIV-P2-205): places used and places it has, for a role that may give
 * places; 403 for any other, so the page asks only for those. Null while the pilot runs (it shows no plan or limit,
 * ADR-023 point 1), and for a workspace with no running subscription or with a change of plan still to come: the card
 * then reads "Not available for this workspace."
 */
export async function companyPlaces(workspaceId: string): Promise<CompanyPlaces | null> {
  const { role } = await platformOperator('places.give');
  if (pilotMode()) return null;
  const subscription = await subscriptionConsole().subscriptionOf(workspaceId);
  if (!subscription || subscription.endsOn || subscription.pending) return null;
  return {
    used: await seatsUsed(workspaceId),
    places: subscription.members,
    alone: !needsSecondPerson(role, 'places.give'),
    // As `placesEmail`: the owner is written to where email leaves and the workspace has an owner.
    tells: getNotifications() !== null && !!(await getWorkspaces().ownerChangeFacts(workspaceId))?.ownerUserId,
    waiting: (await waitingAsk('places', { workspaceId }))?.members ?? null,
  };
}

/**
 * What giving a company this many places would do, computed on the server. The next invoice's amounts are for the roles
 * that see plans and prices (ADR-029 point 6); an Admin reads the places only. Writes nothing. Not found in the pilot.
 * Throws `SubscriptionError`.
 */
export async function previewMorePlaces(workspaceId: string, members: number): Promise<PlacesPreview> {
  const { role } = await platformOperator('places.give');
  if (pilotMode()) notFound();
  const [preview, used] = await Promise.all([
    subscriptionConsole().previewPlaces(workspaceId, members),
    seatsUsed(workspaceId),
  ]);
  return {
    used,
    from: preview.from.members,
    to: preview.to.members,
    basedOn: preview.basedOn,
    amounts: operatorMay(role, 'plans.manage')
      ? { currentNext: preview.currentNext, next: preview.next, renewsOn: preview.renewsOn }
      : null,
  };
}

/** The owner's "your workspace has more places", queued in the change's transaction; undefined where sending is off. */
async function placesEmail(by: Asker, { workspaceId, members, requestKey }: PlacesInput) {
  const email = getNotifications();
  if (!email) return undefined;
  const [facts, summary, subscription] = await Promise.all([
    getWorkspaces().ownerChangeFacts(workspaceId),
    opsReads().workspaces.getSummary(workspaceId),
    subscriptionConsole().subscriptionOf(workspaceId),
  ]);
  const owner = await personOf(facts?.ownerUserId ?? null);
  // A workspace with no owner yet (ADR-029 point 10) has nobody whose plan it is: nobody is written to.
  if (!owner || !summary || !subscription) return undefined;
  return async (tx: Tx) => {
    await email.notifications.queueEmail(
      { tx, workspaceId },
      {
        template: 'places-given',
        to: owner.email,
        causedBy: requestKey,
        sender: { ...teamSender(by), workspace: summary.name },
        data: { from: subscription.members, to: members, link: teamPage(email.origin) },
      },
    );
  };
}

async function givePlacesAs(by: Asker, input: PlacesInput, agreed?: Agreed): Promise<void> {
  // The pilot bills nobody (ADR-023 point 1): no places are given there, also not by a request asked before it began.
  if (pilotMode()) notFound();
  const told = await placesEmail(by, input);
  await subscriptionConsole().givePlaces(
    { ...input, operatorId: by.userId },
    // The agreement and the email in the change's own transaction, before its audit entries.
    agreed || told ? async (tx) => (await agreed?.(tx), await told?.(tx)) : undefined,
  );
}

/**
 * "Give more places" (AIV-P2-205, ADR-029 point 6): more places on the plan the company has, from today, once per
 * `requestKey`, with `changeWorkspacePlan`'s prices, VAT and audit entries; the company's owner is told by email. An
 * operator Owner does it alone; an Admin only asks (`'waiting'`) and nothing changes until a second person agrees.
 * Never fewer places or another plan. Not found in the pilot. Throws `SubscriptionError`.
 */
export async function giveMorePlaces(input: PlacesInput) {
  await billingConsole('places.give');
  return guarded('places.give', 'places', input);
}

/** The owner's email about a change of owner, with the day until which they can stop it, queued in its transaction. */
async function ownerChangeEmail(by: Asker, workspaceId: string, toUserId: string, facts: OwnerChangeFacts | null) {
  const email = getNotifications();
  const summary = await opsReads().workspaces.getSummary(workspaceId);
  if (!email || !facts || !summary) return undefined;
  const [owner, next] = await Promise.all([personOf(facts.ownerUserId), personOf(toUserId)]);
  return async (tx: Tx, { fromUserId, applyAt }: OwnerReplacement) => {
    // SAFETY: the people were read before the lock: an owner who changed since then is not the one this email was
    // written for, and a change the owner is not told of is not stored.
    if (!owner || !next || fromUserId !== owner.id) throw new WorkspaceError('status_conflict');
    await email.notifications.queueEmail(
      { tx, workspaceId },
      {
        template: 'owner-change',
        to: owner.email,
        causedBy: workspaceId,
        sender: { ...teamSender(by), workspace: summary.name },
        data: { person: next.label, applyAt, link: teamPage(email.origin) },
      },
    );
  };
}

async function replaceOwnerAs(by: Asker, input: OwnerInput, agreed?: Agreed): Promise<void> {
  // SAFETY: `company.owner` is nobody's alone (ADR-029 point 6): this runs only once a second person agreed, and that
  // person is the one signed in. The module refuses the same person twice too.
  const second = await platformOperator('company.owner');
  if (!agreed) forbidden();
  const facts = await getWorkspaces().ownerChangeFacts(input.workspaceId);
  const tell = await ownerChangeEmail(by, input.workspaceId, input.toUserId, facts);
  await getWorkspaces().replaceOwner(
    { ...input, askedBy: by.userId, agreedBy: second.userId, ownerCanBeTold: tell !== undefined },
    async (tx, replacement) => (await agreed(tx), await tell?.(tx, replacement)),
  );
}

/**
 * "Change the owner" of a company whose owner has left (AIV-P2-205, ADR-029 points 6 and 10): always only asked
 * (`'waiting'`), and refused to the form when the workspace's own rules refuse it. Once a second person agrees, the
 * owner is told by email and can stop it for 3 days; then the worker makes the chosen admin the owner. 403 for every
 * role but an operator Owner. Throws `WorkspaceError`.
 */
export const changeCompanyOwner = (input: OwnerInput) => guarded('company.owner', 'companyOwner', input);

/**
 * The "Change the owner" card of a company's people page: the owner, the admins who could become it, a change that
 * waits, and why none can be asked for now. Names of the owner and admins only (ADR-029 point 7). For a role that may
 * change a company's owner; 403 for any other, so the page asks only for those. Null for no such workspace.
 */
export async function companyOwnerCard(workspaceId: string): Promise<CompanyOwnerCard | null> {
  await platformOperator('company.owner');
  const facts = await getWorkspaces().ownerChangeFacts(workspaceId);
  if (!facts) return null;
  const admins = (await Promise.all(facts.adminIds.map(personOf))).flatMap((p) =>
    p ? [{ id: p.id, name: p.name }] : [],
  );
  const first = facts.adminIds[0];
  const asked = await waitingAsk('companyOwner', { workspaceId });
  return {
    admins,
    waiting: facts.waiting && {
      to: (await personOf(facts.waiting.toUserId))?.name ?? null,
      applyAt: facts.waiting.applyAt,
    },
    // Asked of any admin: what refuses every choice (no owner, a change waiting, no email) shows before one is made.
    unavailable: ownerChangeRefusal(facts, first ?? '', getNotifications() !== null),
    waitDays: OWNER_CHANGE_WAIT_DAYS,
    asked: asked !== null,
    askedFor: admins.find((a) => a.id === asked?.toUserId)?.name ?? null,
  };
}

/**
 * What agreeing to a change of a company would do, for the second person (AIV-P2-205), read now: the places before and
 * after with what the next invoice becomes, or who the owner is, when they were last active and who would replace
 * them. `refused` when the change would no longer go through.
 */
async function companyPreview<K extends 'places' | 'companyOwner'>(
  kind: K,
  input: InputOf<K>,
): Promise<RequestPreview> {
  const none = { changes: null, refused: false };
  try {
    if (kind === 'places') {
      const { workspaceId, members, basedOn } = input as PlacesInput;
      // The pilot gives no places (ADR-023 point 1): a request from before it began would no longer go through.
      if (pilotMode()) return { ...none, refused: true };
      const places = await previewMorePlaces(workspaceId, members);
      return places.basedOn === basedOn ? { ...none, places } : { ...none, refused: true };
    }
    const { workspaceId, toUserId } = input as OwnerInput;
    const facts = await getWorkspaces().ownerChangeFacts(workspaceId);
    if (!facts || ownerChangeRefusal(facts, toUserId, getNotifications() !== null)) return { ...none, refused: true };
    const [owner, next] = await Promise.all([personOf(facts.ownerUserId), personOf(toUserId)]);
    const active = owner ? await getIdentity().lastActive([owner.id]) : null;
    return {
      ...none,
      owner: {
        current: owner && { name: owner.name, lastActiveAt: active?.get(owner.id) ?? null },
        next: next?.name ?? null,
        waitDays: OWNER_CHANGE_WAIT_DAYS,
      },
    };
  } catch (error) {
    if (!(error instanceof SubscriptionError)) throw error;
    return { ...none, refused: true };
  }
}

/** Extends a workspace's trial as the signed-in operator, audited in both logs. Not found while the pilot runs. */
export async function extendWorkspaceTrial(input: Omit<ExtendTrialInput, 'operatorId'>): Promise<void> {
  const { userId } = await billingConsole('trial.extend');
  await getWorkspaces().extendTrial({ ...input, operatorId: userId });
}

/** Gives a candidate account Plus for free until its end date, as the signed-in operator, with the reason in the audit log. */
export async function giveComplimentaryPlus(fields: ComplimentaryFields): Promise<void> {
  const { userId } = await billingConsole('subscription.change');
  await subscriptionConsole().grantComplimentaryPlus({ operatorId: userId, fields });
}

/** A platform audit entry with its operator's display name, or null when they have none (AIV-P2-054). */
export type PlatformAuditRow = PlatformEntry & { operatorName: string | null; withheld?: boolean };

// shortcut: the operator filter lists who acted in the newest 500 entries (10 reads of 50); an operator whose last
// action is older is still shown in rows and reachable by URL. Add a distinct-actors read to the audit function when
// the log outgrows it.
const OPERATOR_SCAN_PAGES = 10;

// A billing entry holds prices, in its values and in the operator's reason. The pilot shows neither (ADR-023 point 1), so
// the console then says who did what and when and keeps the rest back; the log itself is untouched. The decision day
// (`business.decision_day_set`) is set in the pilot and holds no price, so it is shown whole.
const BILLING_ENTRY =
  /^(plan|subscription|vat|invoice|finance)\.|^(workspace\.(plan_changed|trial_extended)|billing_details\.changed|business\.month_saved)$/;

/**
 * One page of the platform audit log (AIV-P2-054, ADR-012 point 8), newest first, with each operator's display name by
 * opaque id (never an email), and the operators who appear in the log for the filter. Only platform columns, never
 * candidate data; reading the log is not itself audited. Checks the policy itself too. Throws a ZodError for bad input.
 */
export async function listPlatformAudit(query: PlatformEntryQuery): Promise<{
  rows: PlatformAuditRow[];
  nextCursor: string | null;
  operators: { id: string; name: string }[];
}> {
  const { role } = await platformOperator('audit.read');
  // Prices are for the roles that see plans and prices (ADR-029 point 6), as in the pilot: others see who, what and when.
  const withhold = pilotMode() || !operatorMay(role, 'plans.manage');
  // A company's admin answers and ends support access (AIV-P5-060), its owner stops a change of owner (AIV-P2-205) and
  // its member appeals a moderation decision (AIV-P5-062): their name is for the roles that may see a company's people (ADR-029 point 7). Everyone else reads
  // who did what from the action.
  const customerStep = (entry: PlatformEntry) =>
    !operatorMay(role, 'company.people_view') &&
    /^(?:support_access\.(?:approved|refused|ended)|owner\.change_stopped|moderation\.appealed|privacy\.completed)$/.test(
      entry.action,
    );
  const scanOperators = async () => {
    const ids = new Set<string>();
    let cursor: string | null = null;
    for (let page = 0; page < OPERATOR_SCAN_PAGES; page++) {
      const result = await getAudit().listPlatformEntries(cursor ? { cursor } : {});
      for (const entry of result.entries) if (!customerStep(entry)) ids.add(entry.actorId);
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return ids;
  };
  const [page, actorIds] = await Promise.all([getAudit().listPlatformEntries(query), scanOperators()]);
  // A role that may not see a company's people gets no name for an id it only typed into the address.
  if (query.actorId && operatorMay(role, 'company.people_view')) actorIds.add(query.actorId);
  for (const entry of page.entries) if (!customerStep(entry)) actorIds.add(entry.actorId);
  const names = new Map(
    await Promise.all(
      [...actorIds].map(async (id) => [id, (await getIdentity().getUser(id))?.displayName?.trim() || null] as const),
    ),
  );
  return {
    rows: page.entries.map((entry) => ({
      ...entry,
      operatorName: customerStep(entry) ? null : (names.get(entry.actorId) ?? null),
      ...(withhold && BILLING_ENTRY.test(entry.action) && { note: null, before: null, after: null, withheld: true }),
    })),
    nextCursor: page.nextCursor,
    operators: [...names]
      .flatMap(([id, name]) => (name ? [{ id, name }] : []))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  };
}

// Support (AIV-P2-187, AIV-P2-188, ADR-028 point 3): the console reads requests through the support contract and names
// people here. The contract checks no role, so every function below checks the policy first.
let support: SupportConsole | undefined;
const supportConsole = (): SupportConsole =>
  (support ??= createSupportConsole(getDb(), getAudit(), {
    isActiveMember: activeMemberAsSystem,
    // "Support replied to you", in the reply's own transaction: several answers are one row until the request is opened.
    onTeamReply: (tx, { workspaceId, requestId, askerUserId }) =>
      storeNotification(
        { tx, workspaceId },
        {
          userIds: [askerUserId],
          subject: 'support_reply',
          groupKey: `support_reply:${requestId}`,
          refId: requestId,
          at: clock(),
        },
      ),
    onCandidateReply: supportAnswerEmail,
    // "A problem you follow is fixed", once per follower, in the transaction that stops them following.
    onProblemFixed: (tx, { workspaceId, problemId, userIds }) =>
      storeNotification(
        { tx, workspaceId },
        { userIds, subject: 'problem_fixed', groupKey: `problem_fixed:${problemId}`, refId: problemId, at: clock() },
      ),
    now: clock,
  }));

/** The name a member gave, never an email: a sign-in may have set the email as the name (ADR-028 point 3). */
const memberName = (user: { displayName: string | null } | null) => {
  const name = user?.displayName?.trim();
  return name && !name.includes('@') ? name : null;
};

/** An operator as their colleagues see them: the name they gave, else the start of the sign-in email. */
const colleagueName = (user: { displayName: string | null; email: string }) =>
  memberName(user) ?? user.email.split('@')[0] ?? '';

/**
 * Everyone on the operator team now whose role answers support, with their open requests, the least busy first. Someone
 * who has never signed in has no user yet, so cannot be given a request.
 */
async function platformTeam(): Promise<TeamMember[]> {
  const [users, open] = await Promise.all([
    getOperatorTeam()
      .emailsWhoMay('support.answer')
      .then((emails) => getIdentity().findUsersByEmails(emails)),
    supportConsole().openCounts(),
  ]);
  return users.map((u) => ({ id: u.id, name: colleagueName(u), open: open[u.id] ?? 0 })).toSorted(byLoad);
}

/** Each request with its asker's and company's names and who has it. */
async function supportRows(
  requests: (Omit<SupportRequest, 'text'> & { minutesLeft: number | null })[],
  team: TeamMember[],
): Promise<SupportRow[]> {
  const names = new Map(team.map((m) => [m.id, m.name]));
  const companies = new Map<string, string | null>();
  const rows: SupportRow[] = [];
  // One read after another: ten rows at once would take most of the web app's connection pool.
  for (const r of requests) {
    if (r.workspaceId && !companies.has(r.workspaceId))
      companies.set(r.workspaceId, (await opsReads().workspaces.getSummary(r.workspaceId))?.name ?? null);
    // None for a candidate's question: the console knows only how their account id ends (ADR-028 point 4).
    const asker = r.askerUserId ? await getIdentity().getUser(r.askerUserId) : null;
    // Someone taken off the team, or given another role, may still hold one.
    const former =
      r.assigneeUserId && !names.has(r.assigneeUserId) ? await getIdentity().getUser(r.assigneeUserId) : null;
    rows.push({
      id: r.id,
      number: r.number,
      title: r.title,
      asker: memberName(asker),
      company: (r.workspaceId && companies.get(r.workspaceId)) || null,
      candidate: r.candidate?.ending ?? null,
      subject: r.subject,
      stuck: r.stuck,
      status: r.status,
      waiting: r.waiting,
      minutesLeft: r.minutesLeft,
      assigneeUserId: r.assigneeUserId,
      assigneeName: r.assigneeUserId ? (names.get(r.assigneeUserId) ?? (former ? colleagueName(former) : null)) : null,
    });
  }
  return rows;
}

const problemView = (p: Awaited<ReturnType<SupportConsole['listProblems']>>[number]): SupportProblem => ({
  id: p.id,
  title: p.title,
  text: p.text,
  status: p.status,
  startedAt: p.startedAt,
  openRequests: p.openRequests,
  pendingWorkspaces: p.pendingWorkspaces,
});
const supportProblems = async () => (await supportConsole().listProblems()).map(problemView);

/** One page of the list, least support time left first, with the team's load and today's figures. */
export async function supportQueue(
  query: Pick<SupportQueue, 'filter' | 'page'> & { workspaceId?: string },
): Promise<SupportQueue> {
  const { userId } = await platformOperator('support.answer');
  const [list, team, figures, problems] = await Promise.all([
    supportConsole().listRequests(userId, query),
    platformTeam(),
    supportConsole().todayFigures(),
    supportProblems(),
  ]);
  const { requests, counts, total, page, pageSize } = list;
  const last = Math.ceil(total / pageSize);
  // A page past the end, for example after requests closed, is the last one.
  if (last && page > last) return supportQueue({ ...query, page: last });
  return {
    filter: query.filter,
    page,
    total,
    pageSize,
    counts,
    rows: await supportRows(requests, team),
    team,
    me: userId,
    figures,
    problems,
  };
}

/** How many requests are open, for the console menu; null when it cannot be read, which the menu shows as no count. */
export async function supportOpenCount(): Promise<number | null> {
  const { userId, role } = await platformOperator('console.open');
  // The shell asks for every role; one that does not answer support has no Support item to put a number on.
  if (!operatorMay(role, 'support.answer')) return null;
  return supportConsole()
    .counts(userId)
    .then((counts) => counts.all)
    .catch((error: unknown) => {
      // The error type only: a database error can quote parameters (AGENTS.md 1.2).
      log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'support count failed');
      return null;
    });
}

// The operator bell (AIV-P2-230, ADR-028 point 11): the rules are the ops module's; this wires what they read.
let bellSettings: BellSettingsContract | undefined;
const getBellSettings = () => (bellSettings ??= createBellSettings(getDb(), getAudit()));

/** One reading of the bell's sources, each read at most once and only for a role that is told of it. */
const bell = () =>
  readBell({
    sources: {
      workspaces: () => opsReads().workspaces.listForBell(),
      // With the rights a message itself needs, so nobody is told of a request they could not agree to (AIV-P2-226).
      requests: async () =>
        (await getApprovals().waiting()).map((r) => ({ ...r, alsoNeeds: alsoNeeds(storedChange(r.input)) })),
      support: () => openSupportRequests(getDb()),
      listings: () => listingModeration().flaggedEverywhere(),
      skills: async () => {
        const pending = await skillReview().listPending();
        return { count: pending.length, oldest: pending[0]?.proposedAt ?? null };
      },
      evaluations: () => catalogueEditor().listEvalRuns(),
      entries: (actions, since) => getAudit().listPlatformNews(actions, since),
    },
    billing: billingScreens(),
    onFailed: (kind, error) =>
      log.warn(
        { 'credalent.ops.bell_source': kind, 'error.type': error instanceof Error ? error.name : 'unknown' },
        'operator bell read failed',
      ),
    now: clock,
  });

/** The menu's number (AIV-P2-250): the workspaces to approve; null when they could not be read, or the role approves none. */
const toApprove = (needs: { items: NeedsItem[]; failed: NeedsKind[] }, role: OperatorRole) =>
  needs.failed.includes('approval') || !operatorMay(role, 'workspaces.approve')
    ? null
    : needs.items.filter((item) => item.kind === 'approval').length;

/**
 * The bell's number for the signed-in operator, how many of it are workspaces to approve, and whether something could not be read. Checks the policy itself too.
 */
export async function operatorBellCount(): Promise<{ waiting: number; approvals: number | null; partial: boolean }> {
  const operator = await platformOperator('console.open');
  const needs = await bell().needsYou(operator);
  return {
    waiting: needs.items.length,
    approvals: toApprove(needs, operator.role),
    partial: needs.failed.length > 0,
  };
}

/** An item with the names it may show: the company's, or a support request's number and how a candidate's id ends. */
export type BellNeed = NeedsItem & { company: string | null; number?: string; candidateEnding?: string | null };
export type OperatorBell = {
  needs: BellNeed[];
  news: (NewsItem & { company: string | null })[];
  /** How many of each kind are left out of `needs`. */
  more: Partial<Record<NeedsKind, number>>;
  waiting: number;
  approvals: number | null;
  failed: (NeedsKind | NewsKind)[];
  seenAt: Date | null;
  email: boolean;
  now: Date;
};

/**
 * Opens the signed-in operator's bell: what needs them, the last 30 days, and the time noted so the next opening knows
 * what is new. Never a title, a message, a reason or a person. Changes nothing else. Checks the policy itself too.
 */
export async function openOperatorBell(): Promise<OperatorBell> {
  const operator = await platformOperator('console.open');
  const readAt = clock();
  const read = bell();
  const needs = await read.needsYou(operator);
  const news = await read.goodToKnow(operator);
  const { shown, more } = firstOfEach(needs.items);
  // The names come from the read the trials and approvals use; without it the rows still say what waits.
  const named = [...shown, ...news.items].some((item) => item.workspaceId);
  const companies = new Map(
    (
      (named && (await read.workspaces().catch(failed('bell.names', 'operator bell company names not read')))) ||
      []
    ).map((w) => [w.id, w.name]),
  );
  const unread = [...needs.failed, ...news.failed];
  const company = (id: string | null) => (id && companies.get(id)) || null;
  const rows: BellNeed[] = [];
  // One label after another: the bell takes one connection at a time.
  for (const item of shown) {
    const label =
      item.kind === 'support' &&
      (await supportConsole().labelOf(item.id).catch(failed('bell.request', 'operator bell request number not read')));
    rows.push({ ...item, company: company(item.workspaceId), ...label });
  }
  return {
    needs: rows,
    news: news.items.map((item) => ({ ...item, company: company(item.workspaceId) })),
    more,
    waiting: needs.items.length,
    approvals: toApprove(needs, operator.role),
    failed: unread,
    ...(await getBellSettings().open(operator.userId, unread.length ? null : readAt)),
    now: clock(),
  };
}

/** The signed-in operator's own email switch (AIV-P2-231), audited. Checks the policy itself too. */
export async function setOperatorBellEmail(on: boolean): Promise<void> {
  const { userId } = await platformOperator('console.open');
  await getBellSettings().setEmail(userId, on);
}

/** One request with its conversation (notes too) and its workspace's counts; null when there is none. */
export async function supportRequest(requestId: string): Promise<SupportDetail | null> {
  const { userId, role } = await platformOperator('support.answer');
  const found = await supportConsole()
    .getRequestAsTeam(userId, requestId)
    .catch((error: unknown) => {
      // An id that is no id is as unknown as one nobody has.
      if (error instanceof SupportError && (error.code === 'not_found' || error.code === 'invalid_input')) return null;
      throw error;
    });
  if (!found) return null;
  const { request, messages } = found;
  const [team, facts, problems] = await Promise.all([
    platformTeam(),
    request.workspaceId ? supportFacts(request.workspaceId) : null,
    supportProblems(),
  ]);
  const [row] = await supportRows([request], team);
  if (!row) return null;
  const authors = new Map<string, string | null>();
  for (const { authorUserId, kind } of messages) {
    if (authors.has(authorUserId)) continue;
    const user = await getIdentity().getUser(authorUserId);
    authors.set(authorUserId, kind === 'member' ? memberName(user) : user && colleagueName(user));
  }
  return {
    ...row,
    askerText: request.text,
    createdAt: request.createdAt,
    context: request.context,
    messages: messages.map(({ id, kind, authorUserId, text, createdAt }) => ({
      id,
      kind,
      author: authors.get(authorUserId) ?? null,
      text,
      createdAt,
    })),
    team,
    me: userId,
    // A fixed problem with everyone told is no longer current: the card goes.
    access:
      request.workspaceId && operatorMay(role, 'workspace.look_inside')
        ? await accessPanel(request.workspaceId, userId)
        : null,
    problem: problems.find((p) => p.id === request.problemId) ?? null,
    openProblems: problems.filter((p) => p.status === 'open').map(({ id, title }) => ({ id, title })),
    facts,
  };
}

/** The counts beside a request: numbers and the plan, nothing of what the workspace holds. */
async function supportFacts(workspaceId: string): Promise<SupportDetail['facts']> {
  const [workspace, facts, account] = await Promise.all([
    opsReads().workspaces.getSummary(workspaceId),
    supportConsole().workspaceFacts(workspaceId),
    getWorkspaceSubscription(workspaceId),
  ]);
  return {
    company: workspace?.name ?? null,
    // Undefined where the plan may not be shown (the operator's role, or the pilot): no line, not "No plan".
    plan: account ? (account.subscription?.planName ?? null) : undefined,
    trialEndsOn: workspace?.trialEndsOn ?? null,
    members: workspace?.activeMembers ?? null,
    ...facts,
  };
}

/** Takes it for the signed-in operator, only while nobody has it; otherwise says who does. */
export async function takeSupportRequest(requestId: string): Promise<{ taken: boolean; takenBy: string | null }> {
  const { userId } = await platformOperator('support.answer');
  const { taken, assigneeUserId } = await supportConsole().takeRequest(userId, requestId);
  const holder = !taken && assigneeUserId ? await getIdentity().getUser(assigneeUserId) : null;
  return { taken, takenBy: holder && colleagueName(holder) };
}

/** Passes it to someone on the operator team who answers support; false, changing nothing, for anyone else. */
export async function assignSupportRequest(requestId: string, assigneeUserId: string): Promise<boolean> {
  const { userId } = await platformOperator('support.answer');
  if (!(await platformTeam()).some((m) => m.id === assigneeUserId)) return false;
  await supportConsole().assignRequest(userId, requestId, assigneeUserId);
  return true;
}

/** Every workspace's id and name, for "New request for a customer". */
export async function supportWorkspaces(): Promise<{ id: string; name: string }[]> {
  await platformOperator('support.answer');
  // shortcut: reads every workspace's summary for one list, as the AI-token sort does; search by name once there are
  // a few hundred.
  const { summaries } = await opsReads().workspaces.listSummaries({
    query: '',
    offset: 0,
    limit: Number.MAX_SAFE_INTEGER,
  });
  return summaries.map(({ id, name }) => ({ id, name })).toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Writes a request for a customer. The operator types the member's email, so the console never lists a workspace's
 * members (ADR-012 point 7). Throws `SupportError('not_a_member')` for an email that is no active member's.
 */
export async function createSupportRequestFor({ memberEmail, ...request }: CustomerRequest): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  const [member] = await getIdentity().findUsersByEmails([memberEmail]);
  if (!member) throw new SupportError('not_a_member');
  await supportConsole().createForCustomer(userId, { ...request, memberUserId: member.id });
}

/** "Send, wait for them", or "Send and solve" with `solve`. */
export async function replyToSupportRequest(
  requestId: string,
  message: { key: string; text: string; solve: boolean },
): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().replyAsTeam(userId, requestId, message);
}

/** A note only the team reads. */
export async function noteOnSupportRequest(requestId: string, message: { key: string; text: string }): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().noteAsTeam(userId, requestId, message);
}

export async function solveSupportRequest(requestId: string): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().solveAsTeam(userId, requestId);
}

export async function supportSavedAnswers() {
  await platformOperator('support.answer');
  return supportConsole().listSavedAnswers();
}

export async function saveSupportAnswer(answer: { id: string; title: string; text: string }): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().saveAnswer(userId, answer);
}

export async function removeSupportAnswer(answerId: string): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().removeAnswer(userId, answerId);
}

/** One known problem with its requests; null when there is none. */
export async function supportProblem(problemId: string): Promise<SupportProblemDetail | null> {
  await platformOperator('support.answer');
  const found = await supportConsole()
    .getProblem(problemId)
    .catch((error: unknown) => {
      if (error instanceof SupportError && (error.code === 'not_found' || error.code === 'invalid_input')) return null;
      throw error;
    });
  if (!found) return null;
  const rows = await supportRows(found.requests, []);
  const { problem } = found;
  return {
    id: problem.id,
    title: problem.title,
    text: problem.text,
    status: problem.status,
    startedAt: problem.startedAt,
    openRequests: rows.filter((r) => r.status !== 'closed').length,
    pendingWorkspaces: found.pendingWorkspaces,
    requests: rows.map(({ id, number, title, company, candidate, status }) => ({
      id,
      number,
      title,
      company,
      candidate,
      status,
    })),
  };
}

export async function openSupportProblem(problem: ProblemInput): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().openProblem(userId, problem);
}

export async function groupSupportRequest(requestId: string, problemId: string | null): Promise<void> {
  const { userId } = await platformOperator('support.answer');
  await supportConsole().groupRequest(userId, requestId, problemId);
}

/** "Answer all": the same reply to each request the preview named. */
export async function answerSupportProblem(problemId: string, answer: { text: string; requestIds: string[] }) {
  const { userId } = await platformOperator('support.answer');
  return supportConsole().answerProblem(userId, problemId, answer);
}

export async function fixSupportProblem(problemId: string): Promise<{ failed: number }> {
  const { userId } = await platformOperator('support.answer');
  return supportConsole().fixProblem(userId, problemId);
}

// Support access (AIV-P5-060, ADR-030): the console asks a workspace's admins; only they approve. Nothing of the
// workspace is read through a grant here (the follow-up ticket's).

/** The console's panel: the newest request as it stands, and the admins' names, never their emails. */
async function accessPanel(workspaceId: string, operatorId: string): Promise<SupportAccessPanel> {
  const { access, adminUserIds, canAsk } = await getSupportAccess().console.currentAccess(workspaceId);
  const admins = await Promise.all(adminUserIds.map(async (id) => memberName(await getIdentity().getUser(id))));
  return accessPanelOf(workspaceId, access, operatorId, admins, canAsk);
}

export async function supportAccessPanel(workspaceId: string): Promise<SupportAccessPanel> {
  const { userId } = await platformOperator('workspace.look_inside');
  return accessPanel(workspaceId, userId);
}

export async function askSupportAccess(workspaceId: string, reason: string): Promise<void> {
  const { userId: operatorId } = await platformOperator('workspace.look_inside');
  await getSupportAccess().console.askAccess({ operatorId, workspaceId, reason });
}

/** Asked from a support request: the workspace is the request's own, read here, never taken from the caller. */
export async function askSupportAccessFromRequest(requestId: string, reason: string): Promise<void> {
  const { userId: operatorId } = await platformOperator('workspace.look_inside');
  const { request } = await supportConsole().getRequestAsTeam(operatorId, requestId);
  if (!request.workspaceId) throw new SupportAccessError('not_found');
  await getSupportAccess().console.askAccess({
    operatorId,
    workspaceId: request.workspaceId,
    reason,
    supportRequestId: request.id,
  });
}

export async function takeBackSupportAccess(workspaceId: string): Promise<void> {
  const { userId: operatorId } = await platformOperator('workspace.look_inside');
  await getSupportAccess().console.takeBackAccess({ operatorId, workspaceId });
}

// The setup view (AIV-P5-083, ADR-030 points 3 to 7). Every read below runs on the grant's own transaction, so it takes
// no second connection, the tenant policies apply, and the audit entries are its last statements.

/** Names and emails of the people a section shows; a name a sign-in set to the email counts as none. */
async function setupPeople(tx: Tx, ids: (string | null)[]): Promise<SetupPeople> {
  const users = await getIdentity().getUsers([...new Set(ids.filter((id) => id !== null))], { tx });
  return new Map([...users].map(([id, user]) => [id, { name: memberName(user), email: user.email }]));
}

const SETUP_READS: Record<
  SupportSection,
  (tx: Tx, workspaceId: string, requestId: string | null, jobTypeName: (key: string) => string) => Promise<SetupTable>
> = {
  settings: async (tx, id, _requestId, jobTypeName) =>
    settingsTable(await supportSettingsAsSystem(tx, id), await supportRoundsAsSystem(tx, id), jobTypeName),
  members: async (tx, id) => {
    const members = await supportMembersAsSystem(tx, id);
    return membersTable(
      members,
      await setupPeople(
        tx,
        members.map((m) => m.userId),
      ),
      await supportJobsAsSystem(tx, id),
      await supportClientsAsSystem(tx, id),
    );
  },
  invitations: async (tx, id) => invitationsTable(await supportInvitationsAsSystem(tx, id, clock())),
  jobs: async (tx, id) => {
    const jobs = await supportJobsAsSystem(tx, id);
    const owners = await setupPeople(
      tx,
      jobs.map((job) => job.hiringOwnerUserId),
    );
    return jobsTable(jobs, owners, await supportClientsAsSystem(tx, id));
  },
  guides: async (tx, id) => {
    const guides = await supportGuidesAsSystem(tx, id);
    const approvers = await setupPeople(
      tx,
      guides.map((guide) => guide.approvedBy),
    );
    return guidesTable(guides, approvers, await supportJobsAsSystem(tx, id));
  },
  integrations: async (tx, id) => {
    const teams = await supportTeamsAsSystem(tx, id);
    return integrationsTable(
      await supportSettingsAsSystem(tx, id),
      teams,
      await supportApiKeysAsSystem(tx, id),
      await setupPeople(
        tx,
        teams.map((t) => t.userId),
      ),
    );
  },
  emails: async (tx, id) => emailsTable(await supportDeliveriesAsSystem(tx, id)),
  errors: async (tx, id, requestId) =>
    errorsTable(
      requestId ? await supportErrorContextAsSystem(tx, id, requestId) : null,
      await supportJobsAsSystem(tx, id),
    ),
};

/**
 * One section of a workspace's setup, read under the signed-in operator's own grant and audited. Their role is read
 * again here, so one taken away stops the next read. Throws `SupportAccessError` `not_open`, and reads nothing, without
 * a grant of theirs in force.
 */
export async function supportSetup(
  workspaceId: string,
  section: SupportSection,
): Promise<{ until: Date; table: SetupTable }> {
  const { userId: operatorId } = await platformOperator('workspace.look_inside');
  // Platform data, read before the grant's transaction so that one never waits on a second connection (AIV-P2-061).
  const catalogue = section === 'settings' ? await getCatalogue().getPublishedCatalogue() : null;
  const jobTypeName = (key: string) => (catalogue ? jobTypeLabel(catalogue, key) : key);
  return getSupportAccess().console.readUnderGrant({ operatorId, workspaceId, section }, async (tx, grant) => ({
    until: grant.expiresAt,
    table: await SETUP_READS[section](tx, workspaceId, grant.supportRequestId, jobTypeName),
  }));
}

// Operator messages and automatic rules (AIV-P2-190 to AIV-P2-192). Counts and operator words only: no member, no
// candidate and never who saw or pressed.

const messageReads: BroadcastReads = {
  workspaceIds: async () => (await opsReads().workspaces.listStatuses()).map((w) => w.id),
  inWorkspace: (workspaceId, work) => withWorkspace(getDb(), workspaceId, work),
  members: membersByRoleAsSystem,
  problemWorkspaces: (problemId) => getDb().transaction((tx) => problemWorkspaces(tx, problemId)),
};
let messaging: ReturnType<typeof createMessageConsole> | undefined;
const messageConsole = () =>
  (messaging ??= createMessageConsole({ db: getDb(), audit: getAudit(), reads: messageReads, now: clock }));

const COMPANIES_NAMED = 3;

/** With `workspaceId`, one company's messages (AIV-P2-245): no week figures, which are everyone's. */
export async function listMessages(query: { filter: ListFilter; page: number; workspaceId?: string }) {
  const { role } = await platformOperator('news.write');
  const { messages } = messageConsole();
  const [found, week] = await Promise.all([messages.list(query), query.workspaceId ? null : messages.week()]);
  const rows: ((typeof found.rows)[number] & { companies?: { names: string[]; more: number } })[] = [];
  const named = new Map<string, string | null>();
  // One read after another, so a page of messages does not take the connection pool.
  for (const row of found.rows) {
    if (row.scope !== 'chosen' || !operatorMay(role, 'workspaces.view')) {
      rows.push(row);
      continue;
    }
    const names: string[] = [];
    // The company whose tab this is comes first, so it is always among the three named.
    const ids = query.workspaceId
      ? row.workspaceIds.toSorted((a, b) => Number(b === query.workspaceId) - Number(a === query.workspaceId))
      : row.workspaceIds;
    for (const id of ids) {
      if (names.length === COMPANIES_NAMED) break;
      if (!named.has(id)) named.set(id, (await opsReads().workspaces.getSummary(id))?.name ?? null);
      const name = named.get(id);
      if (name) names.push(name);
    }
    rows.push({ ...row, companies: { names, more: row.workspaceIds.length - names.length } });
  }
  return { ...found, rows, week, now: clock() };
}

export async function getMessage(id: string) {
  await platformOperator('news.write');
  const found = await messageConsole().messages.get(id);
  return found && { ...found, status: statusOf(found, clock()) };
}

/**
 * What the compose page counts with: members by role in each workspace, the open known problems and where each hit.
 * A workspace's name only for a role that may see workspaces.
 */
export async function composeFacts() {
  const { role } = await platformOperator('news.write');
  const { messages } = messageConsole();
  const [counts, problems, names] = await Promise.all([
    messages.audienceCounts(),
    supportConsole().listProblems(),
    operatorMay(role, 'workspaces.view')
      ? opsReads().workspaces.listSummaries({ query: '', offset: 0, limit: Number.MAX_SAFE_INTEGER })
      : null,
  ]);
  return {
    workspaces: counts,
    names: names?.summaries.map(({ id, name }) => ({ id, name })) ?? null,
    problems: await Promise.all(
      problems.map(async ({ id, title }) => ({
        id,
        title,
        workspaceIds: await messages.problemWorkspaces(id),
      })),
    ),
    mayActNow: operatorMay(role, 'news.act_now'),
    testOn: getTestMessages() !== null,
  };
}

/** Writing needs `news.write`; "act now" and naming workspaces need their own rights too. */
async function writer(input: ComposeInput): Promise<PlatformOperator> {
  const operator = await platformOperator('news.write');
  for (const right of messageRights(input)) await platformOperator(right);
  return operator;
}

/**
 * Sends or plans a message, or with `id` changes a planned one. The audience is counted here, on the server: up to 500
 * people it is saved at once, as before; above that it goes through `guarded('news.send_many', …)`, which only asks
 * (AIV-P2-226, ADR-029 point 6), answers `'waiting'`, and stores and sends nothing until a second person agrees. An
 * input the module would refuse (a past time, a page a role cannot open, nobody to tell, a message that has gone) is
 * refused here, to the form, and never becomes a request. A change to an agreed message needs a new agreement.
 */
async function sendMessage(id: string | null, raw: ComposeInput): Promise<void | Waiting> {
  const operator = await writer(raw);
  const message = composeSchema.parse(raw);
  const people = await messageConsole().messages.expected(message, id);
  // SAFETY: mutation check: applied every count here (`if (true)`) -> "a message to 501 people only asks" failed; on real PostgreSQL the module then refuses it (needs_second_person, notification-inbox.test.ts)
  if (people <= SECOND_PERSON_OVER) return apply('message', operator, { id, message });
  return guarded('news.send_many', 'message', { id, message });
}

export const createMessage = (input: ComposeInput) => sendMessage(null, input);

export const changeMessage = (id: string, input: ComposeInput) => sendMessage(id, input);

export async function endMessage(id: string): Promise<void> {
  const { userId } = await platformOperator('news.write');
  await messageConsole().messages.end(userId, id);
}

/** The email the words would make, to the operator who pressed and nobody else. */
export async function sendTestMessage(input: ComposeInput): Promise<void> {
  const { email } = await writer(input);
  const sender = getTestMessages();
  if (!sender) throw new BroadcastError('email_off');
  const { title, body, button, target } = composeSchema.parse(input);
  await sender.inbox.queueTestMessage(getDb(), {
    to: email,
    data: {
      what: ['operator_message'],
      link: `${sender.origin}${TARGETS[target]}`,
      messages: [{ title, body }],
      button,
    },
  });
}

export async function listNotificationRules() {
  const { role } = await platformOperator('news.write');
  return { rules: await messageConsole().rules.list(), mayChange: operatorMay(role, 'news.act_now') };
}

/** A rule changes what every workspace hears, so an Owner or Admin makes it, as "act now" (ADR-029). */
export async function changeNotificationRule(input: { rule: RuleKey; enabled?: boolean; words?: string }) {
  const { userId } = await platformOperator('news.act_now');
  await messageConsole().rules.change(userId, input);
}

// The business dashboard (AIV-P2-222, ADR-031): one read for every page. What the role or the pilot may not see is left
// out here, on the server, so no page can show it by mistake.

/** Ends a page that holds sales or prices with not found while the pilot runs (#703). Call it after the policy. */
export const notInPilot = (): void => {
  if (pilotMode()) notFound();
};

const AI_WEEK = 7;

/** Everything the business pages work their figures out from, for the signed-in operator. Metadata only (ADR-012 point 7). */
export const businessBook = cache(async (): Promise<Book> => {
  const { role } = await platformOperator('business.view');
  const pilot = pilotMode();
  const money = !pilot && operatorMay(role, 'business.money');
  const now = clock();
  const today = gulfDay(now);
  const records = getBusinessRecords();
  const [workspaces, sources, sales, plus, months, visits, requests, team, decisionOn] = await Promise.all([
    allWorkspaces(),
    records.companySources(),
    pilot ? [] : getSalesReads().companies(),
    pilot ? [] : getSalesReads().plusMembers(),
    records.months(),
    records.visitsByMonth(),
    supportConsole().requestsSince(new Date(`${addMonths(monthOf(today), -11)}-01T00:00:00+04:00`)),
    platformTeam(),
    records.decisionOn(),
  ]);
  const salesOf = new Map(sales.map((company) => [company.workspaceId, company]));
  const companies = await Promise.all(
    workspaces.map(async (summary): Promise<Company> => {
      const { jobs, ai } = await withFacts(summary, AI_WEEK);
      return {
        id: summary.id,
        name: summary.name,
        example: summary.synthetic,
        joinedOn: gulfDay(summary.createdAt),
        active: summary.status === 'active',
        trialEndsOn: summary.trialEndsOn,
        members: summary.activeMembers,
        jobs,
        activeDays: ai && ai.days.filter((day) => (day.tokens ?? 0) > 0).length,
        source: sources[summary.id] ?? null,
        sales: salesOf.get(summary.id) ?? null,
      };
    }),
  );
  // Whoever has a request keeps their name here after they leave the team or are paused.
  const answerers = new Map(team.map(({ id, name }) => [id, name]));
  const gone = new Set(
    requests.flatMap((r) => (r.assigneeUserId && !answerers.has(r.assigneeUserId) ? [r.assigneeUserId] : [])),
  );
  for (const id of gone) {
    const user = await getIdentity().getUser(id);
    if (user) answerers.set(id, colleagueName(user));
  }
  const examples = new Set(companies.filter((company) => company.example).map((company) => company.id));
  return {
    today,
    pilot,
    money,
    companies,
    plus,
    months: months.map((month) =>
      money
        ? month
        : {
            ...month,
            costs: null,
            bankMinor: null,
            spend: null,
            // The profit goal goes with profit; the others are for every role that sees sales, but not in the pilot.
            goals: month.goals && !pilot ? { ...month.goals, profitMinor: null } : null,
          },
    ),
    visits,
    requests: requests.map((r) => ({ ...r, example: r.workspaceId !== null && examples.has(r.workspaceId) })),
    team: [...answerers].map(([id, name]) => ({ id, name })),
    decisionOn,
  };
});

/** Saves a month's costs, cash, spend and goals as the signed-in Owner, audited by the month alone. */
export async function saveBusinessMonth(input: Omit<SaveMonthInput, 'operatorId'>): Promise<void> {
  const { userId } = await platformOperator('business.money');
  notInPilot();
  await getBusinessRecords().saveMonth({ ...input, operatorId: userId });
}

/** Sets the day the owner decides about charging. Works in the pilot too: it holds no price. */
export async function setBusinessDecisionDay(input: Omit<SetDecisionInput, 'operatorId'>): Promise<void> {
  const { userId } = await platformOperator('business.money');
  await getBusinessRecords().setDecisionOn({ ...input, operatorId: userId });
}

// The website's role requests (AIV-P5-016). The contract checks no role, so every function here checks the policy first.

/** One page of the requests in a status, and how many each status holds; a page past the end is the last one. */
export async function listRoleRequests(filter: RoleRequestStatus, page: number): Promise<RoleRequestList> {
  await platformOperator('role_requests.answer');
  const read = (at: number) => getRoleRequests().list(filter, at, ROLE_REQUEST_PAGE_SIZE);
  const found = await read(page);
  // The last request of the last page was just closed: show the page before it, not an empty one.
  const last = Math.max(1, Math.ceil(found.counts[filter] / ROLE_REQUEST_PAGE_SIZE));
  return page > last ? { filter, page: last, ...(await read(last)) } : { filter, page, ...found };
}

export async function handleRoleRequest(requestId: string): Promise<void> {
  const { userId } = await platformOperator('role_requests.answer');
  await getRoleRequests().markHandled(requestId, userId);
}

export async function refuseRoleRequest(requestId: string, note: string): Promise<void> {
  const { userId } = await platformOperator('role_requests.answer');
  await getRoleRequests().decline(requestId, userId, note);
}

// Invoices (AIV-P5-046 to AIV-P5-051, AIV-P5-053, AIV-P5-069): each function checks the policy and is not found while the
// pilot runs. The workspace id scopes every read and write (row-level security), so an id under another one is not found.
const invoiceConsole = () => billingConsole('subscription.change');

/** Whether an invoice's email leaves here (OUTBOUND); off, the page says so and the PDF is sent by hand. */
export async function invoiceEmailsOn(): Promise<boolean> {
  await invoiceConsole();
  return outboundOn();
}
/** The day an invoice sent now would carry: Credalent's own, in the Gulf. */
export async function billingToday(): Promise<string> {
  await invoiceConsole();
  return gulfDay(clock());
}

export async function getFinanceSettings(): Promise<FinanceSettings | null> {
  await invoiceConsole();
  return getInvoices().settings();
}
export async function saveFinanceSettings(input: { settings: FinanceSettings; reason: string }): Promise<void> {
  const { userId } = await invoiceConsole();
  await getInvoices().saveSettings({ ...input, operatorId: userId });
}

/**
 * A customer's billing details, how VAT applies to it today, and the countries it can be billed in (AIV-P5-074). Null
 * when there is no such workspace.
 */
export async function getBillingDetails(workspaceId: string): Promise<{
  customer: string;
  details: BillingDetails | null;
  vat: CustomerVat;
  countries: { key: string; label: string }[];
} | null> {
  await invoiceConsole();
  const customer = (await invoiceCustomers()).find((c) => c.id === workspaceId)?.name;
  if (!customer) return null;
  const [details, master] = await Promise.all([getInvoices().detailsOf(workspaceId), getVatMaster().list()]);
  const key = details?.countryKey ?? 'ae';
  const now = master.countries.find((c) => c.countryKey === key && c.status === 'active');
  const countries = new Map(
    // Only where a rate applies today; the customer's own country stays on its form whatever became of it.
    master.countries.filter((c) => c.status === 'active' || c.countryKey === key).map((c) => [c.countryKey, c.label]),
  );
  return {
    customer,
    details,
    vat: { country: countries.get(key) ?? key, treatment: now?.treatment ?? null, rateBp: now?.rateBp ?? null },
    countries: [...countries].map(([id, label]) => ({ key: id, label })),
  };
}
/** Every write names a workspace that exists: an id that is none has no customer to bill. */
async function customerOnly(workspaceId: string): Promise<{ userId: string }> {
  const operator = await invoiceConsole();
  if (!(await invoiceCustomers()).some((c) => c.id === workspaceId)) throw new Error('workspace not found');
  return operator;
}
export async function saveBillingDetails(input: {
  workspaceId: string;
  details: BillingDetails;
  reason: string;
}): Promise<void> {
  const { userId } = await customerOnly(input.workspaceId);
  await getInvoices().saveDetails({ ...input, operatorId: userId });
}

/**
 * Every invoice and credit note with its customer's name, newest first.
 * shortcut: one transaction per workspace, as every console read across workspaces (ADR-012 point 6); fine up to a few
 * hundred, upgrade with aivera_ops.
 */
export async function listInvoices(): Promise<InvoiceListRow[]> {
  await invoiceConsole();
  const customers = await invoiceCustomers();
  const lists = await Promise.all(
    customers.map(async ({ id, name }) => (await getInvoices().listOf(id)).map((row) => ({ ...row, customer: name }))),
  );
  return lists.flat().toSorted(byIssue);
}

/** Drafts first, as they are finance's work, then by number, the newest first. */
const byIssue = (a: InvoiceListRow, b: InvoiceListRow) =>
  a.issuedOn === b.issuedOn
    ? (b.number ?? '').localeCompare(a.number ?? '') || b.periodFrom.localeCompare(a.periodFrom)
    : (b.issuedOn ?? '9').localeCompare(a.issuedOn ?? '9');

/**
 * One company's invoices and credit notes (AIV-P2-245), ordered as `listInvoices`. The caller has read the company, so
 * its name is not looked up again; the id scopes the read (row-level security).
 */
export async function listCompanyInvoices({ id, name }: { id: string; name: string }): Promise<InvoiceListRow[]> {
  await invoiceConsole();
  return (await getInvoices().listOf(id)).map((row) => ({ ...row, customer: name })).toSorted(byIssue);
}

type InvoiceRefIds = { workspaceId: string; id: string };
export async function getInvoice(ref: InvoiceRefIds): Promise<InvoiceDocument | null> {
  await invoiceConsole();
  return getInvoices().get(ref);
}
/** The stored PDF of an issued one, or a draft drawn now: from what is stored only, never from the request. */
export async function getInvoicePdf(ref: InvoiceRefIds) {
  await invoiceConsole();
  return getInvoices().pdf(ref);
}

export async function startInvoice(workspaceId: string): Promise<string> {
  const { userId } = await customerOnly(workspaceId);
  return getInvoices().start({ operatorId: userId, workspaceId });
}
export async function saveInvoice(
  input: InvoiceRefIds & {
    version: string;
    lines: ManualLine[];
    periodFrom: string;
    periodTo: string;
    termsDays: InvoiceTerms;
  },
): Promise<void> {
  const { userId } = await invoiceConsole();
  await getInvoices().save({ ...input, operatorId: userId });
}
export async function sendInvoice(input: InvoiceRefIds & { requestKey: string; version: string }) {
  const { userId } = await invoiceConsole();
  return getInvoices().send({ ...input, operatorId: userId });
}
export async function undoInvoiceSend(ref: InvoiceRefIds): Promise<void> {
  const { userId } = await invoiceConsole();
  await getInvoices().undoSend({ ...ref, operatorId: userId });
}
export async function remindInvoice(input: InvoiceRefIds & { requestKey: string; version: string }): Promise<void> {
  const { userId } = await invoiceConsole();
  await getInvoices().remind({ ...input, operatorId: userId });
}
export async function markInvoicePaid(
  input: InvoiceRefIds & { requestKey: string; paidOn: string; reference: string },
): Promise<void> {
  const { userId } = await invoiceConsole();
  await getInvoices().markPaid({ ...input, operatorId: userId });
}
export async function previewCreditNote(input: InvoiceRefIds & { choice: CreditChoice[] | 'all' }) {
  await invoiceConsole();
  return getInvoices().previewCredit(input);
}
export async function issueCreditNote(
  input: InvoiceRefIds & {
    choice: CreditChoice[] | 'all';
    requestKey: string;
    version: string;
    reason: string;
    totalMinor: number;
  },
): Promise<string> {
  const { userId } = await invoiceConsole();
  return getInvoices().credit({ ...input, operatorId: userId });
}

// The scoring model change log (AIV-P5-073). The contract checks no role, so every function here checks the policy first.

export async function listModelChanges(): Promise<ModelChange[]> {
  await platformOperator('quality.view');
  return getModelChanges().list();
}

/** A refusal is answered as its code; anything else is thrown. */
const refusedAs = (error: unknown): ModelChangeResult => {
  if (error instanceof ModelChangeError) return { refused: error.code, about: error.about };
  throw error;
};

export async function previewModelChange(input: NewModelChange): Promise<ModelChangeResult> {
  await platformOperator('quality.run');
  return getModelChanges()
    .preview(input)
    .then((change) => ({ change }), refusedAs);
}

export async function addModelChange(input: NewModelChange): Promise<ModelChangeResult> {
  const { userId } = await platformOperator('quality.run');
  return getModelChanges()
    .add(input, userId)
    .then(() => ({}), refusedAs);
}

export async function correctModelChange(
  id: string,
  input: { sentence: string; reason: string },
): Promise<ModelChangeResult> {
  const { userId } = await platformOperator('quality.run');
  return getModelChanges()
    .correct(id, input, userId)
    .then(() => ({}), refusedAs);
}

// A company's people (AIV-P2-204, ADR-029 point 7): who is in a customer company, "Help to sign in" and an invitation's
// "Send again". Read inside that workspace's own scoped transaction; no job, grant, client or candidate.
let people: CompanyPeopleConsole | undefined;
const companyPeopleConsole = (): CompanyPeopleConsole => (people ??= createCompanyPeople(getDb(), getAudit(), clock));

/**
 * The people page of one workspace, or null when there is none. The opening is recorded before anything of a person is
 * read (ADR-012 point 8), by the workspace's id only. Checks the policy itself too.
 */
export async function companyPeople(workspaceId: string): Promise<{
  workspace: { id: string; name: string };
  rows: CompanyPersonRow[];
  now: Date;
  help: CompanyPeopleView['help'];
} | null> {
  const { userId, role } = await platformOperator('company.people_view');
  const summary = await opsReads().workspaces.getSummary(workspaceId);
  if (!summary) return null;
  await getAudit().recordPlatform({
    actorId: userId,
    action: 'ops.workspace_people_viewed',
    subject: { type: 'workspace', id: workspaceId },
  });
  const found = await companyPeopleConsole().listPeople(workspaceId);
  if (!found) return null;
  const { members, invitations } = found;
  const ids = [...new Set([...members.map((m) => m.userId), ...invitations.map((i) => i.invitedBy)])];
  const [users, active] = await Promise.all([
    // shortcut: one read per person, as elsewhere in this file (`getUsers` needs an open request context, and this
    // page has none); read them in one query when a company's team passes a few hundred.
    Promise.all(ids.map(async (id) => [id, await getIdentity().getUser(id)] as const)),
    getIdentity().lastActive(members.map((m) => m.userId)),
  ]);
  const userOf = new Map(users);
  const rows: CompanyPersonRow[] = [
    ...members.flatMap(({ userId: member, role: memberRole, paused, usesPlace }) => {
      const user = userOf.get(member);
      const place = usesPlace ? ('used' as const) : ('free' as const);
      return user
        ? [
            {
              key: member,
              name: memberName(user),
              email: user.email,
              role: memberRole,
              lastActiveAt: active.get(member) ?? null,
              place,
              paused,
            },
          ]
        : [];
    }),
    ...invitations.map(({ id, email, role: invitedRole, invitedBy, sentAt, expired }) => ({
      key: id,
      name: null,
      email,
      role: invitedRole,
      lastActiveAt: null,
      place: 'not_yet' as const,
      paused: false,
      invited: { by: memberName(userOf.get(invitedBy) ?? null), at: sentAt, expired },
    })),
  ];
  // Nobody signs in to, or joins, a workspace that is not active: the sends are refused there, and the page says so.
  const help = !operatorMay(role, 'company.people')
    ? null
    : !getNotifications()
      ? 'off'
      : summary.status !== 'active'
        ? 'not_active'
        : 'on';
  return { workspace: { id: summary.id, name: summary.name }, rows, now: clock(), help };
}

/** What a send from a company's people page answers when it sent nothing; `sent` otherwise. */
type PeopleSend = 'sent' | 'off' | 'not_active';

/**
 * "Help to sign in": one email to the member with the sign-in page's address, from the operator, at most one an hour
 * per person. `off` where no email is sent; `not_active` for a workspace that is suspended, not approved or waiting.
 * Throws `WorkspaceError('not_found')` unless the person is an active member of that workspace. Checks the policy
 * itself too.
 */
export async function sendSignInHelp(workspaceId: string, memberUserId: string): Promise<PeopleSend | 'limited'> {
  const operator = await platformOperator('company.people');
  const outbound = getNotifications();
  if (!outbound) return 'off';
  return companyPeopleConsole().helpToSignIn(
    { operatorId: operator.userId, workspaceId, userId: memberUserId },
    async (tx) => {
      // Read only once the person is known to be a member of this workspace: the use case checked it in this transaction.
      const user = await getIdentity().getUser(memberUserId, { tx });
      if (!user) throw new WorkspaceError('not_found');
      return queueSignInHelp(outbound.notifications, tx, {
        workspaceId,
        userId: memberUserId,
        to: user.email,
        // The operator's confirmed press is the action that causes it (AGENTS.md 1.5).
        causedBy: uuidv7(),
        sender: teamSender(operator),
        data: { link: `${outbound.origin}/sign-in` },
        now: clock(),
      });
    },
  );
}

/**
 * An invitation's "Send again": its new link goes to the invited address by email and to nobody else: only a word comes
 * back. From the person who invited while they are still an active member, with their words; otherwise from the
 * workspace, with no reply address and without them. `off` where no email is sent; `not_active` for a workspace that is
 * not active; `places_full` when the link had ended, its role uses a place and the company has none free (the company's
 * own limit, claimed in the same transaction; nothing is limited in the pilot). Throws
 * `WorkspaceError('invitation_invalid')` for an invitation that is not a pending one of that workspace. Checks the
 * policy itself too.
 */
export async function resendCompanyInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<PeopleSend | 'places_full'> {
  const { userId: operatorId } = await platformOperator('company.people');
  const outbound = getNotifications();
  if (!outbound) return 'off';
  const summary = await opsReads().workspaces.getSummary(workspaceId);
  if (!summary) throw new WorkspaceError('invitation_invalid');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return companyPeopleConsole().resendInvitation(
    { operatorId, workspaceId, invitationId },
    async (tx, invitation, token, inviterActive) => {
      const inviter = inviterActive ? await getIdentity().getUser(invitation.invitedBy, { tx }) : null;
      const name = memberName(inviter) ?? summary.name;
      // An operator reads no job and no group (ADR-012 point 7), so the email does not name them as the first one did.
      const scope =
        invitation.jobIds.length + invitation.clientIds.length > 0
          ? t('emails.memberInvitation.givenJobs')
          : invitation.groupId
            ? t('emails.memberInvitation.givenGroup')
            : null;
      await outbound.notifications.queueEmail(
        { tx, workspaceId },
        {
          template: 'member-invitation',
          to: invitation.email,
          causedBy: invitation.id,
          sender: {
            name,
            shortName: name.split(' ')[0] ?? name,
            email: inviter?.email ?? null,
            workspace: summary.name,
          },
          data: {
            role: invitation.role,
            scope,
            expiresAt: invitation.expiresAt,
            link: `${outbound.origin}/invite?${new URLSearchParams({ token })}`,
            // SAFETY: the email signs the words with its sender, so they go only while the inviter is that sender.
            ...(invitation.words && inviter && { words: invitation.words }),
          },
        },
      );
    },
    async (tx) => (await membersLock({ tx, workspaceId })) !== null,
  );
}

/**
 * The console's top-bar search (AIV-P5-063). Each source only for a role that may open its page: workspaces by name
 * (`workspaces.view`), support requests by number or title (`support.answer`), deletion requests by workspace name or
 * the end of the request id (`privacy.handle`) and flagged listings by workspace name (`listings.moderate`). A
 * candidate's account is never searched or named: of a candidate's question only its number, title and how the account
 * id ends come back (ADR-028 point 3). An email address or a phone number reads nothing. At most CONSOLE_GROUP_MAX a
 * group. Checks the policy itself too.
 */
export async function consoleSearch(input: string): Promise<ConsoleResults> {
  const { role } = await platformOperator('console.open');
  const term = classifyTerm(input);
  if (term.kind !== 'search' || !operatorMay(role, 'workspaces.view')) return NO_RESULTS;
  // shortcut: every source is read through each workspace in turn, per search; fine up to a few hundred (ADR-012
  // point 6), upgrade with a platform index.
  const all = await allWorkspaces();
  // The match listSummaries makes, here so the workspaces are read once.
  const needle = term.name.toLocaleLowerCase('en');
  const named = all.filter((w) => w.name.toLocaleLowerCase('en').includes(needle));
  const { idEnding } = term;
  const [asked, requests, listings] = await Promise.all([
    // One more than shown, to say there are more. Titles only, as the support list shows.
    operatorMay(role, 'support.answer') ? supportConsole().search(term.name, CONSOLE_GROUP_MAX + 1) : [],
    operatorMay(role, 'privacy.handle')
      ? // Every workspace's, whatever matched: an account deletion is one row across all it reaches.
        readDeletionItems(all).then((items) => {
          const matched = new Set(named.map((w) => w.id));
          // A row carries its one record's id or the account request's: both, for each record in a named workspace.
          const ids = new Set(
            items.filter((i) => matched.has(i.workspaceId)).flatMap((i) => [i.requestId, i.accountRequestId]),
          );
          return deletionRows(items, new Date()).filter(
            (r) => ids.has(r.requestId) || (idEnding && r.requestId.endsWith(idEnding)),
          );
        })
      : [],
    operatorMay(role, 'listings.moderate')
      ? Promise.all(
          named.map(async ({ id, name }) =>
            (await listingModeration().listFlagged(id)).map((listing) => ({ ...listing, workspaceName: name })),
          ),
        ).then((lists) => lists.flat())
      : [],
  ]);
  const privacy = (r: (typeof requests)[number]) => ({
    kind: 'privacy' as const,
    id: r.requestId,
    workspaceName: r.workspaceName,
    ending: requestEnding(r.requestId),
  });
  // Requests still waiting come first but leave a flagged listing its place; finished ones only fill what is left.
  const open = requests.filter((r) => !isFinished(r)).map(privacy);
  const shownOpen = open.slice(0, CONSOLE_GROUP_MAX - Math.min(listings.length, 1));
  const shown = [
    ...shownOpen,
    ...listings.map((l) => ({
      kind: 'listing' as const,
      id: l.jobId,
      workspaceName: l.workspaceName,
      title: l.title,
    })),
    ...requests.filter(isFinished).map(privacy),
  ].slice(0, CONSOLE_GROUP_MAX);
  return {
    workspaces: named.slice(0, CONSOLE_GROUP_MAX).map(({ id, name, type }) => ({ id, name, type })),
    requests: shown,
    support: asked.slice(0, CONSOLE_GROUP_MAX).map((r) => ({
      id: r.id,
      number: r.number,
      title: r.title,
      status: r.status,
      workspaceName: all.find((w) => w.id === r.workspaceId)?.name ?? null,
      candidate: r.candidate?.ending ?? null,
    })),
    more:
      named.length > CONSOLE_GROUP_MAX ||
      requests.length + listings.length > shown.length ||
      asked.length > CONSOLE_GROUP_MAX,
  };
}
