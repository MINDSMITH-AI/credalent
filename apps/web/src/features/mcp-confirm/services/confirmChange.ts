'use server';

import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { ForbiddenError } from '@credalent/workspaces';
import { personTools } from '@/features/mcp';
import { McpRefusal, personStep } from '@/server/mcp';
import { workspaceAction } from '@/server/workspace';
import { confirmationId, confirmView, refusedView, type ConfirmView } from '../domain/confirm.ts';

// The action every member holds; the prepared tool's own action, on the stored record's job, is authorised in
// `personStep` (each tool has its own, so it is known only once the confirmation is read).
const confirm = workspaceAction(
  'member.self',
  async (ctx, id: string) => {
    const step = await personStep(personTools, ctx, id, true);
    // Not this member's: nothing says whose it is.
    if (!step) throw new ForbiddenError();
    return step;
  },
  { input: confirmationId },
);

/**
 * "Confirm" on the page (AIV-P1-548): applies the change once, in one transaction with the confirmation's use and the
 * change's own audit entry, last. Session only: a connector's bearer token never reaches a server action. A refusal is
 * caught outside the transaction, so it rolls back whole.
 */
export async function confirmChange(id: string): Promise<ConfirmView> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  try {
    return confirmView(t, await confirm(id));
  } catch (error) {
    if (error instanceof McpRefusal) return refusedView(t(error.key, error.values as never));
    throw error;
  }
}
