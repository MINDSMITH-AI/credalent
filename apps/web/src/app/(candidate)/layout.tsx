import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { candidateSignOut } from '@/features/candidate-sign-in/services/candidateSignOut.ts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite, pilotMode } from '@/server/flags';
import { ThemeControl } from '../ThemeControl.tsx';
import { CandidateSite } from './CandidateSite.tsx';
import { clientMessages } from './clientMessages.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // Closed while the pilot runs (AIV-P2-094): the 404 page's title. This layout's metadata wins over the root
  // not-found's and is not wrapped by the root template, so it carries the branded title itself.
  if (pilotMode()) return { title: { absolute: t('shell.titleTemplate').replace('%s', t('pageTitles.notFound')) } };
  // A string title would end the root template for every page below; the object keeps it ("Jobs · Credalent").
  return { title: { default: t('candidate.shell.siteTitle'), template: t('shell.titleTemplate') } };
}

// The candidate site reads only `__Host-credalent-candidate`, never the recruiter session (ADR-009, AIV-P0-011).
export default async function CandidateLayout({ children }: { children: ReactNode }) {
  candidateSite();
  const intl = await intlConfig(defaultLocale, defaultTimeZone);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const signedIn = (await getCandidateSessionUserId()) !== null;
  return (
    <CandidateSite
      intl={{ ...intl, messages: clientMessages(intl.messages) }}
      signedIn={signedIn}
      signOutAction={candidateSignOut}
      // shortcut: the year is read from the system clock here; take it from the Clock port when the web app has one.
      copyright={t('publicShell.footer.copyright', { year: new Date().getUTCFullYear() })}
      themeControl={<ThemeControl />}
    >
      {children}
    </CandidateSite>
  );
}
