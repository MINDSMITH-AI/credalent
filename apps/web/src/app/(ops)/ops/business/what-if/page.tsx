import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { WhatIf } from '@/features/ops-business/components/WhatIf.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
import { whatIfView } from '@/features/ops-business/domain/whatIf.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.money');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.whatIf') };
}

export default async function WhatIfPage({ searchParams }: PageProps<'/ops/business/what-if'>) {
  await platformOperator('business.money');
  notInPilot();
  const { book, ...frame } = shownBook(await businessBook(), await searchParams);
  return (
    <BusinessFrame page="whatIf" {...frame}>
      <WhatIf view={whatIfView(book)} />
    </BusinessFrame>
  );
}
