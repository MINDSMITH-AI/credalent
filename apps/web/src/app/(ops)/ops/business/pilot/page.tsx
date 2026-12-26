import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { Pilot } from '@/features/ops-business/components/Pilot.tsx';
import { shownBook } from '@/features/ops-business/domain/shown.ts';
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
  const { book, ...frame } = shownBook(await businessBook(), params);
  return (
    <BusinessFrame page="pilot" {...frame}>
      <Pilot
        view={pilotView(book, params)}
        real={frame.real}
        // The role, not `book.money`: that is false for everyone in the pilot.
        decide={operatorMay(role, 'business.money') && <DecisionDayClient current={book.decisionOn} />}
      />
    </BusinessFrame>
  );
}
