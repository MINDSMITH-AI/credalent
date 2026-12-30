import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { isLive, SMALL_AUDIENCE, statusOf } from '@credalent/notifications';
import type { Metadata } from 'next';
import { z } from 'zod';
import { MESSAGE_FILTERS } from '@/features/ops/domain/messages.ts';
import { listMessages, platformOperator } from '@/server/operator';
import { MessagesClient } from './MessagesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('news.write');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.messages.title') };
}

const query = z.object({
  filter: z.enum(MESSAGE_FILTERS).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
});

// What was sent by hand (AIV-P2-191). Loading and error: loading.tsx and error.tsx beside this page.
export default async function NotificationsSentPage({ searchParams }: PageProps<'/ops/notifications'>) {
  await platformOperator('news.write');
  const { filter, page } = query.parse(await searchParams);
  const { rows, total, held, stopped, week, now } = await listMessages({ filter, page });
  return (
    <MessagesClient
      view={{
        filter,
        page,
        total,
        week: {
          ...week,
          // Too few people and a figure would point at them: it does not leave the server.
          seen: week.counted ? week.seen : null,
          pressed: week.counted ? week.pressed : null,
        },
        held,
        stopped,
        // Named fields only: nothing but words and counts leaves (never who).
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
      }}
    />
  );
}
