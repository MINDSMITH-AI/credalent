import { isLive, SMALL_AUDIENCE, statusOf } from '@credalent/notifications';
import { z } from 'zod';
import { MESSAGE_FILTERS, type MessageFilter, type MessagesView } from '@/features/ops/domain/messages.ts';
import type { listMessages } from '@/server/operator';

export const messagesQuery = z.object({
  filter: z.enum(MESSAGE_FILTERS).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
});

/** What the list shows, for the console's list and a company's tab: named fields only, words and counts (never who). */
export function messagesView(
  { filter, page }: { filter: MessageFilter; page: number },
  { rows, total, held, stopped, week, now }: Awaited<ReturnType<typeof listMessages>>,
): MessagesView {
  return {
    filter,
    page,
    total,
    ...(week && {
      week: {
        ...week,
        // Too few people and a figure would point at them: it does not leave the server.
        seen: week.counted ? week.seen : null,
        pressed: week.counted ? week.pressed : null,
      },
    }),
    held,
    stopped,
    rows: rows.map((b) => {
      const status = statusOf(b, now);
      return {
        id: b.id,
        title: b.title,
        body: b.body,
        kind: b.kind,
        roles: b.roles,
        scope: b.scope,
        ...(b.companies && { companies: b.companies }),
        status,
        live: isLive(status, b.kind),
        sendAt: b.sendAt,
        expected: b.expectedCount,
        sent: b.sentCount,
        seen: b.sentCount < SMALL_AUDIENCE ? null : b.seenCount,
        pressed: b.sentCount < SMALL_AUDIENCE ? null : b.pressedCount,
      };
    }),
  };
}
