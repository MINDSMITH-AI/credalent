import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadPlanUsage } from '@/features/plan-usage/services/loadPlanUsage.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { PlanUsageClient } from './PlanUsageClient.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('planUsage.title'),
});

// "Plan and usage" (AIV-P5-080). Read only. `loadPlanUsage` authorises `workspace.plan`, as this folder's layout does
// above the loading state.
export default async function PlanPage() {
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  // `workspace.plan` first, so a hiring owner gets the 403 and not the not-found page `requireScreen` answers.
  const view = (await inActiveWorkspace(loadPlanUsage))?.value;
  if (!view) notFound();
  await requireScreen('settings');
  return <PlanUsageClient view={view} />;
}
