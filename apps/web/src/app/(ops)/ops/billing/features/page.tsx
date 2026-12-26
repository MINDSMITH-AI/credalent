import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { FeatureMaster } from '@/features/ops/components/FeatureMaster.tsx';
import { countWorkspacesPerFeature, listFeatureMaster, listPlans, platformOperator } from '@/server/operator';
import { FeatureFormClient } from './FeatureFormClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('plans.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.features.title') };
}

// The feature master (AIV-P5-039): operators only, and not found while the pilot runs (listFeatureMaster, server/operator.ts). Loading and error: loading.tsx
// and error.tsx beside this page.
export default async function FeatureMasterPage() {
  await platformOperator('plans.manage');
  const [features, plans, workspacesPerFeature] = await Promise.all([
    listFeatureMaster(),
    listPlans(),
    countWorkspacesPerFeature(),
  ]);
  return (
    <FeatureMaster
      add={<FeatureFormClient />}
      // Only workspace plans pick features.
      plans={plans.filter((plan) => plan.audience === 'workspace')}
      workspacesPerFeature={workspacesPerFeature}
      rows={features.map((feature) => ({ ...feature, edit: <FeatureFormClient feature={feature} /> }))}
    />
  );
}
