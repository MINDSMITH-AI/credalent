import { DISPLAY_NAME_MAX } from '@credalent/identity';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { JoinPage } from '@/features/join/components/JoinPage.tsx';
import { InviterWords, SignInStep } from '@/features/join/components/JoinSteps.tsx';
import { inviteAllowed } from '@/features/join/services/limit.ts';
import { acceptView, invitationToken, inviteQuery } from '@/features/members/domain/accept.ts';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { signOut } from '@/features/sign-in/services/signOut.ts';
import { startSignIn } from '@/features/sign-in/services/startSignIn.ts';
import { getIdentity, getSessionUserId, googleConfigured } from '@/server/auth';
import { getWorkspaces } from '@/server/workspace';
import { Join } from './Join.tsx';
import { joinPanel } from './panel.ts';

// One lookup for the tab title and the page (AIV-P1-346: an invalid invitation says so in the tab). The page is public,
// so each address has a budget of lookups (AIV-P2-217); past it nothing is read.
const lookup = cache(async (raw: unknown) => {
  const token = invitationToken.safeParse(raw);
  const limited = !(await inviteAllowed());
  return { token, limited, found: token.success && !limited ? await getWorkspaces().findInvitation(token.data) : null };
});

export async function generateMetadata({ searchParams }: PageProps<'/invite'>): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const { found, limited } = await lookup((await searchParams).token);
  if (limited) return { title: t('join.limitedTitle') };
  // shortcut: the title tests only that the invitation exists; an own-email mismatch still reads "Join a workspace".
  return { title: found ? t('members.accept.title') : t('members.accept.invalidTitle') };
}

// Public: an invitation link (AIV-P1-003), steps one and two of joining (AIV-P2-217, R-Join; JoinPage.tsx lists the
// deviations). The token travels in the query string, which telemetry strips. Reading it shows only the workspace's
// name, the invited role, and who invited with their words (AIV-P2-209); joining needs a session whose verified email
// is the invited one. Decided: the words show on step one, before sign-in, to whoever holds the link, as R-Join draws
// and the ticket asks; an account with another email is not shown them.
export default async function InvitePage({ searchParams }: PageProps<'/invite'>) {
  const { token, found, limited } = await lookup((await searchParams).token);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  if (limited) return <StatusPage title={t('join.limitedTitle')} body={t('join.limited')} />;
  const userId = await getSessionUserId();
  const user = userId ? await getIdentity().getUser(userId) : null;
  const view = acceptView(found && { state: found.state, email: found.invitation.email }, user?.email ?? null);
  if (!found || !token.success || view === 'invalid')
    return (
      <StatusPage title={t('members.accept.invalidTitle')} body={t('members.accept.invalid')}>
        <Link href="/sign-in" className={buttonClassName('primary')}>
          {t('access.signIn')}
        </Link>
        <Link href="/" className={buttonClassName('secondary')}>
          {t('access.goToCredalent')}
        </Link>
      </StatusPage>
    );
  const { invitation, workspaceName: workspace } = found;
  const next = `/invite${inviteQuery(token.data)}`;
  const frame = {
    wordmark: t('shell.wordmark'),
    title: t('members.accept.join', { workspace }),
    panel: joinPanel(t, invitation.role, workspace),
  };
  const role = t(`members.roles.${invitation.role}`);
  // The workspaces module holds the inviter's id; their name is identity's. Never their email, on a public page.
  const inviter = (await getIdentity().getUser(invitation.invitedBy))?.displayName?.trim() || null;
  const invited = inviter
    ? t('members.accept.bodyFrom', { inviter, workspace, role })
    : t('members.accept.body', { workspace, role });
  const words = invitation.words && (
    <InviterWords
      words={t('members.accept.quoted', { words: invitation.words })}
      name={inviter ?? ''}
      from={inviter ?? workspace}
    />
  );
  if (view === 'signIn')
    return (
      <JoinPage {...frame} step={1} stepLabel={t('join.step', { step: 1 })} lead={invited}>
        {words}
        <SignInStep
          emailHref={signInPath('/invite', inviteQuery(token.data))}
          google={googleConfigured() ? { action: startSignIn, next } : null}
          labels={{ email: t('join.email'), google: t('signIn.google'), notExpecting: t('join.notExpecting') }}
        />
      </JoinPage>
    );
  if (view === 'otherEmail')
    return (
      <JoinPage {...frame} step={1} stepLabel={t('join.step', { step: 1 })} lead={t('members.accept.otherEmail')}>
        <form action={signOut} className="flex flex-col">
          <button type="submit" className={buttonClassName('primary', 'large')}>
            {t('access.signOut')}
          </button>
        </form>
      </JoinPage>
    );
  return (
    <JoinPage {...frame} step={2} stepLabel={t('join.step', { step: 2 })} lead={invited}>
      {words}
      <Join
        token={token.data}
        label={frame.title}
        // Asked only of an account with no name; the inviter's typed name, if any, is the suggestion.
        name={
          user?.displayName
            ? null
            : { label: t('join.name'), suggested: invitation.name ?? '', maxLength: DISPLAY_NAME_MAX }
        }
        errors={{
          invalid: t('members.accept.invalid'),
          otherEmail: t('members.accept.otherEmail'),
          alreadyMember: t('members.accept.alreadyMember'),
          paused: t('access.pausedTitle'),
          failed: t('members.accept.failed'),
          name: t('join.nameTooLong', { max: DISPLAY_NAME_MAX }),
        }}
      />
    </JoinPage>
  );
}
