import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { listDeletedPlans, listFeatureMaster, listPlans, platformOperator } from '@/server/operator';
import { PlansClient } from './PlansClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('plans.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.plans.title') };
}

// Plans and pricing (AIV-P5-027): operators only, and not found while the pilot runs (listPlans, server/operator.ts).
// Loading and error: loading.tsx and error.tsx beside this page.
export default async function PlansPage() {
  await platformOperator('plans.manage');
  const [plans, deleted, features, t] = await Promise.all([
    listPlans(),
    listDeletedPlans(),
    listFeatureMaster(),
    getTranslations(defaultLocale, defaultTimeZone),
  ]);
  return (
    <PlansClient
      create={
        <Link href="/ops/billing/plans/new" className={buttonClassName('primary')}>
          {t('ops.plans.create')}
        </Link>
      }
      plans={plans}
      deleted={deleted}
      features={features}
    />
  );
}
