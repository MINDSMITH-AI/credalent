import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { listFeatureMaster, platformOperator } from '@/server/operator';
import { PlanFormClient } from './PlanFormClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('plans.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.plans.new.title') };
}

// Create a plan (AIV-P5-027): operators only; the /ops/billing layout makes it not found while the pilot runs. The form
// reads the feature master (AIV-P5-040) to list the features to set, and the save is the createPlan server action, which
// checks the policy and the master itself.
export default async function NewPlanPage() {
  await platformOperator('plans.manage');
  return <PlanFormClient features={await listFeatureMaster()} />;
}
