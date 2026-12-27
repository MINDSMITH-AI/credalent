import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { SupportFigures } from '@/features/ops-business/components/SupportFigures.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { supportFiguresView } from '@/features/ops-business/domain/supportFigures.ts';
import { businessBook, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.support') };
}

export default async function SupportFiguresPage({ searchParams }: PageProps<'/ops/business/support'>) {
  const { role } = await platformOperator('business.view');
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="support" {...frame}>
      <SupportFigures view={supportFiguresView(book)} mayOpenList={operatorMay(role, 'support.answer')} />
    </BusinessFrame>
  );
}
