'use client';

import { IntlProvider } from '@credalent/i18n/react';
import dynamic from 'next/dynamic';
import { createContext, type ComponentProps, type ReactNode } from 'react';
import { CandidateShell } from '@/features/candidate-shell/components/CandidateShell.tsx';
import { useCandidateShellController } from '@/features/candidate-shell/hooks/useCandidateShellController.ts';

export const CandidateSignedIn = createContext(false);

// AIV-P2-247: loaded only for a signed-in candidate, so a visitor downloads nothing for it (lighthouserc.cjs).
const CandidateArrivals = dynamic(() => import('./CandidateArrivals.tsx').then((m) => m.CandidateArrivals), {
  ssr: false,
});

type Props = {
  intl: Omit<ComponentProps<typeof IntlProvider>, 'children'>;
  signedIn: boolean;
  signOutAction: () => Promise<void>;
  copyright: string;
  themeControl: ReactNode;
  bell?: ReactNode;
  /** Signed in: the bell's number as the server drew it; null when it could not be read. */
  needsYou?: number | null;
  children: ReactNode;
};

export function CandidateSite({
  intl,
  signedIn,
  signOutAction,
  copyright,
  themeControl,
  bell,
  needsYou = null,
  children,
}: Props) {
  const controller = useCandidateShellController();
  return (
    <IntlProvider {...intl}>
      <CandidateShell
        signedIn={signedIn}
        signOutAction={signOutAction}
        copyright={copyright}
        themeControl={themeControl}
        bell={bell}
        {...controller}
      >
        <CandidateSignedIn value={signedIn}>{children}</CandidateSignedIn>
      </CandidateShell>
      {signedIn && <CandidateArrivals drawn={needsYou} />}
    </IntlProvider>
  );
}
