'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PlanLink } from '@/features/plan-usage/components/PlanLink.tsx';

/** "Plan and billing": the way to Plan and usage for the workspace's owner, and in the pilot neither plan nor link. */
export function BillingArea({ pilot, seesPlan }: { pilot: boolean; seesPlan: boolean }) {
  const t = useTranslations('settings.areas.billing');
  return (
    <div id="billing" className="scroll-mt-6 text-meta text-text-2">
      {pilot ? t('body') : seesPlan ? <PlanLink /> : t('ownerOnly')}
    </div>
  );
}
