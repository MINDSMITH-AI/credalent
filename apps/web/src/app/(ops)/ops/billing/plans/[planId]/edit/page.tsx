import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { listFeatureMaster, listPlans, platformOperator } from '@/server/operator';
import { PlanFormClient } from '../../new/PlanFormClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('plans.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.plans.edit.pageTitle') };
}

// Edit a draft plan (AIV-P5-077): operators only; the /ops/billing layout makes it not found while the pilot runs. A plan
// that is gone or already on sale is not found: its content never changes. The URL holds the plan's opaque id only.
export default async function EditPlanPage({ params }: { params: Promise<{ planId: string }> }) {
  await platformOperator('plans.manage');
  const [{ planId }, plans, features] = await Promise.all([params, listPlans(), listFeatureMaster()]);
  // One that was ever on sale is a draft again only because it was restored: its content stays (AIV-P2-240).
  const draft = plans.find((plan) => plan.id === planId && plan.status === 'draft' && !plan.everOnSale);
  if (!draft) notFound();
  return <PlanFormClient features={features} draft={draft} />;
}
