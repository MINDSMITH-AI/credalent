// Builds the workspaces module for an app (ADR-002: only apps import this).
// Not the @credalent/db index: it also exports the migrator, whose module paths do not resolve inside a Next.js bundle.
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db/client';
import { AlreadyHandled, type Handler } from '@credalent/db/consumer';
import { enqueue, envelopeSchema, type Envelope } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withWorkspace } from '@credalent/db/with-workspace';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { brandingUseCases } from './application/branding.ts';
import { clientsUseCases } from './application/clients.ts';
import { companyPeopleUseCases } from './application/companyPeople.ts';
import { confirmationsUseCases } from './application/confirmations.ts';
import { directoryUseCases } from './application/directory.ts';
import { groupsUseCases } from './application/groups.ts';
import { handOverUseCases, tellingHandOver, type HandOverHooks } from './application/handOver.ts';
import { ownerChangeUseCases } from './application/ownerChange.ts';
import { settingsUseCases } from './application/settings.ts';
import { operatorCreateUseCases } from './application/operatorCreate.ts';
import { invitationsUseCases, type InvitationPorts } from './application/invitations.ts';
import { joinUseCases } from './application/join.ts';
import { statusUseCases } from './application/status.ts';
import { trialEnded } from './domain/trial.ts';
import { isOpen } from './domain/supportAccess.ts';
import { supportAccessUseCases, type SupportAccessHooks } from './application/supportAccess.ts';
import { keepRow, teamImportUseCases, type SendPrepared, type TeamImportPorts } from './application/teamImport.ts';
import { syntheticUseCases } from './application/synthetic.ts';
import { contextUseCases, memberReach, type ContextPorts, type JobGrants } from './application/context.ts';
import { workspacesUseCases } from './application/workspaces.ts';
import {
  CANDIDATE_SITE_ACTOR,
  CHANNEL_ACTOR,
  TeamInvitationRequestedV1,
  type AiBudgetConsole,
  type AiCallLedger,
  type AiCallReads,
  type AiTokenBudget,
  type CandidateSite,
  type CompanyPeopleConsole,
  type WorkspaceContext,
  type WorkspaceDirectory,
  type WorkspacesContract,
} from './contracts/index.ts';
import {
  ForbiddenError,
  grantsCover,
  isAdmin,
  JOB_SCOPED_ROLES,
  WorkspacePausedError,
  type JobResource,
} from './domain/permissions.ts';
import { reachCovers } from './domain/groups.ts';
import { withDefaults } from './domain/settings.ts';
import { TEAM_IMPORT_KEEP_DAYS, type NotSentReason } from './domain/teamImport.ts';
import { groupStore } from './infrastructure/groups.ts';
import { workspacesOpenTo } from './infrastructure/join.ts';
import { heldMessage, inbox, outbox } from './infrastructure/schema.ts';
import { deleteTeamImportBefore, teamImportStore } from './infrastructure/teamImport.ts';
import { AI_DAILY_TOKEN_BUDGET, WorkspaceError, type Role } from './domain/workspace.ts';
import {
  addAiCalls,
  readAiCalls,
  aiTokenUsageStore,
  resolveActiveWorkspace,
  listDirectory,
  listOwnMemberships,
  readAccess,
  endTrialAsSystem,
  restoreTrialAsSystem,
  setExampleSignUp,
  readClients,
  readAdmins,
  readCreator,
  readRecruiters,
  readMembersByRole,
  readSettings,
  readBellFacts,
  readStatus,
  readSummary,
  supportAccessStore,
  workspaceStore,
} from './infrastructure/repository.ts';

const newId = () => uuidv7();

/** `audit` records role, client, grant and status changes in the same transaction (AIV-P0-013); `now` is the clock (AGENTS.md 3.9). */
/**
 * `jobOpen` (AIV-P1-517): the jobs contract's `assertJobOpen` over `getJob`, which "Copy the link again" on a job's
 * hiring-owner invitation calls; the app passes it, as this module cannot read jobs. `visibleJobs` (AIV-P2-215):
 * the jobs the caller can see, asked for a recruiter in a group (a job's invitations, and the clients they list).
 * `handOver` (AIV-P2-233): the bell's half of a hand-over's request; a root that passes none tells nobody.
 */
export function createWorkspaces(
  db: Db,
  audit: AuditContract,
  now: () => Date = () => new Date(),
  jobOpen?: InvitationPorts<Tx>['jobOpen'],
  visibleJobs?: InvitationPorts<Tx>['visibleJobs'],
  handOver: HandOverHooks = {},
): WorkspacesContract {
  const storeFor = (tx: Tx) => tellingHandOver(workspaceStore(tx, audit), tx, handOver);
  const inWorkspace: ContextPorts<Tx>['inWorkspace'] = (workspaceId, work) =>
    withWorkspace(db, workspaceId, (tx) => work(storeFor(tx), tx));
  // Read in the request's own transaction, so a revoked grant stops working on the next request.
  const grants: JobGrants<Tx> = {
    covers: async (ctx, resource) =>
      grantsCover(await storeFor(ctx.tx).listGrants(ctx.workspaceId, ctx.userId), resource),
  };
  const context = contextUseCases({
    inWorkspace,
    storeFor,
    grants,
    active: {
      // Its own transaction: the user setting it makes must never reach a workspace-scoped one.
      resolve: (userId) => db.transaction((tx) => resolveActiveWorkspace(tx, userId)),
      memberships: (userId, status) => db.transaction((tx) => listOwnMemberships(tx, userId, status)),
    },
  });
  const clients = clientsUseCases({
    storeFor,
    newId,
    authorize: context.authorize,
    ...(visibleJobs && { visibleJobs }),
  });
  // Platform facts only, the database function showing each in its own workspace's scope (ADR-012 point 6).
  const nameTaken = async (name: string) => {
    const wanted = name.toLocaleLowerCase('en');
    const facts = await createWorkspaceDirectory(db).listForBell();
    return facts.some((w) => w.name.toLocaleLowerCase('en') === wanted);
  };
  return {
    ...workspacesUseCases({ inWorkspace, newId, now }),
    ...handOverUseCases({ storeFor, now, authorize: context.authorize }),
    ...ownerChangeUseCases({ inWorkspace, storeFor, now, authorize: context.authorize }),
    ...groupsUseCases({ storeFor, newId, now, authorize: context.authorize }),
    ...context,
    ...clients,
    ...invitationsUseCases({
      storeFor,
      inWorkspace,
      newId,
      now,
      authorize: context.authorize,
      grantJobAccess: clients.grantJobAccess,
      revokeJobAccess: clients.revokeJobAccess,
      ...(jobOpen && { jobOpen }),
      ...(visibleJobs && { visibleJobs }),
    }),
    ...joinUseCases({
      storeFor,
      inWorkspace,
      // Its own transaction, as for memberships above: the domain setting must never reach a workspace-scoped one.
      openTo: (domain) => db.transaction((tx) => workspacesOpenTo(tx, domain)),
      newId,
      now,
      authorize: context.authorize,
    }),
    ...syntheticUseCases({ storeFor, authorize: context.authorize }),
    ...settingsUseCases({ storeFor, authorize: context.authorize, now }),
    ...confirmationsUseCases({ storeFor, newId, now }),
    ...brandingUseCases({ storeFor, authorize: context.authorize }),
    ...statusUseCases({ inWorkspace, now }),
    workspaceNameTaken: nameTaken,
    ...operatorCreateUseCases({ inWorkspace, newId, now, nameTaken }),
  };
}

export type SupportAccessContract = ReturnType<typeof supportAccessUseCases>;

/**
 * Time-limited support access (AIV-P5-060, ADR-030): the console's steps (the caller checks the operator policy), the
 * admin's and every member's reads and steps on the request context, and `readUnderGrant` for what reads the
 * workspace during a grant. `hooks` tell the admins, in the step's own transaction.
 */
export function createSupportAccess(
  db: Db,
  audit: AuditContract,
  ports: {
    /** Read in the answer's own transaction: it must never take a second pool connection (AIV-P2-061). */
    isOperator(userId: string, tx: Tx): Promise<boolean>;
    hooks?: SupportAccessHooks;
    now?: () => Date;
  },
) {
  const context = createWorkspaces(db, audit, ports.now);
  return supportAccessUseCases({
    inWorkspace: (workspaceId, work) =>
      withWorkspace(db, workspaceId, async (tx) => {
        const found = await workspaceStore(tx, audit).findWorkspace(workspaceId);
        return work(
          {
            store: supportAccessStore(tx),
            status: found?.status ?? null,
            adminIds: () => readAdmins(tx, workspaceId),
          },
          tx,
        );
      }),
    storeFor: supportAccessStore,
    audit,
    authorize: (ctx, action) => context.authorize(ctx, action),
    isOperator: ports.isOperator,
    hooks: ports.hooks ?? {},
    newId,
    now: ports.now ?? (() => new Date()),
  });
}

/**
 * The worker's pass (AIV-P5-060): every workspace in its own transaction, so a lapsed request or an ended grant is
 * audited when nobody is looking. How many workspaces failed.
 */
export function createSupportAccessSweep(config: {
  db: Db;
  audit: AuditContract;
  workspaceIds(): Promise<string[]>;
  closed: NonNullable<SupportAccessHooks['closed']>;
  now?: () => Date;
}) {
  const access = createSupportAccess(config.db, config.audit, {
    isOperator: async () => false,
    hooks: { closed: config.closed },
    ...(config.now && { now: config.now }),
  });
  return async () => {
    let failed = 0;
    for (const workspaceId of await config.workspaceIds()) await access.sweep(workspaceId).catch(() => failed++);
    return { failed };
  };
}

/**
 * Whether a support access request still waits and its email's member is still an admin, as the system: a held email is
 * not sent otherwise (AIV-P5-060).
 */
export async function accessRequestWaitsAsSystem(
  tx: Tx,
  workspaceId: string,
  accessId: string,
  userId: string,
  now: Date,
): Promise<boolean> {
  const found = await supportAccessStore(tx).find(workspaceId, accessId);
  if (found?.status !== 'requested' || !isOpen(found, now)) return false;
  const { role } = await readAccess(tx, workspaceId, userId);
  return role !== null && isAdmin(role);
}

/**
 * The worker's pass (AIV-P2-205): each workspace in its own transaction, so a change of owner whose 3 days have passed
 * is applied, or cancelled, once. Counts only, and for a failure the kind of error (its name), never its text.
 */
export function createOwnerChangeSweep(config: {
  db: Db;
  audit: AuditContract;
  workspaceIds(): Promise<string[]>;
  now?: () => Date;
  /** The applied change ends the old owner's open request: its bell row closes with it (AIV-P2-233). Required, so the
   * worker cannot forget it. */
  handOver: HandOverHooks;
}) {
  const workspaces = createWorkspaces(config.db, config.audit, config.now, undefined, undefined, config.handOver);
  return async () => {
    const swept: { applied: number; cancelled: number; failed: number; errorType?: string } = {
      applied: 0,
      cancelled: 0,
      failed: 0,
    };
    for (const workspaceId of await config.workspaceIds())
      await workspaces.applyOwnerChange(workspaceId).then(
        (outcome) => outcome !== 'none' && swept[outcome]++,
        (error: unknown) => {
          swept.failed++;
          swept.errorType = error instanceof Error ? error.name : 'unknown';
        },
      );
    return swept;
  };
}

export type TeamImportContract = ReturnType<typeof teamImportUseCases>;
type TeamImportConfig = Pick<TeamImportPorts, 'workspaces' | 'emailsOf' | 'placesFree'> & { now?: () => Date };

/** "Add many at once" (AIV-P2-210, AIV-P2-211): the list of new people, for the owner and admins. */
export const createTeamImport = ({ now = () => new Date(), ...ports }: TeamImportConfig): TeamImportContract =>
  teamImportUseCases({
    ...ports,
    storeFor: (ctx) => teamImportStore(ctx.tx),
    request: (ctx, rowId, at) =>
      enqueue(ctx.tx, outbox, TeamInvitationRequestedV1, {
        workspaceId: ctx.workspaceId,
        payload: { rowId },
        // Per send: a row that was not sent can be asked for again.
        dedupeKey: `team-import:${rowId}:${at.getTime()}`,
        occurredAt: at,
      }),
    newId,
    now,
  });

const keep = (tx: Tx, workspaceId: string, rowId: string, notSent: NotSentReason) =>
  keepRow(teamImportStore(tx), workspaceId, rowId, notSent);

/**
 * The worker's half of the send (AIV-P2-211): one message invites one row, in one transaction, as the person who
 * confirmed it. Their membership and role are read again here, and `invite` asks for the row and the places again. A row
 * that is not sent stays in the list with the reason; one that still fails on the last delivery says so too.
 */
export function createTeamInvitationHandler({
  audit,
  send,
  ...config
}: TeamImportConfig & { audit: AuditContract; send: SendPrepared }): Handler<{ rowId: string }> {
  const teamImport = createTeamImport(config);
  const inviteOne = async (tx: Tx, workspaceId: string, rowId: string) => {
    const store = workspaceStore(tx, audit);
    const sentBy = (await teamImportStore(tx).find(workspaceId))?.list.sentBy;
    if (!sentBy) return;
    const member = await store.findMember(workspaceId, sentBy);
    // Held until commit, as a member's request holds it, so a suspension cannot land in the middle.
    const workspace = await store.shareWorkspace(workspaceId);
    // SAFETY: who confirmed the send must still be an active member; `invite` then asks what their role allows today.
    if (member?.status !== 'active' || !workspace) return keep(tx, workspaceId, rowId, 'sender');
    await store.setJobScope(null);
    const ctx = { userId: sentBy, workspaceId, role: member.role, status: workspace.status, tx };
    try {
      await teamImport.invite(ctx, rowId, send);
    } catch (error) {
      // Refused before anything was written, so the reason can be stored in the same transaction.
      // The paused refusal is a ForbiddenError too, so it is told apart first.
      if (error instanceof WorkspacePausedError) return keep(tx, workspaceId, rowId, 'paused');
      if (error instanceof ForbiddenError) return keep(tx, workspaceId, rowId, 'sender');
      throw error;
    }
  };
  return {
    event: TeamInvitationRequestedV1,
    inbox,
    consumer: 'workspaces.team-invitation',
    // It records "paused" on the row itself (AIV-P2-211).
    whilePaused: async () => true,
    run: async (steps, { rowId }, { workspaceId }, delivery) => {
      try {
        await steps.write((tx) => inviteOne(tx, workspaceId, rowId));
      } catch (error) {
        if (delivery?.last && !(error instanceof AlreadyHandled))
          await steps.read((tx) => keep(tx, workspaceId, rowId, 'failed'));
        throw error;
      }
    },
  };
}

/** The worker's daily pass (AIV-P2-211): a list untouched for `TEAM_IMPORT_KEEP_DAYS` is deleted with its rows. */
export const createTeamImportPurge =
  ({ db, workspaceIds, now }: { db: Db; workspaceIds(): Promise<string[]>; now(): Date }) =>
  async (): Promise<{ deleted: number; failed: number }> => {
    const before = new Date(now().getTime() - TEAM_IMPORT_KEEP_DAYS * 24 * 60 * 60_000);
    const swept = { deleted: 0, failed: 0 };
    for (const workspaceId of await workspaceIds())
      await withWorkspace(db, workspaceId, (tx) => deleteTeamImportBefore(tx, workspaceId, before)).then(
        (deleted) => void (swept.deleted += Number(deleted)),
        () => void swept.failed++,
      );
    return swept;
  };

/** The candidate site's context (AIV-P3-008): the workspace's scoped transaction, the workspace's status, no member. */
export function createCandidateSite(db: Db, audit: AuditContract): CandidateSite {
  return {
    inWorkspace: (workspaceId, work) =>
      withWorkspace(db, workspaceId, async (tx) => {
        const store = workspaceStore(tx, audit);
        const workspace = await store.findWorkspace(workspaceId);
        if (!workspace) throw new ForbiddenError();
        // Every job of the workspace, as a recruiter sees them: the apply form has already checked the job is published.
        await store.setJobScope(null);
        return work(
          { userId: CANDIDATE_SITE_ACTOR, workspaceId, role: 'recruiter', status: workspace.status, tx },
          { synthetic: workspace.synthetic },
        );
      }),
  };
}

/**
 * The context a channel arrival runs in (AIV-P2-167), in the caller's `withWorkspace` transaction: the fixed
 * `CHANNEL_ACTOR` with the role `recruiter`, every job, and the workspace's status, so `authorize` refuses new work while
 * it is suspended, pending or rejected. Null when there is no such workspace. Server-side only, after the caller has
 * authenticated the channel (a workspace API key, or the worker's own envelope).
 */
export async function channelContextAsSystem(
  tx: Tx,
  workspaceId: string,
  audit: AuditContract,
): Promise<WorkspaceContext | null> {
  const store = workspaceStore(tx, audit);
  // Held until commit, as a member's request holds it, so a suspension cannot land in the middle.
  const workspace = await store.shareWorkspace(workspaceId);
  if (!workspace) return null;
  await store.setJobScope(null);
  return { userId: CHANNEL_ACTOR, workspaceId, role: 'recruiter', status: workspace.status, tx };
}

/** The PostgreSQL store behind `@credalent/ai`'s daily token budget (AIV-P0-033): `createAiClient({ budget })`. */
export function createAiTokenBudget(db: Db): AiTokenBudget {
  return {
    spentToday: (workspaceId, day) =>
      withWorkspace(db, workspaceId, (tx) => aiTokenUsageStore(tx).spent(workspaceId, day)),
    add: (workspaceId, day, tokens) =>
      withWorkspace(db, workspaceId, (tx) => aiTokenUsageStore(tx).add(workspaceId, day, tokens)),
  };
}

/** The PostgreSQL store behind `@credalent/ai`'s ledger (AIV-P2-252): `createAiClient({ ledger })`. */
export function createAiCallLedger(db: Db): AiCallLedger {
  return { record: (entry) => withWorkspace(db, entry.workspaceId, (tx) => addAiCalls(tx, entry)) };
}

/** The operator console's read of the AI ledger (AIV-P2-253, ADR-012), per workspace scope: counts only. */
export function createAiCallReads(db: Db): AiCallReads {
  return {
    useFor: (workspaceId, sinceDay) => withWorkspace(db, workspaceId, (tx) => readAiCalls(tx, workspaceId, sinceDay)),
  };
}

/** The operator console's AI budget (AIV-P2-038, ADR-012): reads and the audited override, per workspace scope. */
export function createAiBudgetConsole(db: Db, audit: AuditContract): AiBudgetConsole {
  return {
    usage: (workspaceId, today, days) =>
      withWorkspace(db, workspaceId, (tx) => aiTokenUsageStore(tx).usage(workspaceId, today, days)),
    setDailyBudget: ({ operatorId, workspaceId, dailyBudget, reason }) =>
      withWorkspace(db, workspaceId, async (tx) => {
        const before = await aiTokenUsageStore(tx).setDailyBudget(workspaceId, dailyBudget);
        if (before === null) throw new WorkspaceError('no_workspace');
        const change = {
          action: 'ai_budget.changed',
          subject: { type: 'workspace', id: workspaceId },
          note: reason,
          before: { dailyTokenBudget: before },
          after: { dailyTokenBudget: dailyBudget ?? AI_DAILY_TOKEN_BUDGET.default },
        } as const;
        // Both logs in the change's transaction, the workspace's entry last (AGENTS.md 3.6, ADR-012 point 8).
        await audit.recordPlatform({ actorId: operatorId, ...change }, tx);
        await audit.record({ tx, workspaceId, actor: { type: 'operator', id: operatorId } }, change);
      }),
  };
}

export { endTrialAsSystem, restoreTrialAsSystem };

/** `pnpm db:seed --business` only (AIV-P2-225): an example company's sign-up day and trial; synthetic workspaces only. */
export const seedExampleSignUp = (
  db: Db,
  workspaceId: string,
  signUp: { createdAt: Date; trialEndsOn: string | null },
): Promise<void> => withWorkspace(db, workspaceId, (tx) => setExampleSignUp(tx, workspaceId, signUp));
export { workspacesErasure as personErasure } from './infrastructure/erasure.ts';

/**
 * True when the workspace takes new work, read as the system in its own scoped transaction: the candidate upload portal
 * (AIV-P1-041) refuses a suspended workspace's links, as `authorize` refuses its members' new work (AIV-P2-037).
 */
export const workspaceActiveAsSystem = async (tx: Tx, workspaceId: string) =>
  (await readStatus(tx, workspaceId))?.status === 'active';

/** True while the workspace is suspended (AIV-P2-037): the candidate's own list says the job is paused. */
export const workspaceSuspendedAsSystem = async (tx: Tx, workspaceId: string) =>
  (await readStatus(tx, workspaceId))?.status === 'suspended';

/**
 * Whether a candidate may still answer what the workspace already asked (AIV-P2-037): when active, and while suspended,
 * so a candidate is never penalised. Their answers are worked on after reactivation.
 */
export const takesAnswersAsSystem = async (tx: Tx, workspaceId: string) =>
  ['active', 'suspended'].includes((await readStatus(tx, workspaceId))?.status ?? '');

/**
 * The workspace's settings with their defaults, as the system reads them in a worker job's scoped transaction: the
 * overdue-scorecard reminders' `scorecardReminderMax` (AIV-P2-008).
 */
export const settingsAsSystem = async (tx: Tx, workspaceId: string) =>
  withDefaults(await readSettings(tx, workspaceId));

/** The zone the workspace's times are shown in (AIV-P1-449), where no member is signed in: emails, reminders, links. */
export const timeZoneAsSystem = async (tx: Tx, workspaceId: string) =>
  (await settingsAsSystem(tx, workspaceId)).timeZone;

/** The workspace's name as the system reads it, for an email no member sends (AIV-P1-312); null with no such workspace. */
export const workspaceNameAsSystem = async (tx: Tx, workspaceId: string) =>
  (await readSummary(tx, workspaceId))?.name ?? null;

/**
 * Whether `userId` is an active member who can see the job (the owner, an admin, a recruiter whose groups reach it or
 * who is in none, or someone granted the job or its client), as the
 * system in the workspace's scoped transaction: an interviewer the candidate's chosen time is booked with (AIV-P1-312).
 */
export async function canSeeJobAsSystem(tx: Tx, workspaceId: string, userId: string, job: JobResource, writes = false) {
  const { role, grants } = await readAccess(tx, workspaceId, userId);
  if (role === null) return false;
  const reach = await memberReach({ listGrants: async () => grants, ...groupStore(tx) }, { workspaceId, userId, role });
  return reach === null || (reachCovers(reach, job) && !(writes && reach.lookJobIds.includes(job.jobId)));
}

/** As `canSeeJobAsSystem`, less a recruiter who only looks at the job: who an interview may be booked with or chased. */
export const canInterviewAsSystem = (tx: Tx, workspaceId: string, userId: string, job: JobResource) =>
  canSeeJobAsSystem(tx, workspaceId, userId, job, true);

/**
 * Whether `userId` is still an active admin or recruiter, who see every job, as the system: who may be told what a
 * candidate did by a signed link (AIV-P1-312). False for someone who left or changed role.
 */
export const recruitsAsSystem = async (tx: Tx, workspaceId: string, userId: string) => {
  const { role } = await readAccess(tx, workspaceId, userId);
  return role !== null && !JOB_SCOPED_ROLES.includes(role);
};

/** Whether `userId` is an active member, as the system: whom a support request may be written for (AIV-P2-184). */
export const activeMemberAsSystem = async (tx: Tx, workspaceId: string, userId: string) =>
  (await readAccess(tx, workspaceId, userId)).role !== null;

/** The workspace's active admins and recruiters as the system reads them: who is told what happened (AIV-P2-179). */
export const recruitersAsSystem = readRecruiters;

/**
 * The workspace's active members with one of these roles, as the system: who an operator's message is for
 * (AIV-P2-190). None where the workspace takes no new work.
 */
export const membersByRoleAsSystem = async <R extends Role>(tx: Tx, workspaceId: string, roles: readonly R[]) => {
  if (!(await workspaceActiveAsSystem(tx, workspaceId))) return [];
  // The owner holds every admin right (ADR-029 point 9): asked for admins, the owner is one of them.
  const asked: readonly Role[] = (roles as readonly Role[]).includes('admin') ? [...roles, 'owner'] : roles;
  const found = await readMembersByRole(tx, workspaceId, asked);
  return found.map((m) => ({ userId: m.userId, role: (m.role === 'owner' ? 'admin' : m.role) as R }));
};

/** The workspace's clients as the system reads them in its scoped transaction: the listing backfill's name guard (AIV-P1-668). */
export const clientsAsSystem = readClients;

/** The operator console's reads (ADR-012 point 6): the directory, then each workspace in its own scoped transaction. */
export function createWorkspaceDirectory(
  db: Db,
  { showEndedTrials = false, now = () => new Date() }: { showEndedTrials?: boolean; now?: () => Date } = {},
): WorkspaceDirectory {
  // Off unless the app says so: the pilot shows no trial as ended (ADR-023 point 1).
  const withTrial = <T extends { trialEndsOn: string | null }>(found: T | null) =>
    found && { ...found, trialEnded: showEndedTrials && trialEnded(found.trialEndsOn, now()) };
  const directory = directoryUseCases({
    listIds: () => db.transaction(listDirectory),
    readSummary: (workspaceId) => withWorkspace(db, workspaceId, (tx) => readSummary(tx, workspaceId)).then(withTrial),
    readCreator: (workspaceId) => withWorkspace(db, workspaceId, (tx) => readCreator(tx, workspaceId)),
    readStatus: (workspaceId) =>
      withWorkspace(db, workspaceId, (tx) => readStatus(tx, workspaceId)).then((found) => {
        const fact = withTrial(found);
        return fact && { id: fact.id, status: fact.status, createdAt: fact.createdAt, trialEnded: fact.trialEnded };
      }),
  });
  return { ...directory, listForBell: () => db.transaction(readBellFacts) };
}

/** Read only while a workspace's admin allows support in (AIV-P5-083): called only from server/operator.ts. */
export {
  supportClientsAsSystem,
  supportInvitationsAsSystem,
  supportMembersAsSystem,
  supportSettingsAsSystem,
} from './infrastructure/supportReads.ts';

/** A company's people for the operator console (AIV-P2-204): each call in that workspace's own scoped transaction. */
export const createCompanyPeople = (
  db: Db,
  audit: AuditContract,
  now: () => Date = () => new Date(),
): CompanyPeopleConsole =>
  companyPeopleUseCases({
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, (tx) => work(workspaceStore(tx, audit), tx)),
    newId,
    now,
  });

/** The worker's hold on a suspended workspace's messages (AIV-P2-037, packages/db `createConsumer`'s `pause`). */
export function createHeldMessages(db: Db, now: () => Date) {
  /**
   * Puts up to `limit` of an active workspace's held messages back on their queues, oldest event first (message ids are
   * time-ordered). No transaction or lock is open while sending: the worker has one side connection, and an operator
   * may be suspending. A message is deleted only once sent, so a crash between the two sends it again and its inbox row
   * skips it. And only if its row is as it was read: a suspension landing in between makes the consumer `hold` the
   * message again, which writes the row anew (a new `xmin`, however close in time), so the delete leaves it.
   */
  const release = async (
    workspaceId: string,
    send: (queue: string, envelope: Envelope) => Promise<unknown>,
    limit: number,
  ) => {
    const rows = await withWorkspace(db, workspaceId, async (tx) =>
      (await workspaceActiveAsSystem(tx, workspaceId))
        ? tx
            .select({ ...getTableColumns(heldMessage), version: sql<string>`xmin::text` })
            .from(heldMessage)
            .where(eq(heldMessage.workspaceId, workspaceId))
            .orderBy(heldMessage.messageId)
            .limit(limit)
        : ([] as (typeof heldMessage.$inferSelect & { version: string })[]),
    );
    const sent: typeof rows = [];
    try {
      for (const row of rows) {
        await send(row.queue, envelopeSchema.parse(row.envelope));
        sent.push(row);
      }
    } finally {
      if (sent.length)
        await withWorkspace(db, workspaceId, async (tx) => {
          for (const row of sent)
            await tx
              .delete(heldMessage)
              .where(
                and(
                  eq(heldMessage.queue, row.queue),
                  eq(heldMessage.messageId, row.messageId),
                  sql`xmin::text = ${row.version}`,
                ),
              );
        });
    }
    return sent.length;
  };
  return {
    paused: (workspaceId: string) =>
      withWorkspace(db, workspaceId, (tx) => workspaceSuspendedAsSystem(tx, workspaceId)),
    hold: (queue: string, envelope: Envelope) =>
      withWorkspace(db, envelope.workspaceId, async (tx) => {
        await tx
          .insert(heldMessage)
          .values({ queue, messageId: envelope.id, workspaceId: envelope.workspaceId, envelope, heldAt: now() })
          // Never DoNothing: a release may be about to delete the row, and only a written row survives that.
          .onConflictDoUpdate({ target: [heldMessage.queue, heldMessage.messageId], set: { heldAt: now() } });
      }),
    release,
    /** True while any message of the workspace is still held: its emails wait on purpose (AIV-P2-242). */
    waiting: (workspaceId: string) =>
      withWorkspace(
        db,
        workspaceId,
        async (tx) =>
          (
            await tx
              .select({ id: heldMessage.messageId })
              .from(heldMessage)
              .where(eq(heldMessage.workspaceId, workspaceId))
              .limit(1)
          ).length > 0,
      ),
    /** `release` for each workspace; one that fails is reported and does not stop the others. */
    async releaseAll(
      workspaceIds: string[],
      send: (queue: string, envelope: Envelope) => Promise<unknown>,
      limit: number,
      onFailed: (workspaceId: string, error: unknown) => void,
    ): Promise<number> {
      let released = 0;
      for (const workspaceId of workspaceIds)
        try {
          released += await release(workspaceId, send, limit);
        } catch (error) {
          onFailed(workspaceId, error);
        }
      return released;
    },
  };
}
