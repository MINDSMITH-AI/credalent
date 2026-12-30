import 'server-only';
import { getOutlook } from '@/server/outlook';
import { inActiveWorkspace } from '@/server/workspace';
import type { JobOutlookView } from '../domain/outlook.ts';

/**
 * The job's Outlook card (AIV-P2-174); intake refuses anyone but an admin or recruiter. Null with no workspace, and
 * where Outlook is not set up, so nothing on the page changes there.
 */
export async function loadJobOutlook(jobId: string): Promise<JobOutlookView | null> {
  if (!getOutlook().available) return null;
  const found = await inActiveWorkspace((ctx) => getOutlook().jobOutlook(ctx, jobId));
  if (!found) return null;
  const { connection, link } = found.value;
  if (!link) return { connection, link: null };
  const { mine, folderName, importing, processed, total, added, listed, problem } = link;
  return { connection, link: { mine, folderName, importing, processed, total, added, listed, problem } };
}
