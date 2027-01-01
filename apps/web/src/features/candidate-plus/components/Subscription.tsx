import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, Card, PageHeader, StatusBadge } from '@credalent/ui';
import Link from 'next/link';
import type { ManagePlusModel, MyPlan } from '../domain/plan.ts';
import { ManagePlus } from './ManagePlus.tsx';

// The CSub artboard (docs/01-design/artboards/CSub.dc.html, AIV-P4-006). Deviations:
// - The title is "Manage plan", as the ticket names it. The day it renews or ends is a sentence beside the status, in
//   place of the chip's date and the "Next payment" row.
// - "Before you cancel" is the shared Dialog, as the ticket words it, with the date Plus is kept until as its line.
// - A cancelled Plus says so in the plan's own line and can be resumed; the artboard's green note promised an email
//   nothing sends (ECancel has no ticket).
// - No "Started" or "Paid with": neither is stored, and Credalent never holds a card's ending. "Update payment details"
//   shows only when a renewal failed, as paying that invoice with another card.
// - No Receipts table or "Emails about your subscription": Credalent issues no Plus receipts yet, and Stripe emails its own.
// - An ended Plus has no "Start Plus" while nothing new is sold (PLUS_ON_SALE, AIV-P1-802).
const BADGE = {
  pending: 'informational',
  renews: 'supported',
  ending: 'informational',
  past_due: 'needsValidation',
  ended: 'informational',
} as const;

export function Subscription({ plan, price, model }: { plan: MyPlan; price: string; model: ManagePlusModel }) {
  const t = useTranslations('candidate.plus');
  const tShell = useTranslations('candidate.shell');
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('checkout.breadcrumb')}
            items={[
              <Link key="me" href="/candidates/me">
                {tShell('myApplications')}
              </Link>,
              t('manage.title'),
            ]}
          />
        }
        title={t('manage.title')}
      />
      <Card
        as="section"
        level={2}
        title={t('productName')}
        className="max-w-150"
        contentClassName="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={BADGE[plan.state]} label={t(`manage.badge.${plan.state}`)} />
          <output className="font-bold">{t(`manage.${plan.state}`, { until: plan.until })}</output>
        </div>
        {/* A complimentary Plus has no price. */}
        {plan.paid && (
          <dl className="flex justify-between gap-4 border-t border-border pt-3">
            <dt className="text-text-2">{t('manage.price')}</dt>
            <dd className="font-bold tabular-nums">{t('manage.priceMonthly', { price })}</dd>
          </dl>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <ManagePlus plan={plan} model={model} />
        </div>
        <p className="text-meta text-text-2">{t('checkout.rule')}</p>
      </Card>
    </div>
  );
}
