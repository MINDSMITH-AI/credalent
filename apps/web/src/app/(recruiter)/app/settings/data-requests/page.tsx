import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, Card, PageLayout } from '@credalent/ui';
import { isAdmin } from '@credalent/workspaces';
import type { Metadata } from 'next';
import Link from 'next/link';
import { forbidden, notFound } from 'next/navigation';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getCorrections } from '@/server/privacyRequests';
import { currentMembership, inActiveWorkspace } from '@/server/workspace';
import { DataRequestsClient } from './DataRequestsClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('settings.dataRequests.title') };
}

// Settings, Data requests (AIV-P5-061): the correction requests sent to this workspace, for its admins. The settings
// layout locks it without a second factor (AIV-P1-396).
export default async function DataRequestsPage() {
  await requireScreen('settings');
  const role = (await currentMembership())?.role;
  if (!role || !isAdmin(role)) forbidden();
  const result = await inActiveWorkspace((ctx) => getCorrections().listCorrections(ctx));
  if (!result) notFound();
  const now = new Date();
  const requests = result.value.map((r) => ({ ...r, overdue: r.dueAt < now }));
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // shortcut: every open request on one page; page them if a workspace ever holds more than a handful at once.
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="up" href="/app/settings">
              {t('shell.nav.settings')}
            </Link>,
            t('settings.dataRequests.title'),
          ]}
        />
      }
      title={t('settings.dataRequests.title')}
      description={t('settings.dataRequests.description')}
    >
      {requests.length ? (
        <DataRequestsClient requests={requests} />
      ) : (
        <Card>
          <p className="text-body text-text-2">{t('settings.dataRequests.none')}</p>
        </Card>
      )}
    </PageLayout>
  );
}
