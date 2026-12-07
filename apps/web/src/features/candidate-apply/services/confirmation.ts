import { credalentSender } from '@credalent/notifications';
import type { ApplyTarget } from '@credalent/jobs';
import type { WorkspaceContext } from '@credalent/workspaces';
import { CANDIDATE_HOME } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getNotifications } from '@/server/notifications';
import { countWord } from '../domain/apply.ts';
import { confirmationAllowed } from './limit.ts';

/**
 * Queues "Application sent for …" (AIV-P3-009), caused by the candidate's own send; the worker sends and retries it.
 * Nothing where sending is off (OUTBOUND), or once the address had its confirmations for the hour.
 */
export async function confirmApplication(
  ctx: WorkspaceContext,
  target: Pick<ApplyTarget, 'title' | 'descriptor' | 'competencyCount'>,
  { applicationId, personId, to }: { applicationId: string; personId: string; to: string },
): Promise<void> {
  const outbound = getNotifications();
  if (!outbound || !confirmationAllowed(to)) return;
  const { notifications, origin } = outbound;
  await notifications.queueEmail(ctx, {
    template: 'application-received',
    to,
    causedBy: applicationId,
    sender: credalentSender(target.descriptor),
    data: {
      jobTitle: target.title,
      descriptor: target.descriptor,
      competencies: countWord(target.competencyCount),
      receivedAt: new Date(),
      link: `${origin}${CANDIDATE_HOME}`,
      deleteUrl: notifications.deleteUrl(ctx.workspaceId, personId),
    },
  });
}
