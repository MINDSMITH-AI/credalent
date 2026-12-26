import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { queueParamsSchema } from '@/features/ops/domain/support.ts';
import { platformOperator, supportQueue, supportSavedAnswers } from '@/server/operator';
import { SupportClient } from './SupportClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('support.answer');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.support.title') };
}

// Every workspace's open requests, least support time left first (AIV-P2-187). Loading and error: loading.tsx and
// error.tsx beside this page.
export default async function SupportPage({ searchParams }: PageProps<'/ops/support'>) {
  await platformOperator('support.answer');
  const query = queueParamsSchema.parse(await searchParams);
  const [queue, answers] = await Promise.all([supportQueue(query), supportSavedAnswers()]);
  return <SupportClient queue={queue} answers={answers} />;
}
