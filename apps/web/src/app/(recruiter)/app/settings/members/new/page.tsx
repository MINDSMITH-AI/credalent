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

// "Add people" (AIV-P2-209, R-TeamInvite.dc.html; AddPeople.tsx lists the deviations). For the owner and
// admins, and a group's leader for their own group (AIV-P2-216): the loader refuses anyone else, who gets the 403 page,
// and the action checks again. `?group=` is the group whose card opened the page; one that is not offered is ignored.
export default async function AddPeoplePage({ searchParams }: PageProps<'/app/settings/members/new'>) {
  await requireScreen('team');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const loaded = await inActiveWorkspace(loadAddPeople);
  if (!loaded) notFound();
  const { days, ...data } = loaded.value;
  const { group } = await searchParams;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const outbound = outboundOn();
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            data.leads ? (
              <Link key="groups" href="/app/settings/groups">
                {t('members.groups.title')}
              </Link>
            ) : (
              <Link key="team" href="/app/settings/members">
                {t('members.add.team')}
              </Link>
            ),
            t('members.add.title'),
          ]}
        />
      }
      title={t('members.add.title')}
      description={t(outbound ? 'members.add.lead' : 'members.add.leadLink', { days })}
    >
      <AddPeopleClient {...data} outbound={outbound} groupId={typeof group === 'string' ? group : undefined} />
    </PageLayout>
  );
}
