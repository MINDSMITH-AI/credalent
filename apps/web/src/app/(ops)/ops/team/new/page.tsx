import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { platformOperator, teamList } from '@/server/operator';
import { TeamInviteClient } from './TeamInviteClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('team.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.team.invite.title') };
}

// "Add people to your team" (AIV-P2-202, A-TeamInvite.dc.html). The layout above has checked the policy; so does this.
export default async function TeamInvitePage() {
  await platformOperator('team.manage');
  const [{ rows, now, emails }, t] = await Promise.all([teamList(), getTranslations(defaultLocale, defaultTimeZone)]);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('ops.team.breadcrumb')}
            items={[
              <Link key="team" href="/ops/team">
                {t('ops.team.title')}
              </Link>,
              t('ops.team.invite.title'),
            ]}
          />
        }
        title={t('ops.team.invite.title')}
        description={t(emails ? 'ops.team.invite.subtitle' : 'ops.team.invite.subtitleLink')}
      />
      {/* The addresses already on the team, so the form can name one before sending; the server checks again. */}
      <TeamInviteClient onTeam={rows.filter((row) => !row.invited).map((row) => row.email)} now={now} emails={emails} />
    </>
  );
}
