import { brandingAsSystem } from '@credalent/workspaces/composition';
import { portalToken } from '@/features/evidence-portal/domain/portal.ts';
import { portalAllowed } from '@/features/evidence-portal/services/limit.ts';
import { getCleanFileReader } from '@/server/files';
import { logoResponse } from '@/server/logoResponse';
import { getPortal } from '@/server/portal';
import { publicEntry } from '@/server/publicEntry';

/**
 * The workspace logo on an evidence request's upload page (AIV-P2-079), as `/share/<token>/logo` serves a shared link's
 * (AIV-P1-291). The token is the only credential, as for the page: a link that opens the page serves its own workspace's
 * logo, a clean `workspace_logo` file read under row-level security in that workspace; anything else is a 404 that says
 * nothing about whose link it was. Reading it records nothing. It counts against the page's budget for the address.
 */
export const GET = publicEntry(
  "the link's token is the only credential: it serves only the logo of its own live request's workspace",
  async (_request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> => {
    const notFound = new Response(null, { status: 404 });
    if (!(await portalAllowed())) return new Response(null, { status: 429 });
    const read = getCleanFileReader();
    const token = portalToken.safeParse((await params).token);
    if (!read || !token.success) return notFound;
    const file = await getPortal().readAsLink(token.data, async ({ tx, workspaceId }) => {
      const { logoFileId } = await brandingAsSystem(tx, workspaceId);
      return logoFileId ? read(tx, workspaceId, logoFileId) : null;
    });
    if (!file?.value || typeof file.value === 'string' || file.value.purpose !== 'workspace_logo') return notFound;
    const response = logoResponse(file.value);
    // The page reads the workspace's logo as it is now, so an admin's new logo replaces a kept copy on the next view.
    response.headers.set('cache-control', 'private, no-cache');
    return response;
  },
);
