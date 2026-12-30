import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, FormFooter } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { platformOperator, teamList } from '@/server/operator';
import { OperatorTeamClient } from './OperatorTeamClient.tsx';
import { TeamHeader } from './TeamHeader.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('team.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.team.title') };
}

// The operator team (AIV-P2-201, A-Team.dc.html): who is on it, with which role. Loading and error: this folder's.
export default async function TeamPage() {
  await platformOperator('team.manage');
  const [{ rows, now, emails }, t] = await Promise.all([teamList(), getTranslations(defaultLocale, defaultTimeZone)]);
  return (
    <>
      <TeamHeader current="people" />
      <OperatorTeamClient rows={rows} now={now} emails={emails} />
      {/* "Add people" (AIV-P2-202): the People page's one primary, in its bottom bar (AIV-P1-765). */}
      <FormFooter
        main={
          <Link href="/ops/team/new" className={buttonClassName('primary')}>
            {t('ops.team.addPeople')}
          </Link>
        }
      />
    </>
  );
}
