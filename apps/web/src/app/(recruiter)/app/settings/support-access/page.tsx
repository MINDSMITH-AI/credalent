import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, Card, PageLayout } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { forbidden } from 'next/navigation';
import { loadSupportAccess } from '@/features/settings/services/loadSupportAccess.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { currentMembership } from '@/server/workspace';
import { SupportAccessClient } from './SupportAccessClient.tsx';
import { isAdmin } from '@credalent/workspaces';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('settings.supportAccess.title') };
}

// Settings, Support access (AIV-P5-060, ADR-030): admins answer Credalent's requests here. No artboard draws the page:
// it holds R-Ticket's card. The settings layout locks it without a second factor (AIV-P1-396).
export default async function SupportAccessPage() {
  await requireScreen('settings');
  const role = (await currentMembership())?.role;
  if (!role || !isAdmin(role)) forbidden();
  const [request, t] = await Promise.all([loadSupportAccess(), getTranslations(defaultLocale, defaultTimeZone)]);
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="up" href="/app/settings">
              {t('shell.nav.settings')}
            </Link>,
            t('settings.supportAccess.title'),
          ]}
        />
      }
      title={t('settings.supportAccess.title')}
      description={t('settings.supportAccess.description')}
    >
      {request ? (
        <SupportAccessClient request={request} />
      ) : (
        <Card>
          <p className="text-body text-text-2">{t('settings.supportAccess.none')}</p>
        </Card>
      )}
    </PageLayout>
  );
}
