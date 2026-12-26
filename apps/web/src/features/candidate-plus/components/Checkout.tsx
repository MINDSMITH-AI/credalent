import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, Button, buttonClassName, Card, CheckIcon, PageHeader, SuccessBanner } from '@credalent/ui';
import Link from 'next/link';
import { ORDER_FEATURES, type CheckoutFailure, type CheckoutStep } from '../domain/checkout.ts';
import { PLUS_SUBSCRIPTION } from '../domain/plan.ts';

// The CPay artboard (docs/01-design/artboards/CPay.dc.html). Deviations:
// - No card fields: the button opens Stripe's own page, so no card detail is ever typed on Credalent (AIV-P4-004). The
//   artboard's mock-up note becomes the line that says so.
// - "Confirming your payment", a failed renewal and "cannot be bought here yet" are states the artboard does not draw.
// - After paying: no "Claim my portfolio address" until that page exists (AIV-P4-008); "Manage plan" is the artboard's
//   "View receipt and subscription", without a receipt; and no "We have emailed your receipt" (Stripe sends it, where the owner turns it on).
// - The trail starts at My applications, not Plans (AIV-P4-003). The header and footer are the candidate shell's.

export type CheckoutProps = {
  step: Exclude<CheckoutStep, 'already_plus'>;
  /** Formatted on the server from billing's price, the one Stripe is asked to charge. */
  price: string;
  pending: boolean;
  failed: CheckoutFailure | null;
  onPay: () => void;
};

export function Checkout({ step, price, pending, failed, onPay }: CheckoutProps) {
  const t = useTranslations('candidate.plus');
  const c = useTranslations('candidate.plus.checkout');
  const tShell = useTranslations('candidate.shell');
  const pay = (label: string) => (
    <>
      {failed && (
        <p role="alert" className="font-bold text-err-text">
          {c(failed)}
        </p>
      )}
      <Button variant="primary" size="large" disabled={pending} onClick={onPay}>
        {pending ? c('opening') : label}
      </Button>
    </>
  );
  const home = (variant: 'primary' | 'secondary') => (
    <Link href="/candidates/me" className={`self-start ${buttonClassName(variant)}`}>
      {c('toApplications')}
    </Link>
  );
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={c('breadcrumb')}
            items={[
              <Link key="me" href="/candidates/me">
                {tShell('myApplications')}
              </Link>,
              c('crumb'),
            ]}
          />
        }
        title={c('title')}
      />
      {/* Mounted with the page, so the change from confirming to paid is announced. */}
      <SuccessBanner>{step === 'paid' && c('paid')}</SuccessBanner>
      {step === 'paid' && (
        <div className="flex flex-col gap-4">
          <p className="text-text-2">{c('paidHint')}</p>
          <div className="flex flex-wrap gap-2">
            {home('primary')}
            <Link href={PLUS_SUBSCRIPTION} className={buttonClassName('secondary')}>
              {t('manage.link')}
            </Link>
          </div>
        </div>
      )}
      {step === 'confirming' && (
        <Card as="section" level={2} title={c('confirming')} contentClassName="flex flex-col gap-4" aria-busy>
          <p className="text-text-2">{c('confirmingHint')}</p>
          {home('secondary')}
        </Card>
      )}
      {step === 'unavailable' && (
        <Card as="section" level={2} title={c('unavailable')} contentClassName="flex flex-col gap-4">
          <p className="text-text-2">{c('unavailableHint')}</p>
          {home('secondary')}
        </Card>
      )}
      {step === 'past_due' && (
        <Card as="section" level={2} title={c('pastDue')} contentClassName="flex flex-col items-start gap-4">
          <p className="text-text-2">{c('pastDueHint')}</p>
          {pay(c('payUnpaid'))}
        </Card>
      )}
      {step === 'order' && (
        <div className="flex flex-wrap items-start gap-6">
          <Card
            as="section"
            level={2}
            title={c('payment')}
            className="min-w-0 flex-[6_1_420px]"
            contentClassName="flex flex-col gap-4"
          >
            <p>{c('onStripe')}</p>
            {pay(c('pay', { price }))}
            <p className="text-meta text-text-2">{c('renews', { price })}</p>
          </Card>
          <Card
            as="section"
            level={2}
            title={c('order')}
            className="min-w-0 flex-[4_1_320px]"
            contentClassName="flex flex-col gap-3.5"
          >
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-bold">{c('item')}</span>
              <span className="font-display text-section tabular-nums">{price}</span>
            </p>
            <ul className="flex flex-col gap-2.5 border-t border-border pt-3.5">
              {ORDER_FEATURES.map((key) => (
                <li key={key} className="flex items-start gap-2.5">
                  <CheckIcon className="mt-0.5 size-4 flex-none text-brand-text" />
                  <span>{t(`features.${key}`)}</span>
                </li>
              ))}
            </ul>
            <p className="border-t border-border pt-3 text-meta text-text-2">{c('rule')}</p>
          </Card>
        </div>
      )}
    </div>
  );
}
