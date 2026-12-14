import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadRoundPlan } from '@/features/round-plan/services/loadRoundPlan.ts';
import { PageLayout } from '@credalent/ui';
import { settingsLocked } from '@/server/workspace';
import { requireScreen } from '@/features/shell/services/request.ts';
import { RoundPlanClient } from './RoundPlanClient.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('roundPlan.pageTitle'),
});

// The workspace's default interview rounds (AIV-P2-096), where every job's plan starts. Admins only: the interviews
// module refuses anyone else (`workspace.settings`), which shows the 403 page. Deviation: no artboard draws it.
export default async function RoundsSettingsPage() {
  await requireScreen('settings');
  // The layout says why (AIV-P1-480); without a second factor the plan is not read.
  if (await settingsLocked()) return null;
  const data = await loadRoundPlan(null);
  if (!data) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <PageLayout
      breadcrumb={
        <nav aria-label={t('roundPlan.breadcrumb')} className="text-meta text-text-2">
          <Link href="/app/settings" className="underline underline-offset-2 hover:text-text">
            {t('shell.nav.settings')}
          </Link>
        </nav>
      }
      title={t('roundPlan.pageTitle')}
      description={t('roundPlan.pageDescription')}
    >
      <div className="max-w-3xl">
        <RoundPlanClient {...data} />
      </div>
    </PageLayout>
  );
}
