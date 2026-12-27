import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { TEAM_INVITE } from '@/features/join/domain/join.ts';
import { inviteAllowed } from '@/features/join/services/limit.ts';
import { invitationToken, inviteQuery } from '@/features/members/domain/accept.ts';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { signOut } from '@/features/sign-in/services/signOut.ts';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { getIdentity, getSessionUserId, sessionProof } from '@/server/auth';
import { getTeamInvitations } from '@/server/operatorTeam';
import { JoinTeam } from './JoinTeam.tsx';

// One lookup for the tab title and the page. The page is public, so each address has a budget of lookups, as /invite.
const lookup = cache(async (raw: unknown) => {
  const token = invitationToken.safeParse(raw);
  const limited = !(await inviteAllowed());
  const found = token.success && !limited ? await getTeamInvitations().findInvitation(token.data) : null;
  return { token, limited, found };
});

export async function generateMetadata({ searchParams }: PageProps<'/invite/team'>): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const { found, limited } = await lookup((await searchParams).token);
  if (limited) return { title: t('join.limitedTitle') };
  // The title follows the page: a session with another address reads "not valid" there, so it does here.
  const userId = found?.open ? await getSessionUserId() : null;
  const user = userId ? await getIdentity().getUser(userId) : null;
  const valid = found?.open && (!user || user.email === found.invitation.email);
  return { title: valid ? t('join.team.title') : t('members.accept.invalidTitle') };
}

// Public: an invitation to Credalent's own operator team (AIV-P2-202). No artboard draws it, so it is the shared status
// page with one action. The token travels in the query string, which telemetry strips. Reading it shows only the invited
// role, and only while the link is open; a used, expired or taken-back link, and a session with another address, all
// read "This invitation is no longer valid." Joining needs the invited, verified email and a second factor at sign-in.
export default async function TeamInvitePage({ searchParams }: PageProps<'/invite/team'>) {
  const { token, found, limited } = await lookup((await searchParams).token);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  if (limited) return <StatusPage title={t('join.limitedTitle')} body={t('join.limited')} />;
  const userId = await getSessionUserId();
  const user = userId ? await getIdentity().getUser(userId) : null;
  const leave = (
    <form action={signOut}>
      <button type="submit" className={buttonClassName(user ? 'primary' : 'secondary', 'large')}>
        {t('access.signOut')}
      </button>
    </form>
  );
  if (!token.success || !found?.open || (user && user.email !== found.invitation.email))
    return (
      <StatusPage title={t('members.accept.invalidTitle')} body={t('join.team.invalid')}>
        {user ? (
          leave
        ) : (
          <Link href="/sign-in" className={buttonClassName('primary', 'large')}>
            {t('access.signIn')}
          </Link>
        )}
      </StatusPage>
    );
  const title = t('join.team.title');
  const invited = t('join.team.body', { role: t(`ops.team.roles.${found.invitation.role}.name`) });
  if (!user)
    return (
      <StatusPage title={title} body={`${invited} ${t('join.team.signIn')}`}>
        <Link
          href={signInPath(TEAM_INVITE, inviteQuery(token.data)) as Route}
          className={buttonClassName('primary', 'large')}
        >
          {t('access.signIn')}
        </Link>
      </StatusPage>
    );
  // No second factor proven at this sign-in: joining would be refused, so the page says what to do instead.
  if (typeof (await sessionProof())?.mfaAt !== 'number')
    return (
      <StatusPage title={title} body={t('join.team.secondFactor')}>
        {leave}
      </StatusPage>
    );
  return (
    <StatusPage title={title} body={invited}>
      <JoinTeam
        token={token.data}
        label={t('join.team.button')}
        errors={{
          invalid: t('join.team.invalid'),
          secondFactor: t('join.team.secondFactor'),
          failed: t('members.accept.failed'),
        }}
      />
    </StatusPage>
  );
}
