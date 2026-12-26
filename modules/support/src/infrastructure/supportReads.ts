import type { Tx } from '@credalent/db/client';
import { and, eq } from 'drizzle-orm';
import { request } from './schema.ts';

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
