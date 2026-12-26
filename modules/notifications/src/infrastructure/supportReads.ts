import type { Tx } from '@credalent/db/client';
import { desc, eq } from 'drizzle-orm';
import { message } from './schema.ts';

/**
 * The workspace's email deliveries for support (AIV-P5-083, ADR-030 point 3): never a recipient, its hash, a subject or
 * a body.
 * shortcut: the newest 200 only; page in the query when support needs older ones.
 */
export const supportDeliveriesAsSystem = (tx: Tx, workspaceId: string) =>
  tx
    .select({
      messageId: message.id,
      template: message.template,
      status: message.status,
      at: message.createdAt,
      sentAt: message.sentAt,
    })
    .from(message)
    .where(eq(message.workspaceId, workspaceId))
    .orderBy(desc(message.createdAt), desc(message.id))
    .limit(200);
