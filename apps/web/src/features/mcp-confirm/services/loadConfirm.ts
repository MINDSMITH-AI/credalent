import 'server-only';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { JobClosedError } from '@credalent/jobs';
import { personTools } from '@/features/mcp';
import { McpRefusal, personStep } from '@/server/mcp';
import { inActiveWorkspace } from '@/server/workspace';
import { confirmationId, confirmView, refusedView, type ConfirmView } from '../domain/confirm.ts';

/**
 * The prepared change as its page shows it, applying nothing. Null (the not-found page) for an id that is not the signed-in
 * member's own in their active workspace, so the page never says whose it is. `forbidden()` when they may no longer
 * make the change.
 */
export async function loadConfirm(raw: string): Promise<ConfirmView | null> {
  const id = confirmationId.safeParse(raw);
  if (!id.success) return null;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const loaded = await inActiveWorkspace(async (ctx) => {
    try {
      const step = await personStep(personTools, ctx, id.data, false);
      return step && confirmView(t, step);
    } catch (error) {
      if (error instanceof McpRefusal) return refusedView(t(error.key, error.values as never));
      if (error instanceof JobClosedError) return refusedView(t('mcp.jobClosed'));
      throw error;
    }
  });
  return loaded?.value ?? null;
}
