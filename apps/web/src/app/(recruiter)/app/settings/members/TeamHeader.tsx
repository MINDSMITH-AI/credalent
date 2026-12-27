import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, buttonClassName, PageHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { TeamTabs } from '@/features/members/components/TeamTabs.tsx';

type Props = {
  current: 'people' | 'roles';
  /** The workspace's name, for "Everyone who works in Meridian Talent"; the loading and failed states have none. */
  workspace?: string;
  /** The owner and admins (`member.invite`): the two tabs and, on People, "Add people". A recruiter has neither. */
  manages?: boolean;
};

/**
 * The header of Team and Roles, and of the list's loading state (AIV-P2-208, R-Team and R-Roles artboards): the
 * way back to Settings, the title and its line, "Add many at once", "Add people" and the tabs. Deviation:
 * no "Groups" tab (AIV-P2-216).
 */
export async function TeamHeader({ current, workspace, manages = false }: Props) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('members.team.breadcrumb')}
            items={[
              <Link key="settings" href="/app/settings">
                {t('shell.nav.settings')}
              </Link>,
              t('shell.nav.team'),
            ]}
          />
        }
        title={current === 'people' ? t('shell.nav.team') : t('members.rolesPage.title')}
        description={
          current === 'roles'
            ? t('members.rolesPage.subtitle')
            : workspace !== undefined && t('members.team.subtitle', { workspace })
        }
        // "Add people" is the People page's one primary button (AIV-P2-209); a whole list is AIV-P2-210.
        actions={
          manages &&
          current === 'people' && (
            <>
              <Link href={'/app/settings/members/import' as Route} className={buttonClassName('secondary')}>
                {t('members.team.addMany')}
              </Link>
              <Link href={'/app/settings/members/new' as Route} className={buttonClassName('primary')}>
                {t('members.team.addPeople')}
              </Link>
            </>
          )
        }
      />
      {manages && <TeamTabs current={current} />}
    </>
  );
}
