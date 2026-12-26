import type { Tx } from '@credalent/db/client';
import { and, asc, desc, eq, gt, isNull } from 'drizzle-orm';
import { withDefaults } from '../domain/settings.ts';
import { readClients, readSettings } from './repository.ts';
import { branding, invitation, jobGrant, member, workspace } from './schema.ts';

// What support reads of a workspace while its admin allows it (AIV-P5-083, ADR-030 point 3): the workspaces rows only.
// Each runs in the grant's own scoped transaction, so the tenant policies apply beside the filter. Columns are named,
// and the workspace's settings are spread whole: either way a new field fails the exact-keys test until someone adds it
// there, which is the decision that support may read it.

export async function supportSettingsAsSystem(tx: Tx, workspaceId: string) {
  const [found] = await tx
    .select({ name: workspace.name, type: workspace.type, hiringFocus: workspace.hiringFocus })
    .from(workspace)
    .where(eq(workspace.id, workspaceId));
  const [brand] = await tx
    .select({ accent: branding.accent, brandColor: branding.brandColor, logoFileId: branding.logoFileId })
    .from(branding)
    .where(eq(branding.workspaceId, workspaceId));
  // The Microsoft organisation's id stays out: Teams shows as on or off under integrations.
  const { teamsTranscripts, ...settings } = withDefaults(await readSettings(tx, workspaceId));
  return {
    name: found?.name ?? '',
    type: found?.type ?? null,
    hiringFocus: found?.hiringFocus ?? '',
    accent: brand?.accent ?? null,
    brandColor: brand?.brandColor ?? null,
    hasLogo: !!brand?.logoFileId,
    teamsTranscripts: !!teamsTranscripts,
    ...settings,
  };
}

export async function supportMembersAsSystem(tx: Tx, workspaceId: string) {
  const members = await tx
    .select({ userId: member.userId, role: member.role, status: member.status })
    .from(member)
    .where(eq(member.workspaceId, workspaceId))
    .orderBy(asc(member.createdAt), asc(member.userId));
  const grants = await tx
    .select({ userId: jobGrant.userId, jobId: jobGrant.jobId, clientId: jobGrant.clientId })
    .from(jobGrant)
    .where(eq(jobGrant.workspaceId, workspaceId));
  return members.map((m) => ({
    ...m,
    jobIds: grants.flatMap((g) => (g.userId === m.userId && g.jobId ? [g.jobId] : [])),
    clientIds: grants.flatMap((g) => (g.userId === m.userId && g.clientId ? [g.clientId] : [])),
  }));
}

/** Invitations that can still be accepted; never the token or its hash. */
export const supportInvitationsAsSystem = (tx: Tx, workspaceId: string, now: Date) =>
  tx
    .select({
      email: invitation.email,
      name: invitation.name,
      role: invitation.role,
      createdAt: invitation.createdAt,
      expiresAt: invitation.expiresAt,
    })
    .from(invitation)
    .where(
      and(
        eq(invitation.workspaceId, workspaceId),
        isNull(invitation.acceptedAt),
        isNull(invitation.revokedAt),
        gt(invitation.expiresAt, now),
      ),
    )
    .orderBy(desc(invitation.createdAt));

export const supportClientsAsSystem = async (tx: Tx, workspaceId: string) =>
  (await readClients(tx, workspaceId)).map(({ id, name }) => ({ id, name }));
