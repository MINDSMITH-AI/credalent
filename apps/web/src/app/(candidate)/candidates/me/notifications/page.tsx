import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CANDIDATE_SIGN_IN } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { readMyNotifications } from '@/server/candidateNotifications';
import { candidateSite } from '@/server/flags';
import { NotificationsView } from './NotificationsView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidate.notifications.title') };
}

export default async function NotificationsPage() {
  candidateSite();
  // Checked here too: a layout and its page render side by side, so the layout's redirect does not guard this read.
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(CANDIDATE_SIGN_IN);
  // shortcut: the system clock, for "2 hours ago"; take it from the Clock port when the web app has one.
  return <NotificationsView {...await readMyNotifications(userId)} now={new Date()} />;
}
