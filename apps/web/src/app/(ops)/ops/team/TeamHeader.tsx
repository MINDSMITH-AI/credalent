import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { TeamTabs } from '@/features/ops/components/OperatorTeam.tsx';

/** The header both team pages, their loading state and their error share: the title, its line and the two tabs. */
export async function TeamHeader({ current }: { current: 'people' | 'roles' }) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const page = current === 'people' ? 'ops.team' : 'ops.team.rolesPage';
  return (
    <>
      <PageHeader
        title={t(`${page}.title`)}
        description={t(`${page}.subtitle`)}
        // "Add people" (AIV-P2-202): the People page's one primary button.
        actions={
          current === 'people' && (
            <Link href="/ops/team/new" className={buttonClassName('primary')}>
              {t('ops.team.addPeople')}
            </Link>
          )
        }
      />
      <TeamTabs current={current} />
    </>
  );
}
