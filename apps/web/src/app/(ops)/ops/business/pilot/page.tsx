import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import { Pilot } from '@/features/ops-business/components/Pilot.tsx';
import { onlyReal } from '@/features/ops-business/domain/book.ts';
import { pilotView } from '@/features/ops-business/domain/pilot.ts';
import { businessBook, platformOperator } from '@/server/operator';
import { DecisionDayClient } from './DecisionDayClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('business.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.business.tabs.pilot') };
}

export default async function PilotPage({ searchParams }: PageProps<'/ops/business/pilot'>) {
  const { role } = await platformOperator('business.view');
  const params = await searchParams;
  const book = onlyReal(await businessBook());
  return (
    <Pilot
      view={pilotView(book, params)}
      // The role, not `book.money`: that is false for everyone in the pilot.
      decide={operatorMay(role, 'business.money') && <DecisionDayClient current={book.decisionOn} />}
    />
  );
}
