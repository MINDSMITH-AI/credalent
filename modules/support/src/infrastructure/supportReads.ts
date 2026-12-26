import type { Tx } from '@credalent/db/client';
import { and, eq, isNotNull } from 'drizzle-orm';
import { problemFollowerIndex, request, requestIndex } from './schema.ts';

/**
 * Where the request that support access was asked from happened (AIV-P5-083): its error reference, page and job id.
 * Nothing the member wrote. Null when the workspace has no such request.
 */
export async function supportErrorContextAsSystem(tx: Tx, workspaceId: string, requestId: string) {
  const [found] = await tx
    .select({ context: request.context })
    .from(request)
    .where(and(eq(request.workspaceId, workspaceId), eq(request.id, requestId)));
  if (!found) return null;
  const { errorReference = null, page = null, jobId = null } = found.context;
  return { errorReference, page, jobId };
}

/**
 * The workspaces a known problem hit (a request in it, or a member following it), from the platform's two indexes: who
 * an operator's message about it is for (AIV-P2-190).
 */
export async function problemWorkspaces(tx: Tx, problemId: string): Promise<string[]> {
  const asked = await tx
    .selectDistinct({ id: requestIndex.workspaceId })
    .from(requestIndex)
    .where(and(eq(requestIndex.problemId, problemId), isNotNull(requestIndex.workspaceId)));
  const following = await tx
    .selectDistinct({ id: problemFollowerIndex.workspaceId })
    .from(problemFollowerIndex)
    .where(eq(problemFollowerIndex.problemId, problemId));
  return [...new Set([...asked, ...following].flatMap((r) => r.id ?? []))];
}
