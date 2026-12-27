import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageLayout } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadAddPeople } from '@/features/members/services/loadAddPeople.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { outboundOn } from '@/server/notifications';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { AddPeopleClient } from './AddPeopleClient.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('members.add.title'),
});

// "Add people" (AIV-P2-209, R-TeamInvite.dc.html; AddPeople.tsx lists the deviations). The owner and admins only: the
// loader authorises `member.invite`, so anyone else gets the 403 page, and the action checks again.
export default async function AddPeoplePage() {
  await requireScreen('settings');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const loaded = await inActiveWorkspace(loadAddPeople);
  if (!loaded) notFound();
  const { days, ...data } = loaded.value;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const outbound = outboundOn();
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="team" href="/app/settings/members">
              {t('members.add.team')}
            </Link>,
            t('members.add.title'),
          ]}
        />
      }
      title={t('members.add.title')}
      description={t(outbound ? 'members.add.lead' : 'members.add.leadLink', { days })}
    >
      <AddPeopleClient {...data} outbound={outbound} />
    </PageLayout>
  );
}
