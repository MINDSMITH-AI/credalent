import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getAudit, getWorkspaceFacts, platformOperator } from '@/server/operator';

/**
 * The company a tab's page is about: not found for anything that is not a workspace (the id is opaque). The view is
 * recorded on the server before the page renders (ADR-012 point 8), so every view of a company is in the log. Called by
 * the pages, never the layout, which a link fetched ahead would run.
 */
export async function openCompany(params: Promise<{ id: string }>) {
  const { userId, role } = await platformOperator('workspaces.view');
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  if (!workspace) notFound();
  // Every request, page turns too (ADR-012): skipping by a query parameter would let a typed address go unlogged.
  await getAudit().recordPlatform({
    actorId: userId,
    action: 'ops.workspace_viewed',
    subject: { type: 'workspace', id: workspace.id },
  });
  return { workspace, role };
}
