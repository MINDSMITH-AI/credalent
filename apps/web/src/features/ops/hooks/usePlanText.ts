import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { includedFeatureCount, type PlanChange, type PlanFields, type PlanText } from '../domain/plans.ts';

// shortcut: English only, as the other money on screen (decision pack, job cards); use the viewer's locale when Arabic ships.
const money = (m: NonNullable<PlanFields['price']>) => formatMoney(m, defaultLocale);

/**
 * How a plan reads to a person (AIV-P5-027): its price as the amount and the rest ("AED 1,450", "a month, or AED 14,500
 * a year, before VAT"), and what it includes. The amount is formatted by @credalent/i18n, never by hand.
 */
export function usePlanText(): PlanText {
  const t = useTranslations('ops.plans');
  const value = (change: PlanChange, side: 'before' | 'after'): string => {
    if (change.field === 'features') {
      const v = change[side];
      if (!v) return t('matrix.not_set');
      if (v.kind === 'number')
        return v.overage
          ? `${t('matrix.number', { value: v.value })} · ${t('matrix.overage', { price: money(v.overage) })}`
          : t('matrix.number', { value: v.value });
      const choice = t(`form.features.choices.${v.kind}`);
      return v.kind === 'addon' ? `${choice} ${money(v.price)}` : choice;
    }
    const v = change[side];
    if (v === null) return change.field === 'endsAfterMonths' ? t('form.endsAfterOptions.none') : t('new.changes.none');
    if (typeof v === 'object') return money(v);
    if (v === 'unlimited') return t('matrix.unlimited');
    switch (change.field) {
      case 'pricing':
        return t(`form.pricingOptions.${change[side]}`);
      case 'period':
        return t(`periods.${change[side] ?? 'monthly'}`);
      case 'vat':
        return t(`form.vatOptions.${change[side]}`);
      case 'eligibility':
        return t(`eligibility.${change[side] ?? 'anyone'}`);
      case 'visibility':
        return t(`visibility.${change[side]}`);
      case 'trialDays':
        return v === 0 ? t('form.trialNone') : t('form.trialDays', { days: Number(v) });
      default:
        return String(v);
    }
  };
  const label = {
    name: 'form.name',
    description: 'form.description',
    pricing: 'form.pricing',
    price: 'form.price',
    yearlyPrice: 'form.yearlyPrice',
    period: 'form.period',
    vat: 'form.vat',
    trialDays: 'form.trial',
    membersIncluded: 'form.members',
    liveJobs: 'form.liveJobs',
    extraMember: 'form.extraMember',
    eligibility: 'form.eligibility',
    endsAfterMonths: 'form.endsAfter',
    onSaleFrom: 'form.onSaleFrom',
    visibility: 'form.visibility',
  } as const;
  // The buyer card says the quota and what happens above it (AIV-P5-081): its price, or that new checks wait.
  const checksOf = (plan: PlanFields) => {
    const checks = plan.features['evidence.checks'];
    if (checks?.kind !== 'number') return [];
    const above = checks.overage ? t('matrix.overage', { price: money(checks.overage) }) : t('matrix.waits');
    return [`${t('includes.checks', { count: checks.value })} ${above}`];
  };
  return {
    price: (plan: PlanFields) => {
      if (plan.pricing === 'free_trial') {
        const days = plan.trialDays ?? 0;
        return {
          amount: t('price.free'),
          rest: t('price.trial', { days }),
          card: t('price.freeFor', { days }),
        };
      }
      if (plan.pricing === 'by_agreement')
        return {
          amount: t('price.byAgreement'),
          rest: t('price.invoicedYearly'),
          card: t('price.byAgreementCard'),
        };
      // A list plan has a price and a period (`checkPlan`).
      const price = plan.price ? money(plan.price) : '';
      const period =
        plan.period === 'monthly_and_yearly'
          ? t('price.both', { yearly: plan.yearlyPrice ? money(plan.yearlyPrice) : price })
          : t(`price.${plan.period ?? 'monthly'}`);
      return { amount: price, rest: t('price.withVat', { period, vat: t(`vat.${plan.vat}`) }) };
    },
    includes: (plan: PlanFields) =>
      plan.audience === 'workspace'
        ? [
            plan.membersIncluded === 'unlimited'
              ? t('includes.anyMembers')
              : t('includes.members', { count: plan.membersIncluded ?? 0 }),
            plan.liveJobs === 'unlimited'
              ? t('includes.unlimitedJobs')
              : t('includes.liveJobs', { count: plan.liveJobs ?? 0 }),
            ...(includedFeatureCount(plan) > 0 ? [t('includes.features', { count: includedFeatureCount(plan) })] : []),
            ...checksOf(plan),
            // A free plan is itself the trial: its price says so.
            ...(plan.pricing === 'list' && plan.trialDays ? [t('includes.trial', { days: plan.trialDays })] : []),
          ]
            // A part that is a sentence loses its full stop before the dot separator.
            .map((part, i, parts) => (i < parts.length - 1 ? part.replace(/\.$/, '') : part))
            .join(' · ')
        : [
            plan.eligibility && t(`terms.${plan.eligibility}`),
            plan.endsAfterMonths && t('terms.endsAfter', { months: plan.endsAfterMonths }),
          ]
            .filter(Boolean)
            .join(' '),
    change: (change, features) =>
      t('new.changes.line', {
        label:
          change.field === 'features'
            ? (features.find((feature) => feature.key === change.key)?.label ?? change.key)
            : t(label[change.field]),
        before: value(change, 'before'),
        after: value(change, 'after'),
      }),
  };
}
