import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { includedFeatureCount, type PlanFields, type PlanText } from '../domain/plans.ts';

// shortcut: English only, as the other money on screen (decision pack, job cards); use the viewer's locale when Arabic ships.
const money = (m: PlanFields['price']) => formatMoney(m, defaultLocale);

/**
 * How a plan reads to a person (AIV-P5-027): its price as the amount and the rest ("AED 1,450", "a month, or AED 14,500
 * a year, before VAT"), and what it includes. The amount is formatted by @credalent/i18n, never by hand.
 */
export function usePlanText(): PlanText {
  const t = useTranslations('ops.plans');
  return {
    price: (plan: PlanFields) => {
      const period =
        plan.period === 'monthly_and_yearly'
          ? t('price.both', { yearly: plan.yearlyPrice ? money(plan.yearlyPrice) : money(plan.price) })
          : t(`price.${plan.period}`);
      return { amount: money(plan.price), rest: t('price.withVat', { period, vat: t(`vat.${plan.vat}`) }) };
    },
    includes: (plan: PlanFields) =>
      plan.audience === 'workspace'
        ? [
            t('includes.members', { count: plan.membersIncluded ?? 0 }),
            t('includes.liveJobs', { count: plan.liveJobs ?? 0 }),
            ...(includedFeatureCount(plan) > 0 ? [t('includes.features', { count: includedFeatureCount(plan) })] : []),
            ...(plan.trialDays ? [t('includes.trial', { days: plan.trialDays })] : []),
          ].join(' · ')
        : [
            plan.eligibility && t(`terms.${plan.eligibility}`),
            plan.endsAfterMonths && t('terms.endsAfter', { months: plan.endsAfterMonths }),
          ]
            .filter(Boolean)
            .join(' '),
  };
}
