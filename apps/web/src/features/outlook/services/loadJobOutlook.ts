import 'server-only';
import { defaultLocale, formatDateTime } from '@credalent/i18n';
import { getOutlook } from '@/server/outlook';
import { inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import type { JobOutlookView } from '../domain/outlook.ts';

/**
 * The job's Outlook card (AIV-P2-174); intake refuses anyone but an admin or recruiter. Null with no workspace, and
 * where Outlook is not set up, so nothing on the page changes there.
 */
export async function loadJobOutlook(jobId: string): Promise<JobOutlookView | null> {
  if (!getOutlook().available) return null;
  const found = await inActiveWorkspace(async (ctx) => ({
    // Intake authorises the member first.
    ...(await getOutlook().jobOutlook(ctx, jobId)),
    zone: await workspaceTimeZone(ctx),
  }));
  if (!found) return null;
  const { connection, link, zone } = found.value;
  if (!link) return { connection, link: null };
  const { lastCheckedAt, ...rest } = link;
  const lastChecked = lastCheckedAt && formatDateTime(lastCheckedAt, defaultLocale, zone);
  return { connection, link: { ...rest, lastChecked } };
}
