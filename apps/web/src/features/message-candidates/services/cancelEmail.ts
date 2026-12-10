'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getNotifications } from '@/server/notifications';
import { inActiveWorkspace } from '@/server/workspace';

// "Cancel" on a scheduled email in a candidate's "Emails" (AIV-P2-075). The notifications module authorises
// `candidate.message` on the email's job, marks it cancelled and audits that last, all in this one transaction.

const cancelSchema = z.strictObject({ messageId: z.uuid() });

/** `cancelled`: it will not go (or had been cancelled already); `failed`: it has gone, or the cancel did not go through. */
export async function cancelEmail(input: unknown): Promise<'cancelled' | 'failed'> {
  const parsed = cancelSchema.safeParse(input);
  const out = getNotifications();
  if (!parsed.success || !out) return 'failed';
  try {
    const result = await inActiveWorkspace((ctx) => out.notifications.cancelScheduled(ctx, parsed.data.messageId));
    return result?.value ? 'cancelled' : 'failed';
  } catch (error) {
    unstable_rethrow(error);
    // The error's class only (AGENTS.md 1.2).
    log.error(
      { area: 'message-candidates', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'email cancel failed',
    );
    return 'failed';
  }
}
