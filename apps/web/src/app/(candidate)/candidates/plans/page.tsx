import { PLUS_PRICE } from '@credalent/billing';
import { defaultLocale, defaultTimeZone, formatMoney, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { myPlan } from '@/server/candidateBilling';
import { candidateSite } from '@/server/flags';
import { PlansView } from './PlansView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return {
    title: t('candidate.plans.pageTitle'),
    description: t('candidate.plans.title'),
    alternates: { canonical: '/candidates/plans' },
  };
}

// Public (AIV-P4-003): the buttons follow the session's own plan; nothing on the page is written.
export default async function CandidatePlansPage() {
  candidateSite();
  return (
    <PlansView
      state={await myPlan()}
      freePrice={formatMoney({ amountMinor: 0, currency: PLUS_PRICE.currency }, defaultLocale)}
      plusPrice={formatMoney(PLUS_PRICE, defaultLocale)}
    />
  );
}
