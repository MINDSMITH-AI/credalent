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
 * The header the team pages, their loading state and their error share (AIV-P2-208, R-Team and R-Roles artboards): the
 * way back to Settings, the title and its line, "Add people" and the tabs. Deviations: no "Add many at once"
 * (AIV-P2-210) and no "Groups" tab (AIV-P2-216).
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
        // The People page's one primary button; the page it opens is AIV-P2-209.
        actions={
          manages &&
          current === 'people' && (
            <Link href={'/app/settings/members/new' as Route} className={buttonClassName('primary')}>
              {t('members.team.addPeople')}
            </Link>
          )
        }
      />
      {manages && <TeamTabs current={current} />}
    </>
  );
}
