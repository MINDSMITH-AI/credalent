import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { listNotificationRules, platformOperator } from '@/server/operator';
import { RulesClient } from './RulesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('news.write');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.messages.rules.title') };
}

// The messages the app sends by itself (AIV-P2-192).
export default async function AutomaticPage() {
  await platformOperator('news.write');
  return <RulesClient rules={await listNotificationRules()} />;
}
