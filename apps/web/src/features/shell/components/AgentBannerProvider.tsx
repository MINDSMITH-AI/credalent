'use client';

import { useTranslations } from '@credalent/i18n/react';
import { AgentPreferenceProvider, type AgentPreference } from '@credalent/ui';
import type { ReactNode } from 'react';

/** Gives every assistant strip its close button and words (AIV-P1-530). */
export function AgentBannerProvider({
  view,
  children,
}: {
  view: Pick<AgentPreference, 'hidden' | 'onChange'>;
  children: ReactNode;
}) {
  const t = useTranslations('shell.agentBanner');
  return (
    <AgentPreferenceProvider
      value={{
        ...view,
        hideLabel: t('hide'),
        showLabel: t('show'),
        hiddenHint: t('hint'),
        alsoLabel: t('also'),
      }}
    >
      {children}
    </AgentPreferenceProvider>
  );
}
