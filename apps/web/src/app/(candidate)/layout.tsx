import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata } from 'next';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import type { ReactNode } from 'react';
import { candidateSignOut } from '@/features/candidate-sign-in/services/candidateSignOut.ts';
import { NotificationsBell } from '@/features/candidate-shell/components/NotificationsBell.tsx';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { readMyNotifications } from '@/server/candidateNotifications';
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

/** The header's number (AIV-P2-193). A failed read shows the bell without one, never a broken page. */
async function bellCount(userId: string): Promise<number | null> {
  try {
    return (await readMyNotifications(userId)).items.filter((i) => i.needsYou).length;
  } catch (error) {
    unstable_rethrow(error);
    log.warn(
      { area: 'candidate-notifications', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'bell',
    );
    return null;
  }
}

// The candidate site reads only `__Host-credalent-candidate`, never the recruiter session (ADR-009, AIV-P0-011).
export default async function CandidateLayout({ children }: { children: ReactNode }) {
  candidateSite();
  const intl = await intlConfig(defaultLocale, defaultTimeZone);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const userId = await getCandidateSessionUserId();
  const signedIn = userId !== null;
  const needsYou = userId ? await bellCount(userId) : null;
  return (
    <CandidateSite
      intl={{ ...intl, messages: clientMessages(intl.messages) }}
      signedIn={signedIn}
      needsYou={needsYou}
      bell={
        signedIn && (
          <NotificationsBell
            word={t('candidate.shell.notifications')}
            label={
              needsYou ? t('candidate.shell.notificationsNew', { count: needsYou }) : t('candidate.shell.notifications')
            }
            count={needsYou}
          />
        )
      }
      signOutAction={candidateSignOut}
      // shortcut: the year is read from the system clock here; take it from the Clock port when the web app has one.
      copyright={t('publicShell.footer.copyright', { year: new Date().getUTCFullYear() })}
      themeControl={<ThemeControl />}
    >
      {children}
    </CandidateSite>
  );
}
