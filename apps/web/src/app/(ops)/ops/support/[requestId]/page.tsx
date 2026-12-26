import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { platformOperator, supportRequest, supportSavedAnswers } from '@/server/operator';
import { RequestClient } from './RequestClient.tsx';

// The page's title is the area's, never the request's: a tab title must hold no name or title (AGENTS.md 1.2).
export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('support.answer');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.support.request.pageTitle') };
}

export default async function SupportRequestPage({ params }: PageProps<'/ops/support/[requestId]'>) {
  await platformOperator('support.answer');
  const { requestId } = await params;
  const [request, answers] = await Promise.all([supportRequest(requestId), supportSavedAnswers()]);
  if (!request) notFound();
  return <RequestClient request={request} answers={answers} />;
}
