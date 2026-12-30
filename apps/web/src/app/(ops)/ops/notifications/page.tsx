import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { listMessages, platformOperator } from '@/server/operator';
import { MessagesClient } from './MessagesClient.tsx';
import { messagesQuery, messagesView } from './messagesView.ts';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('news.write');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.messages.title') };
}

// What was sent by hand (AIV-P2-191). Loading and error: loading.tsx and error.tsx beside this page.
export default async function NotificationsSentPage({ searchParams }: PageProps<'/ops/notifications'>) {
  await platformOperator('news.write');
  const query = messagesQuery.parse(await searchParams);
  return <MessagesClient view={messagesView(query, await listMessages(query))} />;
}
