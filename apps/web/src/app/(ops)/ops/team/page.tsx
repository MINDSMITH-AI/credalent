import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { TeamNotes } from '@/features/ops/components/OperatorTeam.tsx';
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
  const { rows, now, emails } = await teamList();
  return (
    <>
      <TeamHeader current="people" />
      <OperatorTeamClient rows={rows} now={now} emails={emails} />
      <TeamNotes />
    </>
  );
}
