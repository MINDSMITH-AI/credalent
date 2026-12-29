import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import { SupportFigures } from '@/features/ops-business/components/SupportFigures.tsx';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { supportFiguresView } from '@/features/ops-business/domain/supportFigures.ts';
import { businessBook, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.support') };
}

export default async function SupportFiguresPage() {
  const { role } = await platformOperator('business.view');
  const book = onlyReal(await businessBook());
  return <SupportFigures view={supportFiguresView(book)} mayOpenList={operatorMay(role, 'support.answer')} />;
}
