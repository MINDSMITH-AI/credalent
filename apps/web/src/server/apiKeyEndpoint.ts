import 'server-only';
// The entry-point declaration of a route authenticated by a workspace API key (AIV-P2-172, AGENTS.md 1.3), the
// counterpart of `workspaceAction` for a company's own system: no session and no member. The key names the workspace,
// never the request; a revoked or unknown key is 401, and a workspace that is gone, suspended or not approved is 403.
// Then the plan (AIV-P5-043): without `api.access` every call of this API is 403 `feature_not_in_plan`.

import { fromEdge } from './client';
import { withWorkspace } from '@credalent/db/with-workspace';
import { log } from '@credalent/observability';
import { ForbiddenError, WorkspacePausedError, type WorkspaceContext } from '@credalent/workspaces';
import { channelContextAsSystem } from '@credalent/workspaces/composition';
import { getApiKeys } from './apiKeys';
import { getDb } from './db';
import { linkedWorkspaceHas } from './features';
import { getAudit } from './operator';

export type ApiCaller = {
  /** The key's opaque id. */
  keyId: string;
  /** Runs `work` in the key's workspace's scoped transaction, as the channel actor; refused unless it is active. */
  run<T>(work: (ctx: WorkspaceContext) => Promise<T>): Promise<T>;
};

/** An answer of the API: a status and an opaque id or a fixed code, never a value from the request. */
export const apiAnswer = (status: number, body: { id: string } | { error: string; feature?: string }) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...(status === 401 && { 'WWW-Authenticate': 'Bearer' }) },
  });

export function apiKeyEndpoint<Context>(
  handler: (request: Request, context: Context, caller: ApiCaller) => Promise<Response>,
): (request: Request, context: Context) => Promise<Response> {
  return async (request, context) => {
    // AIV-P1-402: the proxy skips these routes, so they check the edge themselves, before the key.
    if (!fromEdge(request.headers)) return new Response(null, { status: 403 });
    try {
      const key = /^Bearer +([A-Za-z0-9_-]{1,200})$/i.exec(request.headers.get('authorization') ?? '')?.[1];
      // SAFETY: mutation check: dropped `!found` -> route.test.ts "no key, or a revoked key" failed
      const found = key ? await getApiKeys().resolve(key) : null;
      if (!found) return apiAnswer(401, { error: 'unauthorized' });
      const caller: ApiCaller = {
        keyId: found.keyId,
        run: (work) =>
          withWorkspace(getDb(), found.workspaceId, async (tx) => {
            const ctx = await channelContextAsSystem(tx, found.workspaceId, getAudit());
            // SAFETY: mutation check: dropped `ctx.status !== 'active'` -> route.test.ts "suspended" failed
            if (ctx?.status !== 'active') throw new ForbiddenError();
            return work(ctx);
          }),
      };
      // Before the handler reads a byte of the body.
      await caller.run(async () => {});
      // After the key and its workspace, so only a valid key learns it; the key's own workspace is the one asked.
      if (!(await linkedWorkspaceHas(found.workspaceId, 'api.access')))
        return apiAnswer(403, { error: 'feature_not_in_plan', feature: 'api.access' });
      return await handler(request, context, caller);
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof WorkspacePausedError)
        return apiAnswer(403, { error: 'workspace_unavailable' });
      // The type only: an error can carry a value from the request (AGENTS.md 1.2).
      log.error({ area: 'api', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'api request failed');
      return apiAnswer(500, { error: 'failed' });
    }
  };
}
