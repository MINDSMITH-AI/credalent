import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { WhatIfClient } from './WhatIfClient.tsx';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { whatIfView } from '@/features/ops-business/domain/whatIf.ts';
import { businessBook, notInPilot, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.money');
  notInPilot();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.whatIf') };
}

export default async function WhatIfPage() {
  await platformOperator('business.money');
  notInPilot();
  const book = onlyReal(await businessBook());
  return <WhatIfClient view={whatIfView(book)} />;
}
