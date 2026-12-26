import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card } from '@credalent/ui';
import Link from 'next/link';
import { PLUS_SUBSCRIPTION, type ManagePlusModel, type MyPlan } from '../domain/plan.ts';
import { ManagePlus } from './ManagePlus.tsx';

// The Plus line of the CDash artboard on My applications (AIV-P4-006). Deviations: it says when Plus renews or ends, not
// "Member since October" (the ticket's words), and the link is "Manage plan", as the ticket names it. A cancelled Plus is
// resumed here and one that ended is started again; cancelling is on the plan's own page.
export function PlusSummary({ plan, model }: { plan: MyPlan; model: ManagePlusModel }) {
  const t = useTranslations('candidate.plus');
  return (
    <Card
      as="section"
      aria-label={t('productName')}
      contentClassName="flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
    >
      <div className="flex flex-1 basis-64 flex-col gap-1">
        <p className="font-bold">{t(`manage.${plan.state}`, { until: plan.until })}</p>
        {plan.state === 'ended' && <p className="text-meta text-text-2">{t('manage.partOfPlus')}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {plan.state !== 'pending' && (
          <Link href={PLUS_SUBSCRIPTION} className={buttonClassName('secondary')}>
            {t('manage.link')}
          </Link>
        )}
        {plan.state !== 'renews' && plan.state !== 'past_due' && (
          <ManagePlus plan={plan} model={model} variant="secondary" />
        )}
      </div>
    </Card>
  );
}
