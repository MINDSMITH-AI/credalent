import 'server-only';
import { cookies } from 'next/headers';
import { portalPath, type PortalView } from '@credalent/evidence';
import { brandForeground } from '@credalent/workspaces';
import { z } from 'zod';
import { getEvidence } from '@/server/evidence';
import { getPortal } from '@/server/portal';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { portalToken, type PortalLoad } from '../domain/portal.ts';
import { portalPageAllowed } from './limit.ts';

/**
 * The portal page for a link (AIV-P1-041): its request's items and saved answers; the first view of a sent request
 * records it as opened; a request already answered opens with `answered` (AIV-P1-042). A malformed, unknown or expired
 * token, or a request closed, is `gone`, with nothing about which.
 */
export async function loadPortal(token: string): Promise<PortalLoad> {
  if (!(await portalPageAllowed())) return { status: 'limited' };
  const parsed = portalToken.safeParse(token);
  if (!parsed.success) return { status: 'gone' };
  const page = await getPortal().openPortal(parsed.data);
  if (!page) return { status: 'gone' };
  // AIV-P2-079: the branding of the link's own workspace, found from the token alone; the logo is served through it.
  const branding = await getPortal().readAsLink(parsed.data, ({ tx, workspaceId }) =>
    getWorkspaces().getBranding({ tx, workspaceId }),
  );
  return {
    status: 'open',
    page,
    branding: branding && {
      name: branding.value.name,
      accent: branding.value.accent,
      brandColor: branding.value.brandColor,
      onBrand: branding.value.brandColor && brandForeground(branding.value.brandColor),
      logoSrc: branding.value.logoFileId ? `${portalPath(parsed.data)}/logo` : null,
    },
  };
}

/** How the last GitHub sign-in ended, when it recorded nothing: set by the callback for one view. */
export async function proofMessage() {
  const result = (await cookies()).get('proof-result')?.value;
  return result === 'cancelled' || result === 'failed' ? result : null;
}

const isId = (id: string) => z.uuid().safeParse(id).success;

/**
 * "See what Sara will see" (AIV-P1-038): the portal page for the job's request as the candidate will see it, with no
 * answers. The evidence module authorises reading the request (admins and recruiters; anyone else gets the 403 page);
 * the job layout has already refused a member the job is not granted to. Records no outcome. 'notFound' for a request
 * of another job or workspace, or a malformed id; null with no workspace.
 */
export async function loadPortalPreview(jobId: string, requestId: string): Promise<PortalView | 'notFound' | null> {
  if (!isId(jobId) || !isId(requestId)) return 'notFound';
  const result = await inActiveWorkspace(async (ctx) => {
    const request = await getEvidence().getRequest(ctx, requestId);
    return request?.jobId === jobId ? getPortal().previewOf(ctx.tx, request) : 'notFound';
  });
  return result?.value ?? null;
}
