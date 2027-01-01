import type { AuditContract } from '@credalent/audit';
import { DbQueryError, type Tx } from '@credalent/db/client';
import { lockInTransaction } from '@credalent/db/with-workspace';
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte, notInArray, sql } from 'drizzle-orm';
import type { SupportAccessStore } from '../application/supportAccess.ts';
import { JOB_SCOPED_ROLES } from '../domain/permissions.ts';
import type { WorkspaceStore } from '../application/workspaces.ts';
import {
  AI_CALL_COUNTERS,
  AI_DAILY_TOKEN_BUDGET,
  pickActiveWorkspace,
  usageWindow,
  WorkspaceError,
  type AiCallEntry,
  type AiCallUse,
  type AiTokenUse,
  type Role,
  type WorkspaceBellFact,
  type WorkspaceStatusFact,
  type WorkspaceSummary,
} from '../domain/workspace.ts';
import {
  activeWorkspace,
  aiCallDay,
  aiTokenUsage,
  branding,
  client,
  connectorConfirmation,
  directory,
  handOver,
  invitation,
  ownerChange,
  jobGrant,
  member,
  recruiterJob,
  settings,
  supportAccess,
  teamImport,
  workGroup,
  workspace,
} from './schema.ts';
import { SupportAccessError } from '../domain/supportAccess.ts';
import { groupStore } from './groups.ts';
import { joinStore } from './join.ts';

const memberColumns = {
  userId: member.userId,
  workspaceId: member.workspaceId,
  role: member.role,
  status: member.status,
  title: member.title,
};

const inWorkspace = (workspaceId: string) => eq(member.workspaceId, workspaceId);

const clientColumns = { id: client.id, name: client.name, archivedAt: client.archivedAt };
const grantColumns = {
  id: jobGrant.id,
  userId: jobGrant.userId,
  jobId: jobGrant.jobId,
  clientId: jobGrant.clientId,
  grantedBy: jobGrant.grantedBy,
  grantedAt: jobGrant.grantedAt,
};
// Never the token hash: nothing outside the lookup needs it.
const invitationColumns = {
  id: invitation.id,
  email: invitation.email,
  name: invitation.name,
  role: invitation.role,
  title: invitation.title,
  jobIds: invitation.jobIds,
  clientIds: invitation.clientIds,
  groupId: invitation.groupId,
  channel: invitation.channel,
  words: invitation.words,
  invitedBy: invitation.invitedBy,
  expiresAt: invitation.expiresAt,
  acceptedAt: invitation.acceptedAt,
  revokedAt: invitation.revokedAt,
  createdAt: invitation.createdAt,
};

/** The unique name index refuses a duplicate in any case; anything else is rethrown. */
const nameTaken = (error: unknown): never => {
  if (error instanceof DbQueryError && error.constraint === 'client_workspace_name_idx')
    throw new WorkspaceError('client_exists');
  throw error;
};

/** A PostgreSQL array literal of uuids read back from the database, for `current_setting(...)::uuid[]`. */
const uuidArray = (ids: string[]) => `{${ids.join(',')}}`;

/** Every client of the workspace, archived too, in its scoped transaction. */
export const readClients = (tx: Tx, workspaceId: string) =>
  tx.select(clientColumns).from(client).where(eq(client.workspaceId, workspaceId));

/**
 * The workspaces store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer;
 * row-level security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function workspaceStore(tx: Tx, audit: AuditContract): WorkspaceStore {
  return {
    ...groupStore(tx),
    ...joinStore(tx),
    async insertWorkspace(values) {
      const [row] = await tx.insert(workspace).values(values).returning();
      if (!row) throw new Error('insert into workspaces.workspace returned no row');
      await tx.insert(directory).values({ workspaceId: row.id, createdAt: row.createdAt });
      return row;
    },
    async findWorkspace(workspaceId) {
      const [row] = await tx.select().from(workspace).where(eq(workspace.id, workspaceId));
      return row ?? null;
    },
    setActiveWorkspace: (userId, workspaceId) => activeWorkspaceStore(tx).set(userId, workspaceId),
    async clearActiveWorkspace(userId, workspaceId) {
      await tx
        .delete(activeWorkspace)
        .where(and(eq(activeWorkspace.userId, userId), eq(activeWorkspace.workspaceId, workspaceId)));
    },
    async insertMember(values) {
      return (
        (
          await tx
            .insert(member)
            .values(values)
            .onConflictDoNothing({ target: [member.workspaceId, member.userId] })
            .returning({ userId: member.userId })
        ).length > 0
      );
    },
    async findMember(workspaceId, userId) {
      const [row] = await tx
        .select(memberColumns)
        .from(member)
        .where(and(inWorkspace(workspaceId), eq(member.userId, userId)));
      return row ?? null;
    },
    async findMemberSince(workspaceId, userId) {
      const [row] = await tx
        .select({ ...memberColumns, since: member.createdAt })
        .from(member)
        .where(and(inWorkspace(workspaceId), eq(member.userId, userId)));
      return row ?? null;
    },
    listMembers: (workspaceId) =>
      tx.select(memberColumns).from(member).where(inWorkspace(workspaceId)).orderBy(asc(member.createdAt)),
    lockMembers: (workspaceId) =>
      tx
        .select(memberColumns)
        .from(member)
        .where(inWorkspace(workspaceId))
        .orderBy(asc(member.userId)) // a stable lock order, so concurrent changes cannot deadlock
        .for('update'),
    async updateRole(workspaceId, userId, role) {
      await tx
        .update(member)
        .set({ role })
        .where(and(inWorkspace(workspaceId), eq(member.userId, userId)));
    },
    async shareWorkspace(workspaceId) {
      const [row] = await tx.select().from(workspace).where(eq(workspace.id, workspaceId)).for('key share');
      return row ?? null;
    },
    async lockWorkspace(workspaceId) {
      const [row] = await tx.select().from(workspace).where(eq(workspace.id, workspaceId)).for('no key update');
      return row ?? null;
    },
    async lockWorkspaceStatus(workspaceId) {
      const [row] = await tx.select().from(workspace).where(eq(workspace.id, workspaceId)).for('update');
      return row ?? null;
    },
    async updateType(workspaceId, type) {
      await tx.update(workspace).set({ type }).where(eq(workspace.id, workspaceId));
    },
    async updateStatus(workspaceId, status) {
      await tx.update(workspace).set({ status }).where(eq(workspace.id, workspaceId));
    },
    async updateTrial(workspaceId, trialEndsOn, trialExtendedDays) {
      await tx.update(workspace).set({ trialEndsOn, trialExtendedDays }).where(eq(workspace.id, workspaceId));
    },
    async deleteWorkspace(workspaceId) {
      // Children first (asking to join goes with the workspace, by cascade): grants reference members and clients, and every table references the workspace.
      await tx.delete(aiTokenUsage).where(eq(aiTokenUsage.workspaceId, workspaceId));
      await tx.delete(aiCallDay).where(eq(aiCallDay.workspaceId, workspaceId));
      await tx.delete(settings).where(eq(settings.workspaceId, workspaceId));
      await tx.delete(branding).where(eq(branding.workspaceId, workspaceId));
      await tx.delete(supportAccess).where(accessOf(workspaceId));
      await tx.delete(connectorConfirmation).where(eq(connectorConfirmation.workspaceId, workspaceId));
      await tx.delete(handOver).where(eq(handOver.workspaceId, workspaceId));
      await tx.delete(ownerChange).where(eq(ownerChange.workspaceId, workspaceId));
      await tx.delete(jobGrant).where(eq(jobGrant.workspaceId, workspaceId));
      // Groups go with their member, client and job rows (cascade); they and the choices reference members and clients.
      await tx.delete(recruiterJob).where(eq(recruiterJob.workspaceId, workspaceId));
      await tx.delete(workGroup).where(eq(workGroup.workspaceId, workspaceId));
      await tx.delete(invitation).where(eq(invitation.workspaceId, workspaceId));
      // Its rows go with it (cascade).
      await tx.delete(teamImport).where(eq(teamImport.workspaceId, workspaceId));
      await tx.delete(client).where(eq(client.workspaceId, workspaceId));
      await tx.delete(member).where(inWorkspace(workspaceId));
      await tx.delete(activeWorkspace).where(eq(activeWorkspace.workspaceId, workspaceId));
      await tx.delete(directory).where(eq(directory.workspaceId, workspaceId));
      await tx.delete(workspace).where(eq(workspace.id, workspaceId));
    },
    async countClients(workspaceId) {
      const [row] = await tx
        .select({ n: count() })
        .from(client)
        .where(and(eq(client.workspaceId, workspaceId), isNull(client.archivedAt)));
      return row?.n ?? 0;
    },
    listClients: (workspaceId) =>
      tx.select(clientColumns).from(client).where(eq(client.workspaceId, workspaceId)).orderBy(asc(client.name)),
    async findClient(workspaceId, clientId) {
      const [row] = await tx
        .select(clientColumns)
        .from(client)
        .where(and(eq(client.workspaceId, workspaceId), eq(client.id, clientId)));
      return row ?? null;
    },
    async insertClient(workspaceId, values) {
      const [row] = await tx
        .insert(client)
        .values({ ...values, workspaceId })
        .returning(clientColumns)
        .catch(nameTaken);
      if (!row) throw new Error('insert into workspaces.client returned no row');
      return row;
    },
    async renameClient(workspaceId, clientId, name) {
      const rows = await tx
        .update(client)
        .set({ name })
        .where(and(eq(client.workspaceId, workspaceId), eq(client.id, clientId)))
        .returning({ id: client.id })
        .catch(nameTaken);
      return rows.length > 0;
    },
    async archiveClient(workspaceId, clientId) {
      const rows = await tx
        .update(client)
        // shortcut: the database clock, like every created_at in this module; move to the Clock port when it has one.
        .set({ archivedAt: sql`coalesce(${client.archivedAt}, now())` })
        .where(and(eq(client.workspaceId, workspaceId), eq(client.id, clientId)))
        .returning({ id: client.id });
      return rows.length > 0;
    },
    async readBranding(workspaceId) {
      const [row] = await tx
        .select({ accent: branding.accent, logoFileId: branding.logoFileId, brandColor: branding.brandColor })
        .from(branding)
        .where(eq(branding.workspaceId, workspaceId));
      return row ?? null;
    },
    async writeBranding(workspaceId, { name, accent, logoFileId, brandColor }, updatedBy) {
      await tx.update(workspace).set({ name }).where(eq(workspace.id, workspaceId));
      await tx
        .insert(branding)
        .values({ workspaceId, accent, logoFileId, brandColor, updatedBy })
        // shortcut: the database clock, like every timestamp in this module; move to the Clock port when it has one.
        .onConflictDoUpdate({
          target: branding.workspaceId,
          set: { accent, logoFileId, brandColor, updatedBy, updatedAt: sql`now()` },
        });
    },
    readSettings: (workspaceId) => readSettings(tx, workspaceId),
    async writeSettings(workspaceId, value, updatedBy) {
      await tx
        .insert(settings)
        .values({ workspaceId, value, updatedBy })
        // shortcut: the database clock, like every timestamp in this module; move to the Clock port when it has one.
        .onConflictDoUpdate({ target: settings.workspaceId, set: { value, updatedBy, updatedAt: sql`now()` } });
    },
    async insertConfirmation(workspaceId, confirmation) {
      await tx.insert(connectorConfirmation).values({ ...confirmation, workspaceId });
    },
    async findConfirmation(workspaceId, id, userId) {
      const [found] = await tx
        .select()
        .from(connectorConfirmation)
        .where(
          and(
            eq(connectorConfirmation.workspaceId, workspaceId),
            eq(connectorConfirmation.id, id),
            eq(connectorConfirmation.userId, userId),
          ),
        );
      return found ?? null;
    },
    async useConfirmation(workspaceId, { id, userId, tool, inputHash, at }) {
      // One statement: of two concurrent confirms, the second waits on the row lock, then finds it used.
      const used = await tx
        .update(connectorConfirmation)
        // Applied: only the assistant's name is still needed, for the page of a used link (AIV-P1-548).
        .set({ usedAt: at, input: sql`jsonb_set(${connectorConfirmation.input}, '{fields}', '{}')` })
        .where(
          and(
            eq(connectorConfirmation.workspaceId, workspaceId),
            eq(connectorConfirmation.id, id),
            eq(connectorConfirmation.userId, userId),
            eq(connectorConfirmation.tool, tool),
            eq(connectorConfirmation.inputHash, inputHash),
            isNull(connectorConfirmation.usedAt),
            gt(connectorConfirmation.expiresAt, at),
          ),
        )
        .returning({ id: connectorConfirmation.id });
      return used.length === 1;
    },
    listGrants: (workspaceId, userId) =>
      tx
        .select(grantColumns)
        .from(jobGrant)
        .where(and(eq(jobGrant.workspaceId, workspaceId), userId ? eq(jobGrant.userId, userId) : undefined))
        .orderBy(asc(jobGrant.grantedAt)),
    async insertGrant(workspaceId, values) {
      const [row] = await tx
        .insert(jobGrant)
        .values({ ...values, workspaceId })
        .onConflictDoNothing()
        .returning(grantColumns);
      return row ?? null;
    },
    async deleteGrant(workspaceId, grantId) {
      const [row] = await tx
        .delete(jobGrant)
        .where(and(eq(jobGrant.workspaceId, workspaceId), eq(jobGrant.id, grantId)))
        .returning(grantColumns);
      return row ?? null;
    },
    async deleteJobGrant(workspaceId, userId, jobId) {
      const [row] = await tx
        .delete(jobGrant)
        .where(and(eq(jobGrant.workspaceId, workspaceId), eq(jobGrant.userId, userId), eq(jobGrant.jobId, jobId)))
        .returning(grantColumns);
      return row ?? null;
    },
    deleteGrantsOf: (workspaceId, userId) =>
      tx
        .delete(jobGrant)
        .where(and(eq(jobGrant.workspaceId, workspaceId), eq(jobGrant.userId, userId)))
        .returning(grantColumns),
    async insertInvitation(workspaceId, values) {
      const [row] = await tx
        .insert(invitation)
        .values({ ...values, workspaceId })
        .returning(invitationColumns);
      if (!row) throw new Error('insert into workspaces.invitation returned no row');
      return row;
    },
    async claimInvitationRequest(workspaceId, requestKey) {
      await lockInTransaction(tx, `workspaces.invitation_request:${workspaceId}:${requestKey}`);
      return tx
        .select(invitationColumns)
        .from(invitation)
        .where(and(eq(invitation.workspaceId, workspaceId), eq(invitation.requestKey, requestKey)))
        .orderBy(asc(invitation.createdAt), asc(invitation.email));
    },
    listInvitations: (workspaceId) =>
      tx
        .select(invitationColumns)
        .from(invitation)
        .where(
          and(eq(invitation.workspaceId, workspaceId), isNull(invitation.acceptedAt), isNull(invitation.revokedAt)),
        )
        .orderBy(desc(invitation.createdAt)),
    async findInvitationByHash(workspaceId, tokenHash, lock) {
      const query = tx
        .select(invitationColumns)
        .from(invitation)
        .where(and(eq(invitation.workspaceId, workspaceId), eq(invitation.tokenHash, tokenHash)));
      const [row] = await (lock ? query.for('update') : query);
      return row ?? null;
    },
    async replaceInvitationToken(workspaceId, invitationId, tokenHash, expiresAt, channel) {
      const [row] = await tx
        .update(invitation)
        .set({ tokenHash, expiresAt, channel })
        .where(
          and(
            eq(invitation.workspaceId, workspaceId),
            eq(invitation.id, invitationId),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
          ),
        )
        .returning(invitationColumns);
      return row ?? null;
    },
    async closeInvitation(workspaceId, invitationId, field, at) {
      const rows = await tx
        .update(invitation)
        .set({ [field]: at })
        .where(
          and(
            eq(invitation.workspaceId, workspaceId),
            eq(invitation.id, invitationId),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
          ),
        )
        .returning({ id: invitation.id });
      return rows.length > 0;
    },
    async activateMember(values) {
      await tx
        .insert(member)
        .values({ ...values, status: 'active' })
        .onConflictDoUpdate({
          target: [member.workspaceId, member.userId],
          set: { role: values.role, title: values.title, status: 'active' },
        });
    },
    async readHandOver(workspaceId) {
      const [row] = await tx
        .select({
          fromUserId: handOver.fromUserId,
          toUserId: handOver.toUserId,
          status: handOver.status,
          acceptedAt: handOver.acceptedAt,
        })
        .from(handOver)
        .where(eq(handOver.workspaceId, workspaceId));
      return row ?? null;
    },
    async writeHandOver(workspaceId, values) {
      await tx
        .insert(handOver)
        .values({ workspaceId, ...values })
        .onConflictDoUpdate({ target: handOver.workspaceId, set: values });
    },
    async deleteHandOver(workspaceId) {
      await tx.delete(handOver).where(eq(handOver.workspaceId, workspaceId));
    },
    async readOwnerChange(workspaceId) {
      const [row] = await tx
        .select({
          fromUserId: ownerChange.fromUserId,
          toUserId: ownerChange.toUserId,
          askedBy: ownerChange.askedBy,
          agreedBy: ownerChange.agreedBy,
          applyAt: ownerChange.applyAt,
        })
        .from(ownerChange)
        .where(eq(ownerChange.workspaceId, workspaceId));
      return row ?? null;
    },
    async writeOwnerChange(workspaceId, values) {
      await tx.insert(ownerChange).values({ workspaceId, ...values });
    },
    async deleteOwnerChange(workspaceId) {
      const gone = await tx
        .delete(ownerChange)
        .where(eq(ownerChange.workspaceId, workspaceId))
        .returning({ id: ownerChange.workspaceId });
      return gone.length > 0;
    },
    lockPerson: (workspaceId, userId) => lockInTransaction(tx, `workspaces.person:${workspaceId}:${userId}`),
    async updateMemberStatus(workspaceId, userId, status) {
      await tx
        .update(member)
        .set({ status })
        .where(and(inWorkspace(workspaceId), eq(member.userId, userId)));
    },
    async setJobScope(reach, people = false) {
      await tx.execute(sql`select set_config('app.job_scope', ${reach ? 'granted' : 'all'}, true),
        set_config('app.job_ids', ${uuidArray(reach?.jobIds ?? [])}, true),
        set_config('app.client_ids', ${uuidArray(reach?.clientIds ?? [])}, true),
        set_config('app.job_hidden_ids', ${uuidArray(reach?.hiddenJobIds ?? [])}, true),
        set_config('app.person_scope', ${people ? 'jobs' : ''}, true)`);
    },
    async audit(workspaceId, actorUserId, values) {
      await audit.record({ tx, workspaceId, actor: { type: 'user', id: actorUserId } }, values);
    },
    async operatorAudit(workspaceId, operatorId, values, inWorkspaceOnly) {
      // The platform log takes only its listed value keys, so `inWorkspaceOnly` stays in the workspace's entry.
      await audit.record(
        { tx, workspaceId, actor: { type: 'operator', id: operatorId } },
        inWorkspaceOnly ? { ...values, after: { ...values.after, ...inWorkspaceOnly } } : values,
      );
      const { action, subject, note, before, after } = values;
      await audit.recordPlatform(
        {
          actorId: operatorId,
          action,
          subject,
          ...(note && { note }),
          ...(before && { before }),
          ...(after && { after }),
        },
        tx,
      );
    },
    platformAudit: (entry) => audit.recordPlatform(entry, tx),
  };
}

/** The active-workspace pointer, by user id only (it is not workspace-owned; see the schema). */
export function activeWorkspaceStore(tx: Tx): {
  get(userId: string): Promise<string | null>;
  set(userId: string, workspaceId: string): Promise<void>;
} {
  return {
    async get(userId) {
      const [row] = await tx
        .select({ workspaceId: activeWorkspace.workspaceId })
        .from(activeWorkspace)
        .where(eq(activeWorkspace.userId, userId));
      return row?.workspaceId ?? null;
    },
    async set(userId, workspaceId) {
      await tx
        .insert(activeWorkspace)
        .values({ userId, workspaceId })
        .onConflictDoUpdate({ target: activeWorkspace.userId, set: { workspaceId, updatedAt: sql`now()` } });
    },
  };
}

/**
 * The user's own memberships with one status, active unless `paused` is asked for (AIV-P2-212), oldest first, read in
 * `tx`, a transaction of its own (composition.ts opens it). This is the named cross-workspace read (ADR-005 point 4) through member_own_read; only this function sets `app.user_id`, which
 * the database refuses while a workspace is open (throws), and clears after the read. The architecture rule
 * `own-membership-read` is a tripwire.
 */
export async function listOwnMemberships(
  tx: Tx,
  userId: string,
  status: 'active' | 'paused' = 'active',
): Promise<{ workspaceId: string; role: Role }[]> {
  // The database refuses the setting inside a workspace transaction, and it is cleared straight after the one read, so
  // it can never widen a workspace-scoped transaction's member reads.
  const opened = await tx.execute(
    sql`select set_config('app.user_id', ${userId}, true) where coalesce(current_setting('app.workspace_id', true), '') = ''`,
  );
  if (opened.length === 0) throw new Error('listOwnMemberships needs a transaction with no workspace open');
  const rows = await tx
    .select({ workspaceId: member.workspaceId, role: member.role })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.status, status)))
    .orderBy(asc(member.createdAt), asc(member.workspaceId));
  await tx.execute(sql`select set_config('app.user_id', '', true)`);
  return rows;
}

/**
 * The user's active workspace checked against their active memberships, and the pointer moved when it names one they
 * left (AIV-P2-060), all in `tx`, a transaction of its own (composition.ts opens it).
 */
export async function resolveActiveWorkspace(tx: Tx, userId: string): Promise<string | null> {
  const memberOf = await listOwnMemberships(tx, userId);
  const pointer = activeWorkspaceStore(tx);
  const current = await pointer.get(userId);
  const next = pickActiveWorkspace(
    current,
    memberOf.map((r) => r.workspaceId),
  );
  if (next && next !== current) await pointer.set(userId, next);
  return next;
}

/** Every workspace id in the platform directory, newest first (not workspace-owned; see the schema). */
export async function listDirectory(tx: Tx): Promise<string[]> {
  const rows = await tx
    .select({ id: directory.workspaceId })
    .from(directory)
    .orderBy(desc(directory.createdAt), desc(directory.workspaceId));
  return rows.map((r) => r.id);
}

/** The workspace's platform facts, over its own scoped transaction; the filter and RLS both apply. */
export async function readSummary(tx: Tx, workspaceId: string): Promise<Omit<WorkspaceSummary, 'trialEnded'> | null> {
  const [found] = await tx
    .select({
      id: workspace.id,
      name: workspace.name,
      type: workspace.type,
      createdAt: workspace.createdAt,
      synthetic: workspace.synthetic,
      status: workspace.status,
      trialEndsOn: workspace.trialEndsOn,
      trialExtendedDays: workspace.trialExtendedDays,
      trialSeats: workspace.trialSeats,
    })
    .from(workspace)
    .where(eq(workspace.id, workspaceId));
  if (!found) return null;
  const [members] = await tx
    .select({ n: count() })
    .from(member)
    .where(and(inWorkspace(workspaceId), inArray(member.status, ['active', 'paused'])));
  const summary = { ...found, activeMembers: members?.n ?? 0 };
  if (!found.trialSeats) return summary;
  const [places] = await tx
    .select({ n: count() })
    .from(member)
    .where(
      and(
        inWorkspace(workspaceId),
        inArray(member.status, ['active', 'paused']),
        notInArray(member.role, [...JOB_SCOPED_ROLES]),
      ),
    );
  return { ...summary, placeMembers: places?.n ?? 0 };
}

/**
 * Every workspace's facts for the operator bell (AIV-P2-230), oldest first, in one statement: the database function moves
 * the transaction into each workspace's scope in turn, so the unchanged tenant policies show it that row and no other.
 */
export async function readBellFacts(tx: Tx): Promise<WorkspaceBellFact[]> {
  const rows = await tx.execute<{
    id: string;
    name: string;
    status: WorkspaceBellFact['status'];
    created_at: string | Date;
    trial_ends_on: string | null;
  }>(sql`select id, name, status, created_at, trial_ends_on::text from workspaces.list_bell_facts()`);
  return rows.map(({ created_at, trial_ends_on, ...row }) => ({
    ...row,
    createdAt: new Date(created_at),
    trialEndsOn: trial_ends_on,
  }));
}

/** The workspace's stored settings (AIV-P1-051), before defaults; null when none were ever saved. */
export async function readSettings(tx: Tx, workspaceId: string): Promise<Record<string, unknown> | null> {
  const [row] = await tx.select({ value: settings.value }).from(settings).where(eq(settings.workspaceId, workspaceId));
  return row?.value ?? null;
}

/** The workspace's status and created date only (AIV-P2-051), over its own scoped transaction; the filter and RLS apply. */
export async function readStatus(
  tx: Tx,
  workspaceId: string,
): Promise<(Omit<WorkspaceStatusFact, 'trialEnded'> & { trialEndsOn: string | null }) | null> {
  const [found] = await tx
    .select({
      id: workspace.id,
      status: workspace.status,
      createdAt: workspace.createdAt,
      trialEndsOn: workspace.trialEndsOn,
    })
    .from(workspace)
    .where(eq(workspace.id, workspaceId));
  return found ?? null;
}

/** An active member's role (null for anyone else) and their job grants, over the workspace's own scoped transaction. */
export async function readAccess(tx: Tx, workspaceId: string, userId: string) {
  const [found] = await tx
    .select({ role: member.role })
    .from(member)
    .where(and(inWorkspace(workspaceId), eq(member.userId, userId), eq(member.status, 'active')));
  const grants = await tx
    .select(grantColumns)
    .from(jobGrant)
    .where(and(eq(jobGrant.workspaceId, workspaceId), eq(jobGrant.userId, userId)));
  return { role: found?.role ?? null, grants };
}

const accessOf = (workspaceId: string) => eq(supportAccess.workspaceId, workspaceId);

/** Support access over a workspace-scoped transaction: the filter here, row-level security behind it. */
export function supportAccessStore(tx: Tx): SupportAccessStore {
  return {
    async insert(access) {
      try {
        await tx.insert(supportAccess).values(access);
      } catch (error) {
        // Two operators asking at once: the open-row index refuses the second.
        if (error instanceof DbQueryError && error.code === '23505') throw new SupportAccessError('already_open');
        throw error;
      }
    },
    async latest(workspaceId, hold) {
      const query = tx
        .select()
        .from(supportAccess)
        .where(accessOf(workspaceId))
        .orderBy(desc(supportAccess.requestedAt), desc(supportAccess.id))
        .limit(1);
      const [row] = await (hold ? query.for(hold) : query);
      return row ?? null;
    },
    async find(workspaceId, id) {
      const [row] = await tx
        .select()
        .from(supportAccess)
        .where(and(accessOf(workspaceId), eq(supportAccess.id, id)));
      return row ?? null;
    },
    async move(access, from, change) {
      const rows = await tx
        .update(supportAccess)
        .set(change)
        .where(and(accessOf(access.workspaceId), eq(supportAccess.id, access.id), eq(supportAccess.status, from)))
        .returning({ id: supportAccess.id });
      return rows.length > 0;
    },
  };
}

/** The workspace's active owner and admins (ADR-029 point 9), over its scoped transaction. */
export async function readAdmins(tx: Tx, workspaceId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: member.userId })
    .from(member)
    .where(and(inWorkspace(workspaceId), eq(member.status, 'active'), inArray(member.role, ['owner', 'admin'])))
    .orderBy(asc(member.createdAt), asc(member.userId));
  return rows.map((r) => r.userId);
}

/** The workspace's active owner, admins and recruiters, over its scoped transaction. */
export async function readRecruiters(tx: Tx, workspaceId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: member.userId })
    .from(member)
    .where(and(inWorkspace(workspaceId), eq(member.status, 'active'), notInArray(member.role, [...JOB_SCOPED_ROLES])));
  return rows.map((r) => r.userId);
}

/** The workspace's active members with one of these roles: ids and roles only. */
export async function readMembersByRole<R extends Role>(tx: Tx, workspaceId: string, roles: readonly R[]) {
  if (!roles.length) return [];
  const rows = await tx
    .select({ userId: member.userId, role: member.role })
    .from(member)
    .where(and(inWorkspace(workspaceId), eq(member.status, 'active'), inArray(member.role, [...roles])));
  return rows as { userId: string; role: R }[];
}

/** The workspace's first owner or admin, its creator (createWorkspace adds them first), over its own scoped transaction. */
export async function readCreator(tx: Tx, workspaceId: string): Promise<string | null> {
  const [found] = await tx
    .select({ userId: member.userId })
    .from(member)
    .where(and(inWorkspace(workspaceId), inArray(member.role, ['owner', 'admin'])))
    .orderBy(asc(member.createdAt), asc(member.userId))
    .limit(1);
  return found?.userId ?? null;
}

/**
 * The AI ledger's rows of one workspace from `sinceDay` on, and the first day each task and template version was
 * counted there, for the operator console (AIV-P2-253, ADR-012): counts only. The filter, then row-level security.
 */
export async function readAiCalls(tx: Tx, workspaceId: string, sinceDay: string): Promise<AiCallUse> {
  const rows = await tx
    .select()
    .from(aiCallDay)
    .where(and(eq(aiCallDay.workspaceId, workspaceId), gte(aiCallDay.usageDay, sinceDay)));
  const firstDays = await tx
    .select({
      task: aiCallDay.task,
      templateVersion: aiCallDay.templateVersion,
      firstDay: sql<string>`min(${aiCallDay.usageDay})::text`,
    })
    .from(aiCallDay)
    .where(eq(aiCallDay.workspaceId, workspaceId))
    .groupBy(aiCallDay.task, aiCallDay.templateVersion);
  return { rows: rows.map(({ usageDay, ...row }) => ({ ...row, day: usageDay })), firstDays };
}

/** The AI ledger (AIV-P2-252), over a workspace-scoped transaction. One statement, so concurrent requests lose no count. */
export async function addAiCalls(tx: Tx, entry: AiCallEntry) {
  const { workspaceId, day, task, templateVersion, deployment } = entry;
  await tx
    .insert(aiCallDay)
    .values({
      workspaceId,
      usageDay: day,
      task,
      templateVersion,
      deployment,
      ...Object.fromEntries(AI_CALL_COUNTERS.map((counter) => [counter, entry[counter]])),
    })
    .onConflictDoUpdate({
      target: [
        aiCallDay.workspaceId,
        aiCallDay.usageDay,
        aiCallDay.task,
        aiCallDay.templateVersion,
        aiCallDay.deployment,
      ],
      set: Object.fromEntries(
        AI_CALL_COUNTERS.map((counter) => [
          counter,
          sql`${aiCallDay[counter]} + excluded.${sql.identifier(aiCallDay[counter].name)}`,
        ]),
      ),
    });
}

const budgetOf = (override: number | null) => override ?? AI_DAILY_TOKEN_BUDGET.default;

/** Daily AI token use (AIV-P0-033) and its budget (AIV-P2-038), over a workspace-scoped transaction; the filter and RLS both apply. */

export function aiTokenUsageStore(tx: Tx) {
  return {
    /** The day's tokens and the budget in force, in one statement. Throws when the workspace is not visible. */
    async spent(workspaceId: string, day: string) {
      const [found] = await tx
        .select({ override: workspace.aiDailyTokenBudget, tokens: aiTokenUsage.tokens })
        .from(workspace)
        .leftJoin(aiTokenUsage, and(eq(aiTokenUsage.workspaceId, workspace.id), eq(aiTokenUsage.usageDay, day)))
        .where(eq(workspace.id, workspaceId));
      if (!found) throw new Error('no such workspace in this scope');
      return { spent: found.tokens ?? 0, limit: budgetOf(found.override) };
    },
    // One statement, so concurrent calls from any process never lose an increment (no read-then-write).
    async add(workspaceId: string, day: string, tokens: number) {
      await tx
        .insert(aiTokenUsage)
        .values({ workspaceId, usageDay: day, tokens })
        .onConflictDoUpdate({
          target: [aiTokenUsage.workspaceId, aiTokenUsage.usageDay],
          set: { tokens: sql`${aiTokenUsage.tokens} + excluded.tokens` },
        });
    },
    /** The budget and the `days` UTC days ending on `today`; null when the workspace is not visible. */
    async usage(workspaceId: string, today: string, days: number): Promise<AiTokenUse | null> {
      const [found] = await tx
        .select({ override: workspace.aiDailyTokenBudget })
        .from(workspace)
        .where(eq(workspace.id, workspaceId));
      if (!found) return null;
      const window = usageWindow(today, days, []);
      const used = await tx
        .select({ day: aiTokenUsage.usageDay, tokens: aiTokenUsage.tokens })
        .from(aiTokenUsage)
        .where(
          and(
            eq(aiTokenUsage.workspaceId, workspaceId),
            gte(aiTokenUsage.usageDay, window.at(-1)?.day ?? today),
            lte(aiTokenUsage.usageDay, today),
          ),
        );
      return {
        dailyBudget: budgetOf(found.override),
        overridden: found.override !== null,
        days: usageWindow(today, days, used),
      };
    },
    /**
     * Sets the override (null: back to the default) under a row lock, so concurrent changes record a true "before".
     * Returns the budget in force before; null when the workspace is not visible.
     */
    async setDailyBudget(workspaceId: string, override: number | null): Promise<number | null> {
      const [found] = await tx
        .select({ override: workspace.aiDailyTokenBudget })
        .from(workspace)
        .where(eq(workspace.id, workspaceId))
        // Serialises budget changes without waiting behind every request's KEY SHARE (only a status change needs that).
        .for('no key update');
      if (!found) return null;
      await tx.update(workspace).set({ aiDailyTokenBudget: override }).where(eq(workspace.id, workspaceId));
      return budgetOf(found.override);
    },
  };
}

/**
 * The business seed's only write here (AIV-P2-225): the day an example company signed up, and its trial's last day.
 * Refused for a workspace not flagged synthetic. The row filter and RLS both apply.
 */
export async function setExampleSignUp(
  tx: Tx,
  workspaceId: string,
  signUp: { createdAt: Date; trialEndsOn: string | null },
): Promise<void> {
  const changed = await tx
    .update(workspace)
    .set(signUp)
    // SAFETY: mutation check: dropped `synthetic` from this filter -> "the example-only writes refuse" failed
    .where(and(eq(workspace.id, workspaceId), eq(workspace.synthetic, true)))
    .returning({ id: workspace.id });
  if (changed.length === 0) throw new Error('synthetic workspaces only');
}

/**
 * A subscription ends the workspace's trial (AIV-P5-057), in that subscription's transaction.
 * The row filter and RLS both apply.
 */
export const endTrialAsSystem = async (tx: Tx, workspaceId: string): Promise<string | null> => {
  const [before] = await tx
    .select({ trialEndsOn: workspace.trialEndsOn })
    .from(workspace)
    .where(eq(workspace.id, workspaceId))
    .for('update');
  await tx.update(workspace).set({ trialEndsOn: null }).where(eq(workspace.id, workspaceId));
  return before?.trialEndsOn ?? null;
};

/** The trial a deleted subscription had cleared comes back (AIV-P2-240), unless the workspace has another by now. */
export const restoreTrialAsSystem = async (tx: Tx, workspaceId: string, endsOn: string): Promise<void> => {
  await tx
    .update(workspace)
    .set({ trialEndsOn: endsOn })
    .where(and(eq(workspace.id, workspaceId), isNull(workspace.trialEndsOn)));
};
