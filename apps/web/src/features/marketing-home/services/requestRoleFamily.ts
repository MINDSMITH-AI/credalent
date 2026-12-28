'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getDb } from '@/server/db';
import { getTeamInbox } from '@/server/notifications';
import { publicEntry } from '@/server/publicEntry';
import { roleRequestsIn } from '@/server/roleRequests';
import { parseRoleRequest, type RoleRequestResult } from '../domain/roleRequest.ts';

/**
 * The website's "Tell us the role you need" (AIV-P5-014): one email to Credalent's own team inbox, at most five an hour
 * per address (the notifications module counts them in PostgreSQL, ADR-022), and the request stored for the console's
 * list (AIV-P5-016). The visitor's name, address and words never reach a log or an error: only the message id and the
 * address's HMAC.
 * shortcut: limited per address only, so a bot that changes its address each time is not slowed; add a per-network limit
 * with Front Door's WAF rate limit when the edge is set up (AIV-P5-E03, #34).
 */
export const requestRoleFamily = publicEntry(
  "a website visitor writes to Credalent's own team inbox: it reads no record, reaches no workspace and returns no data, and each address may send five an hour",
  async (input: unknown): Promise<RoleRequestResult> => {
    // A filled honeypot is a bot: thanked like a person, whatever else it sent, and nothing is sent or counted.
    if (typeof input === 'object' && input !== null && 'website' in input && input.website) {
      log.info({ area: 'website' }, 'role request dropped');
      return { status: 'sent' };
    }
    const parsed = parseRoleRequest(input);
    if (!parsed.ok) return { status: 'invalid', fields: parsed.fields };
    const team = getTeamInbox();
    if (!team) return { status: 'failed' };
    const { name, email, role, note } = parsed.request;
    try {
      // One transaction: no email without its stored request, nor a request without its email.
      const queued = await getDb().transaction(async (tx) => {
        const sent = await team.inbox.queueTeamEmail(tx, { to: team.to, data: { name, email, role, note } });
        // After the hourly limit, so it bounds what is stored too. A retry stores nothing more.
        if (!('limited' in sent)) await roleRequestsIn(tx).store({ name, email, role, note });
        return sent;
      });
      if ('limited' in queued) {
        log.info({ area: 'website', 'notifications.sender_hash': queued.fromHash }, 'role request refused: limit');
        return { status: 'limited' };
      }
      log.info(
        { area: 'website', 'notification.id': queued.messageId, 'notifications.sender_hash': queued.fromHash },
        'role request queued',
      );
      return { status: 'sent' };
    } catch (error) {
      unstable_rethrow(error);
      // The name only: a database or validation error's detail can repeat what the visitor typed (AGENTS.md 1.2).
      log.error(
        { area: 'website', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'role request failed',
      );
      return { status: 'failed' };
    }
  },
);
