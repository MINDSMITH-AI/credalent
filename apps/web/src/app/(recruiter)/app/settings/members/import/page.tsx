import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, buttonClassName, PageLayout } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadTeamImport } from '@/features/members/services/teamImport.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { outboundOn } from '@/server/notifications';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { TeamImportClient } from './TeamImportClient.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('members.import.title'),
});

// "Add many at once" (AIV-P2-210, AIV-P2-211, R-TeamImport.dc.html; TeamImport.tsx lists the deviations). The owner and
// admins only: the loader authorises `member.invite`, so anyone else gets the 403 page, and each action asks again.
export default async function TeamImportPage() {
  await requireScreen('team');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const loaded = await inActiveWorkspace(loadTeamImport);
  if (!loaded) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="team" href="/app/settings/members">
              {t('members.add.team')}
            </Link>,
            t('members.import.crumb'),
          ]}
        />
      }
      title={t('members.import.title')}
      description={t('members.import.lead')}
      actions={
        // A download, not a page: a plain link, so the browser saves the file.
        <a href="/app/settings/members/import/empty-list" download className={buttonClassName('secondary')}>
          {t('members.import.emptyList')}
        </a>
      }
    >
      <TeamImportClient {...loaded.value} outbound={outboundOn()} />
    </PageLayout>
  );
}
