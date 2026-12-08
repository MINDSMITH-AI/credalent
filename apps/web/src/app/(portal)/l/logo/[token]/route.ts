import { withWorkspace } from '@credalent/db/with-workspace';
import { getDb } from '@/server/db';
import { getCleanFileReader } from '@/server/files';
import { logoResponse } from '@/server/logoResponse';
import { getLogoLinks } from '@/server/notifications';
import { publicEntry } from '@/server/publicEntry';
import { windowLimiter } from '@/server/rateLimit';

// A mail client's image proxy shares its address across readers: 60 a minute, as a shared link's logo (AIV-P2-013).
const allow = windowLimiter(60, 60_000);

/**
 * The workspace logo in the header of an email it sent (AIV-P2-078, ADR-016 point 2 option 3): a mail client fetches it
 * without signing in. The token is the workspace and logo file ids signed with the email key, so only a logo an email
 * was rendered with can be asked for; it is read under row-level security in that workspace and served only while it
 * is a clean `workspace_logo` file, sandboxed. Anything else is a 404 that says nothing about whose logo it was.
 */
export const GET = publicEntry(
  'the signed token is the only credential: it serves only the clean workspace logo it was signed for, in its workspace',
  async (request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> => {
    const notFound = new Response(null, { status: 404 });
    const forwarded = request.headers.get('x-forwarded-for');
    if (!allow(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now()))
      return new Response(null, { status: 429 });
    const read = getCleanFileReader();
    const ids = read && getLogoLinks()?.verify((await params).token);
    if (!ids) return notFound;
    const file = await withWorkspace(getDb(), ids.workspaceId, (tx) => read(tx, ids.workspaceId, ids.fileId));
    if (!file || typeof file === 'string' || file.purpose !== 'workspace_logo') return notFound;
    return logoResponse(file);
  },
);
