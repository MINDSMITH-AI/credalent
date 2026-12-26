import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { Tx } from '@credalent/db/client';
import { credalentSender } from '@credalent/notifications';
import { closeNotifications, storeNotification } from '@credalent/notifications/composition';
import { createOperatorTeam } from '@credalent/ops/composition';
import type { SupportAccess, SupportAccessHooks } from '@credalent/workspaces';
import {
  createSupportAccess,
  workspaceNameAsSystem,
  type SupportAccessContract,
} from '@credalent/workspaces/composition';
import { getIdentity } from './auth';
import { clock } from './clock';
import { getDb } from './db';
import { env } from './env';
import { getNotifications } from './notifications';

// Support access (AIV-P5-060, ADR-030) wired for the app: the console asks, an admin of the workspace answers. The
// admins hear of a request from a "Needs you" row and, where sending is on, one email as their choices say.

/** Whether the person is on Credalent's operator team now: they never answer a request (ADR-030 point 2). */
export async function isOperator(userId: string, tx: Tx): Promise<boolean> {
  if (env().platformOperators.size === 0) return false;
  const user = await getIdentity().getUser(userId, { tx });
  if (!user) return false;
  // The team read on the caller's own transaction: a second pooled connection here can deadlock a busy pool (AIV-P2-061).
  const team = createOperatorTeam(tx, createAudit(getDb()), {
    configuredOwners: () => env().platformOperators,
    now: clock,
  });
  return !!(await team.roleOf(user.email));
}

async function asked(tx: Tx, access: SupportAccess, adminUserIds: string[]) {
  const { id, workspaceId, reason, expiresAt, requestedAt } = access;
  const outbound = getNotifications();
  const emailed = new Set<string>();
  if (outbound) {
    const sender = credalentSender((await workspaceNameAsSystem(tx, workspaceId)) ?? 'Credalent');
    const link = `${outbound.origin}/app/settings/support-access`;
    for (const userId of adminUserIds) {
      const to = (await getIdentity().getUser(userId, { tx }))?.email;
      if (!to) continue;
      const queued = await outbound.notifications.queueMemberEmail({ tx, workspaceId }, userId, {
        template: 'support-access-request',
        to,
        causedBy: id,
        sender,
        data: { reason, link },
        latest: expiresAt,
      });
      if (queued) emailed.add(userId);
    }
  }
  await storeNotification(
    { tx, workspaceId },
    {
      userIds: adminUserIds,
      subject: 'support_access',
      groupKey: `support_access:${id}`,
      refId: id,
      ownEmailed: emailed,
      at: requestedAt,
    },
  );
}

export const supportAccessHooks: SupportAccessHooks = {
  asked,
  closed: (tx, { id, workspaceId }) =>
    closeNotifications({ tx, workspaceId }, { subject: 'support_access', refId: id, at: clock() }),
};

let supportAccess: SupportAccessContract | undefined;
export const getSupportAccess = (): SupportAccessContract =>
  (supportAccess ??= createSupportAccess(getDb(), createAudit(getDb()), {
    isOperator,
    hooks: supportAccessHooks,
    now: clock,
  }));
