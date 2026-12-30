'use client';

import { IntlProvider } from '@credalent/i18n/react';
import { LockedMoreProvider } from '@credalent/ui';
import { PlanLink } from '@/features/plan-usage/components/PlanLink.tsx';
import type { ComponentProps } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { rememberPage } from '@/features/support';
import { NotificationBell } from '@/features/notifications/components/NotificationBell.tsx';
import { useNotificationBell } from '@/features/notifications/hooks/useNotificationBell.ts';
import { Banner } from '@/features/notifications/components/Banner.tsx';
import type { BannerView } from '@/features/notifications/domain/notifications.ts';
import { useBanner } from '@/features/notifications/hooks/useBanner.ts';
import { navOf, parseOrigin } from '@/features/interviews/domain/origin.ts';
import { ArrivalToast } from '@/features/polling/components/ArrivalToast.tsx';
import { AppShell, type AppShellProps } from '@/features/shell/components/AppShell.tsx';
import type { Member, ThemeChoice } from '@/features/shell/domain/shell.ts';
import { litInMenu } from '@/features/shell/domain/navigation.ts';
import { useShellController } from '@/features/shell/hooks/useShellController.ts';
import { AgentBannerProvider } from '@/features/shell/components/AgentBannerProvider.tsx';
import { useAgentBanner } from '@/features/shell/hooks/useAgentBanner.ts';
import { SearchPalette } from '@/features/search/components/SearchPalette.tsx';
import { useSearchController } from '@/features/search/hooks/useSearchController.ts';
import { signOut } from '@/features/sign-in/services/signOut.ts';
import { AssistantPanel } from '@/features/assistant/components/AssistantPanel.tsx';
import { AskAssistantProvider } from '@/features/assistant/hooks/useAskAssistant.tsx';
import { useAssistantController } from '@/features/assistant/hooks/useAssistantController.ts';

type Props = Pick<
  AppShellProps,
  | 'screens'
  | 'secondFactorMissing'
  | 'counts'
  | 'interviewsDue'
  | 'clients'
  | 'workspaces'
  | 'supportAccess'
  | 'children'
> & {
  member: Member;
  intl: Omit<ComponentProps<typeof IntlProvider>, 'children'>;
  theme: ThemeChoice;
  agentHidden: boolean;
  /** An operator's "act now" message the member has not read (AIV-P2-190). */
  banner?: BannerView | null;
  /** Whether the member may open Plan and usage: every upgrade note then links there (AIV-P5-080). */
  seesPlan?: boolean;
};

/** Inside the provider, so its own words are translated. */
function WithBanner({ banner, children }: { banner: BannerView | null; children: Props['children'] }) {
  const view = useBanner(banner);
  return (
    <>
      {view.banner && <Banner banner={view.banner} onOpen={view.onOpen} onDismiss={view.onDismiss} />}
      {children}
    </>
  );
}

export function RecruiterShell({
  intl,
  theme,
  agentHidden,
  banner = null,
  seesPlan = false,
  children,
  ...props
}: Props) {
  const agent = useAgentBanner(agentHidden);
  const controller = useShellController(theme);
  // A scorecard opened from a job or a person, and a profile opened from the Inbox, keep that section lit (AIV-P1-710).
  const from = useSearchParams().get('from');
  const pathname = usePathname();
  // AIV-P2-185: the page a person leaves for Help is sent with their request (its path only).
  useEffect(() => rememberPage(pathname), [pathname]);
  const lit = /^\/app\/(interviews\/[^/]+(\/live)?|candidates\/[^/]+)$/.test(pathname)
    ? navOf(parseOrigin(from))
    : null;
  const search = useSearchController();
  const assistant = useAssistantController();
  const notifications = useNotificationBell();
  const canAsk = props.member.capabilities.includes('recruiter');
  return (
    <IntlProvider {...intl}>
      <AgentBannerProvider view={agent}>
        <AskAssistantProvider
          value={
            canAsk
              ? (question) => {
                  assistant.onOpenChange(true);
                  assistant.onAsk(question);
                }
              : null
          }
        >
          <AppShell
            {...props}
            {...controller}
            activeId={litInMenu(lit ?? controller.activeId, props.member.capabilities)}
            signOutAction={signOut}
            search={<SearchPalette view={search} />}
            // AIV-P2-180: every role; each reads only their own.
            bell={<NotificationBell view={notifications} />}
            // AIV-P2-029: admins and recruiters ask; the server refuses anyone else (assistant.ask).
            assistant={canAsk ? <AssistantPanel view={assistant} /> : null}
          >
            <LockedMoreProvider value={seesPlan ? <PlanLink /> : null}>
              <WithBanner banner={banner}>{children}</WithBanner>
            </LockedMoreProvider>
          </AppShell>
          <ArrivalToast count={notifications.arrived} onSeen={notifications.onSeen} href="/app/notifications" />
        </AskAssistantProvider>
      </AgentBannerProvider>
    </IntlProvider>
  );
}
