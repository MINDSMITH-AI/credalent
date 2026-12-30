import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getAudit, getWorkspaceFacts, platformOperator } from '@/server/operator';

/** What a tab's address carries once the operator pages or filters in it: never on the first load. */
const WITHIN_TAB = ['page', 'filter', 'cursor'];

/**
 * The company a tab's page is about: not found for anything that is not a workspace (the id is opaque). Opening the tab
 * is recorded on the server before the page renders (ADR-012 point 8), not each page turn or filter in it. Called by the
 * pages, never the layout, which a link fetched ahead would run.
 * shortcut: a refresh after an action, and going back to page 1 or "All" (no parameter), record again, and an address
 * typed with one of these parameters records nothing; keep the last opening per operator and tab if the log must be
 * exact.
 */
export async function openCompany(params: Promise<{ id: string }>, query: object = {}) {
  const { userId, role } = await platformOperator('workspaces.view');
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  if (!workspace) notFound();
  if (!WITHIN_TAB.some((key) => key in query))
    await getAudit().recordPlatform({
      actorId: userId,
      action: 'ops.workspace_viewed',
      subject: { type: 'workspace', id: workspace.id },
    });
  return { workspace, role };
}
