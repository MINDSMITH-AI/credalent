import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageLayout } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { parseLibraryQuery } from '@/features/workspace-library/domain/libraryPages.ts';
import { loadLibrary } from '@/features/workspace-library/services/loadLibrary.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { settingsLocked } from '@/server/workspace';
import { LibraryOverviewClient } from './LibraryClients.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('workspaceLibrary.pageTitle'),
});

// The workspace library (AIV-P1-559): admins and recruiters read it (`library.read`), only an admin changes it
// (`library.manage`); a hiring owner or interviewer gets the not-found page, as for every screen they may not open.
// Deviation: no artboard draws it as a page (see LibraryOverview).
export default async function LibraryPage({ searchParams }: PageProps<'/app/settings/library'>) {
  await requireScreen('settings');
  if (await settingsLocked()) return null;
  const data = await loadLibrary(parseLibraryQuery(await searchParams));
  if (!data) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="up" href="/app/settings">
              {t('shell.nav.settings')}
            </Link>,
            t('workspaceLibrary.pageTitle'),
          ]}
        />
      }
      title={t('workspaceLibrary.pageTitle')}
      description={t('workspaceLibrary.pageDescription')}
    >
      <LibraryOverviewClient {...data} />
    </PageLayout>
  );
}
