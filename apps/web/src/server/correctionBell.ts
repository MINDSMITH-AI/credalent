import 'server-only';
import type { CorrectionBell } from '@credalent/candidates/composition';
import { closeNotifications, storeNotification } from '@credalent/notifications/composition';
import { membersByRoleAsSystem } from '@credalent/workspaces/composition';

// AIV-P5-061: a correction with a legal deadline waits on a workspace, so its owner and admins are told in the bell (and
// its "needs you" email), in the transaction that sends it: ids only, never the description or a name. Erasing the
// person removes the row with their other notifications.
// shortcut: a workspace suspended when the correction is sent is never told, then or on reactivation; add a
// reminder pass over unanswered tasks when a suspension outlasts a due date (the operator sees it waiting meanwhile).
// shortcut: the row is filed under the person's first record, so erasing that one of two removes it while the request
// still waits; file it under the request alone if two records become common.

export const correctionBell: CorrectionBell = {
  async sent(tx, workspaceId, requestId, candidateId) {
    // The owner is among the admins; a workspace that takes no new work has nobody who could act.
    const admins = await membersByRoleAsSystem(tx, workspaceId, ['admin']);
    if (!admins.length) return;
    await storeNotification(
      { tx, workspaceId },
      {
        userIds: admins.map((a) => a.userId),
        subject: 'data_correction',
        groupKey: `data_correction:${requestId}`,
        refId: requestId,
        candidateId,
        at: new Date(),
      },
    );
  },
  closed: (tx, workspaceId, requestId) =>
    closeNotifications({ tx, workspaceId }, { subject: 'data_correction', refId: requestId, at: new Date() }),
};
