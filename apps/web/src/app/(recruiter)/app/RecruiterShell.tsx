'use client';

import { IntlProvider } from '@credalent/i18n/react';
import type { ComponentProps } from 'react';
import { AppShell, type AppShellProps } from '@/features/shell/components/AppShell.tsx';
import type { Member, ThemeChoice } from '@/features/shell/domain/shell.ts';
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
  'screens' | 'secondFactorMissing' | 'counts' | 'interviewsDue' | 'clients' | 'workspaces' | 'children'
> & {
  member: Member;
  intl: Omit<ComponentProps<typeof IntlProvider>, 'children'>;
  theme: ThemeChoice;
  agentHidden: boolean;
};

export function RecruiterShell({ intl, theme, agentHidden, ...props }: Props) {
  const agent = useAgentBanner(agentHidden);
  const controller = useShellController(theme);
  const search = useSearchController();
  const assistant = useAssistantController();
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
            signOutAction={signOut}
            search={<SearchPalette view={search} />}
            // AIV-P2-029: admins and recruiters ask; the server refuses anyone else (assistant.ask).
            assistant={canAsk ? <AssistantPanel view={assistant} /> : null}
          />
        </AskAssistantProvider>
      </AgentBannerProvider>
    </IntlProvider>
  );
}
