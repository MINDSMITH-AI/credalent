import { withWorkspace } from '@credalent/db/with-workspace';
import { z } from 'zod';
import { getDb } from '@/server/db';
import { getClientShares } from '@/server/decisions';
import { getCleanFileReader } from '@/server/files';
import { logoResponse } from '@/server/logoResponse';
import { publicEntry } from '@/server/publicEntry';
import { windowLimiter } from '@/server/rateLimit';

// Each address gets the page's budget again for its logo: 60 a minute (AIV-P2-013).
const allow = windowLimiter(60, 60_000);
const logoFileId = z.uuid();

/**
 * The workspace logo on a shared link's page (AIV-P1-291). The token is the only credential, as for the page: a live
 * link serves the logo stored with it, a clean `workspace_logo` file of the link's own workspace read under row-level
 * security; anything else is a 404 that says nothing about whose link it was. Reading it records no open.
 */
export const GET = publicEntry(
  "the link's token is the only credential: it serves only the logo stored with its own live share, in its workspace",
  async (request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> => {
    const notFound = new Response(null, { status: 404 });
    const forwarded = request.headers.get('x-forwarded-for');
    if (!allow(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now()))
      return new Response(null, { status: 429 });
    const read = getCleanFileReader();
    const share = read && (await getClientShares().peekShare((await params).token));
    const fileId = share && logoFileId.safeParse(share.view['logoFileId']);
    if (!share || !fileId?.success) return notFound;
    const file = await withWorkspace(getDb(), share.workspaceId, (tx) => read(tx, share.workspaceId, fileId.data));
    if (!file || typeof file === 'string' || file.purpose !== 'workspace_logo') return notFound;
    return logoResponse(file);
  },
);
