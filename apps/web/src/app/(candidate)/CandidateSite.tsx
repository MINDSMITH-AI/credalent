'use client';

import { IntlProvider } from '@credalent/i18n/react';
import { createContext, type ComponentProps, type ReactNode } from 'react';
import { CandidateShell } from '@/features/candidate-shell/components/CandidateShell.tsx';
import { useCandidateShellController } from '@/features/candidate-shell/hooks/useCandidateShellController.ts';

export const CandidateSignedIn = createContext(false);

type Props = {
  intl: Omit<ComponentProps<typeof IntlProvider>, 'children'>;
  signedIn: boolean;
  signOutAction: () => Promise<void>;
  copyright: string;
  themeControl: ReactNode;
  needsYou?: number | null;
  children: ReactNode;
};

export function CandidateSite({ intl, signedIn, signOutAction, copyright, themeControl, needsYou, children }: Props) {
  const controller = useCandidateShellController();
  return (
    <IntlProvider {...intl}>
      <CandidateShell
        signedIn={signedIn}
        signOutAction={signOutAction}
        copyright={copyright}
        themeControl={themeControl}
        needsYou={needsYou ?? null}
        {...controller}
      >
        <CandidateSignedIn value={signedIn}>{children}</CandidateSignedIn>
      </CandidateShell>
    </IntlProvider>
  );
}
