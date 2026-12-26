import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { platformOperator, supportProblem } from '@/server/operator';
import { ProblemClient } from './ProblemClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('support.answer');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.support.problem.pageTitle') };
}

export default async function SupportProblemPage({ params }: PageProps<'/ops/support/problems/[problemId]'>) {
  await platformOperator('support.answer');
  const { problemId } = await params;
  const problem = await supportProblem(problemId);
  if (!problem) notFound();
  return <ProblemClient problem={problem} />;
}
