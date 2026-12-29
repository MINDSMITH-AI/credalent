import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import { Button } from '@credalent/ui';
import type { Metadata } from 'next';
import { redirect, unauthorized } from 'next/navigation';
import type { ReactNode } from 'react';
import { countNewApplications } from '@/features/inbox/services/loadInbox.ts';
import { loadBanner } from '@/features/notifications/services/loadNotifications.ts';
import { countOngoingInterviews } from '@/features/interviews/services/loadInterviews.ts';
import { AccessMessage } from '@/features/shell/components/AccessMessage.tsx';
import { canOpen, inMenu, navigation } from '@/features/shell/domain/navigation.ts';
import {
  currentMember,
  readAgentHidden,
  readTheme,
  sidebarClients,
  switcherWorkspaces,
  workspaceGate,
} from '@/features/shell/services/request.ts';
import { AuthPage, mintMark } from '@/features/sign-in/components/AuthPage.tsx';
import { signOut } from '@/features/sign-in/services/signOut.ts';
import { jobTypeChoices } from '@credalent/jobs';
import { loadJoinOffers } from '@/features/members/services/loadJoinOffers.ts';
import { companyFromEmail } from '@/features/workspace-signup/domain/company.ts';
import { CATCH_ALL_FOCUS, isFocusJobType } from '@/features/workspace-signup/domain/signup.ts';
import { warmAi } from '@/server/ai';
import { getIdentity, getSessionUserId } from '@/server/auth';
import { isPlatformOperator } from '@/server/operator';
import { getCatalogue } from '@/server/jobs';
import { getSupportAccess } from '@/server/supportAccess';
import {
  getWorkspaces,
  inActiveWorkspace,
  operatorReason,
  settingsLocked,
  workspaceTimeZone,
} from '@/server/workspace';
import { enabledFlags, pilotMode } from '@/server/flags';
import { OtherWorkspaces } from '../../OtherWorkspaces.tsx';
import { AskToJoin } from './AskToJoin.tsx';
import { CreateWorkspace } from './CreateWorkspace.tsx';
import { inboxOnce } from './inbox/inboxOnce.ts';
import { RecruiterShell } from './RecruiterShell.tsx';
import { isAdmin } from '@credalent/workspaces';

// Each section page sets its own title ("Inbox · Credalent", WCAG 2.4.2).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return {
    title: { template: t('shell.titleTemplate'), default: t('app.title') },
    robots: { index: false, follow: false },
  };
}

export default async function RecruiterLayout({ children }: { children: ReactNode }) {
  // The server-side session check behind the proxy's redirect (AIV-P0-009), then the workspace context (AIV-P0-010):
  // a removed member lands on their other workspace (AIV-P2-060), and a signed-in user with no workspace (yet, or any
  // more) gets the message below, or that their access is paused (a platform operator goes to the console instead, AIV-P2-058).
  const userId = await getSessionUserId();
  if (!userId) unauthorized();
  const member = await currentMember();
  if (!member) {
    // A platform operator who belongs to no workspace runs Credalent, not a team: the console, not "create one".
    if (await isPlatformOperator(userId)) redirect('/ops');
    const [t, user, paused] = await Promise.all([
      getTranslations(defaultLocale, defaultTimeZone),
      getIdentity().getUser(userId),
      getWorkspaces().listMyPausedWorkspaces(userId),
    ]);
    // AIV-P2-218: the workspaces their own verified email's domain may ask to join; none for almost everyone, and the
    // page then says nothing about it.
    const offers = user ? await loadJoinOffers(user) : [];
    const ask = offers.length > 0 && (
      <AskToJoin
        offers={offers}
        labels={{
          list: t('members.joinAsk.list'),
          lead: t('members.joinAsk.lead'),
          sending: t('members.joinAsk.sending'),
          errors: {
            tooMany: t('members.joinAsk.errors.tooMany'),
            failed: t('members.joinAsk.errors.failed'),
          },
        }}
      />
    );
    // AIV-P2-212: paused, not without a workspace: they are told so and never offered to create one.
    if (paused.length > 0) {
      const workspace = new Intl.ListFormat(defaultLocale, { type: 'conjunction' }).format(paused.map((w) => w.name));
      return (
        <AccessMessage title={t('access.memberPausedTitle')} body={t('access.memberPaused', { workspace })}>
          {ask}
          <form action={signOut} className="mt-2">
            <Button type="submit">{t('access.signOut')}</Button>
          </form>
        </AccessMessage>
      );
    }
    const catalogue = await getCatalogue().getPublishedCatalogue();
    // AIV-P1-001, AIV-P1-165: they create their own and become its admin (the primary action), or ask an admin to add them.
    return (
      <AuthPage
        wordmark={t('shell.wordmark')}
        panelLabel={t('signIn.panelLabel')}
        headline={t.rich('signIn.headline', { mark: mintMark })}
        points={[t('signup.points.define'), t('signup.points.rank'), t('signup.points.decide')]}
        title={t('access.noWorkspaceTitle')}
        lead={t('access.noWorkspaceLead')}
      >
        {ask}
        <CreateWorkspace
          company={user ? companyFromEmail(user.email) : ''}
          focusOptions={[
            ...jobTypeChoices(catalogue)
              .filter(isFocusJobType)
              .map((j) => ({
                value: j.key,
                label: j.deprecated ? t('jobNew.deprecatedOption', { label: j.label }) : j.label,
              })),
            ...CATCH_ALL_FOCUS.map((value) => ({ value, label: t(`signup.focus.${value}`) })),
          ]}
          labels={{
            company: t('signup.company'),
            optional: t('signup.optional'),
            companyHint: t('signup.companyHint'),
            hiringFocus: t('signup.hiringFocus'),
            choose: t('signup.choose'),
            hiringFocusOther: t('signup.hiringFocusOther'),
            hiringFocusOtherTooLong: t('signup.hiringFocusOtherTooLong'),
            submit: t('signup.submit'),
            failed: t('signup.errors.failed'),
          }}
        />
        <p className="text-body text-text-2">{t('access.noWorkspace')}</p>
      </AuthPage>
    );
  }
  // AIV-P2-039: a workspace waiting for approval, or not approved, shows only why, on every recruiter route.
  const { status } = member.workspace;
  if (status === 'pending_approval' || status === 'rejected') {
    const [gate, t] = await Promise.all([workspaceGate(), getTranslations(defaultLocale, defaultTimeZone)]);
    return (
      <AccessMessage title={gate?.title ?? t('access.waitingTitle')} body={gate?.body ?? t('access.waiting')}>
        <form action={signOut} className="mt-2">
          <Button type="submit">{t('access.signOut')}</Button>
        </form>
      </AccessMessage>
    );
  }
  // AIV-P2-037: nothing of a suspended workspace opens (the server refuses it): why, and the way to another one.
  if (status === 'suspended') {
    const [t, reason, workspaces] = await Promise.all([
      getTranslations(defaultLocale, defaultTimeZone),
      operatorReason(),
      switcherWorkspaces(member),
    ]);
    return (
      <AccessMessage
        title={t('access.memberSuspendedTitle')}
        body={reason ? t('access.suspendedReason', { reason }) : t('access.suspended')}
      >
        <OtherWorkspaces label={t('access.switchWorkspace')} others={(workspaces ?? []).filter((w) => !w.current)} />
        <form action={signOut} className="mt-2">
          <Button type="submit">{t('access.signOut')}</Button>
        </form>
      </AccessMessage>
    );
  }
  // shortcut: counted when the shell renders, so it is stale until the next full load; refresh it from the action
  // that changes an interview (AIV-P2-004's scorecard submit) when one exists.
  // AIV-P2-208: "Team" opens for every member (its pages answer 403), but only the owner and admins see it listed.
  const screens = navigation.filter(
    (screen) => canOpen(screen, member.capabilities, enabledFlags()) && inMenu(screen, member.capabilities),
  );
  const [theme, agentHidden, own, ongoing, worth, clients, workspaces, secondFactorMissing] = await Promise.all([
    readTheme(),
    readAgentHidden(),
    // AIV-P1-353: every time in the workspace reads in its own zone (client components take it from this provider).
    // AIV-P5-060: every member sees that support was allowed, and until when, read in the same transaction.
    inActiveWorkspace(async (ctx) => {
      const until = await getSupportAccess().member.grantedUntil(ctx);
      return {
        zone: await workspaceTimeZone(ctx),
        supportAccess: until && { until, manage: isAdmin(ctx.role) },
        banner: await loadBanner(ctx),
        // ADR-029 point 9: the owner's alone; the page itself refuses anyone else.
        seesPlan: ctx.role === 'owner' && !pilotMode(),
      };
    }),
    countOngoingInterviews(),
    // AIV-P1-021, AIV-P1-489: "Inbox 20", the new applications My desk and the Inbox count too; only for those who may open the Inbox.
    screens.some((screen) => screen.id === 'inbox') ? countNewApplications(inboxOnce) : null,
    sidebarClients(),
    switcherWorkspaces(member),
    // AIV-P1-480: the sidebar's Settings shows a lock while an admin's session has no second factor.
    settingsLocked(),
  ]);
  const intl = await intlConfig(defaultLocale, own?.value.zone ?? defaultTimeZone);
  // Admins and recruiters may ask the assistant (RecruiterShell): wake its service as their page loads, so the first
  // answer does not wait about 50 s for a cold start (AIV-P1-E23). Not awaited; at most one request a minute.
  if (member.capabilities.includes('recruiter')) warmAi();
  return (
    <RecruiterShell
      intl={intl}
      member={member}
      theme={theme}
      agentHidden={agentHidden}
      screens={screens}
      secondFactorMissing={secondFactorMissing}
      counts={{ ...(worth ? { inbox: worth } : {}), ...(ongoing?.total ? { interviews: ongoing.total } : {}) }}
      interviewsDue={ongoing?.total ? ongoing.due : undefined}
      clients={clients}
      workspaces={workspaces}
      supportAccess={own?.value.supportAccess ?? null}
      banner={own?.value.banner ?? null}
      seesPlan={own?.value.seesPlan ?? false}
    >
      {children}
    </RecruiterShell>
  );
}
