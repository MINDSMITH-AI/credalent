import { featureState, linkedWorkspaceHas } from '@/server/features';
import { personLabel } from '@credalent/identity';
import 'server-only';
import { withWorkspace } from '@credalent/db/with-workspace';
import { PackError, type ClientResponse } from '@credalent/decisions';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { timeZoneAsSystem } from '@credalent/workspaces/composition';
import { headers } from 'next/headers';
import { z } from 'zod';
import { getIdentity } from '@/server/auth';
import { getDb } from '@/server/db';
import { getClientShares, getDecisions } from '@/server/decisions';
import { readItemIdsButNotes } from '@/server/evidence';
import { getJobs } from '@/server/jobs';
import { messageStatuses, outboundOn } from '@/server/notifications';
import { getAudit } from '@/server/operator';
import { publicEntry } from '@/server/publicEntry';
import { windowLimiter } from '@/server/rateLimit';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { clientBrand, type ClientBrand } from '../domain/client.ts';
import type { SentResult } from '../domain/resultsReport.ts';
import { clientViewFrom, viewItemIds, type ClientLinks, type ClientView, type ShareDates } from '../domain/pack.ts';
import { addressOf } from '@/server/client';

const isId = (id: string) => z.uuid().safeParse(id).success;

const SENT_STATUS = {
  queued: 'sending',
  sending: 'sending',
  sent: 'sent',
  failed: 'notDelivered',
  bounced: 'notDelivered',
} as const;

/**
 * The results emails sent from the pack, newest first (AIV-P1-306): who and when from the audit log, whether it arrived
 * from the send log. Not authorised itself: the caller has read the pack as someone who may share it.
 */
async function sentResults(ctx: WorkspaceContext, packId: string): Promise<SentResult[]> {
  const entries = (await getAudit().listFor(ctx.workspaceId, { type: 'pack', id: packId }, ctx)).filter(
    (e) => e.action === 'pack.results_emailed',
  );
  const statuses = await messageStatuses(
    ctx,
    entries.map((e) => String(e.after?.['messageId'])),
  );
  return entries.toReversed().map((e) => {
    const status = statuses.get(String(e.after?.['messageId']));
    return {
      id: e.id,
      name: e.note ?? '',
      at: e.occurredAt,
      // A held row (AIV-P2-163) is an evidence request's, never a pack email.
      status: status && status !== 'cancelled' && status !== 'held' ? SENT_STATUS[status] : 'unknown',
    };
  });
}

/**
 * The pack's client links for its page (AIV-P2-013), with the workspace's link length and who the email is from; null
 * for a reader who may not share (hiring owners), with no workspace, or for a pack outside the member's reach.
 */
export async function loadClientLinks(jobId: string, packId: string): Promise<ClientLinks | null> {
  if (!isId(jobId) || !isId(packId)) return null;
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      // Caught here: inActiveWorkspace would turn a refusal into the 403 page, and a hiring owner may read the pack.
      const links = await getDecisions()
        .listShares(ctx, packId)
        .catch((error: unknown) => (error instanceof ForbiddenError ? null : Promise.reject(error)));
      if (!links) return null;
      const user = await getIdentity().getUser(ctx.userId, ctx);
      const days = (await getWorkspaces().getSettings(ctx)).clientShareLinkDays;
      // AIV-P1-218: the job's hiring owner is offered as the first recipient. The page renders these links only when
      // `loadPack` found the pack on this job, so the job id from the path is the pack's.
      const ownerId = (await getJobs().getJobHeader(ctx, jobId))?.job.hiringOwnerUserId;
      const owner = ownerId ? await getIdentity().getUser(ownerId) : null;
      return {
        links,
        locked: (await featureState(ctx, 'packs.client')).lock !== null,
        results: await sentResults(ctx, packId),
        days,
        expiresAt: new Date(Date.now() + days * 86_400_000),
        outbound: outboundOn(),
        sender: user ? personLabel(user) : '',
        workspace: (await getWorkspaces().getWorkspace(ctx))?.name ?? '',
        // The name only, never the address: it becomes the view's "Prepared for" and the audit note.
        hiringOwner: owner ? { name: owner.displayName ?? '', email: owner.email } : null,
      };
    });
    return result?.value ?? null;
  } catch (error) {
    if (error instanceof PackError) return null;
    throw error;
  }
}

// The client page is public, so each address gets a budget: 60 opens a minute (AIV-P2-013).
const allow = windowLimiter(60, 60_000);

export type ClientShareLoad =
  | {
      status: 'open';
      view: ClientView;
      share: ShareDates;
      /** What the client sent and when (AIV-P2-014); null and empty until then. */
      sent: { respondedAt: Date | null; responses: ClientResponse[] };
      /** The pack is decided: the recipient reviews, with no reply form (AIV-P1-218). */
      decided: boolean;
      /** The agency's brand colour now (AIV-P1-551), read live in the link's own workspace; nulls keep the accent. */
      brand: ClientBrand;
      /** The workspace's time zone (AIV-P1-449): the page shows and reads times in it. */
      timeZone: string;
    }
  /** `locked`: the workspace's plan no longer has the client page (AIV-P5-043): no pack data at all. */
  | { status: 'expired' | 'revoked' | 'unknown' | 'limited' | 'locked' };

/**
 * The client shortlist page for a link (AIV-P2-013). No session: the token is the only credential, and it opens only its
 * own share's stored view. An expired, revoked or unknown link says only which, with no candidate data.
 */
export const loadClientShare = publicEntry(
  "the link's token is the only credential: it opens only its own share's view, in its own workspace",
  async (token: string): Promise<ClientShareLoad> => {
    if (!allow(addressOf(await headers()), Date.now())) return { status: 'limited' };
    // peekShare names the link's workspace and records nothing, so the feature is asked before openShare marks and
    // audits the open: a locked page was never seen (AIV-P5-043). The workspace is the link's own, never the request's.
    const live = await getClientShares().peekShare(token);
    if (live && !(await linkedWorkspaceHas(live.workspaceId, 'packs.client'))) return { status: 'locked' };
    const opened = await getClientShares().openShare(token);
    if (opened.status !== 'open') return { status: opened.status };
    // Never a view whose workspace was not checked.
    if (!live) return { status: 'unknown' };
    // AIV-P1-551: the colour is read live, as the logo route reads its file: under row-level security in the link's own
    // workspace only. A colour is not candidate data.
    const { brandColor, timeZone, quotable } = await withWorkspace(getDb(), live.workspaceId, async (tx) => ({
      ...(await getWorkspaces().getBranding({ tx, workspaceId: live.workspaceId })),
      timeZone: await timeZoneAsSystem(tx, live.workspaceId),
      quotable: await readItemIdsButNotes({ tx, workspaceId: live.workspaceId }, viewItemIds(opened.view)),
    }));
    return {
      status: 'open',
      view: clientViewFrom(opened.view, quotable),
      share: { sharedAt: opened.sharedAt, expiresAt: opened.expiresAt },
      sent: { respondedAt: opened.respondedAt, responses: opened.responses },
      decided: opened.decided,
      brand: clientBrand(brandColor),
      timeZone,
    };
  },
);
