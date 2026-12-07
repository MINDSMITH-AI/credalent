import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { CANDIDATE_SIGN_IN } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { getMyApplications } from '@/server/candidateApplications';
import { MyApplicationsView } from './MyApplicationsView.tsx';

// Serves /candidates/me and every path under it, so ../layout.tsx (the server-side candidate session check) wraps them
// all; deeper paths, another candidate's application id among them, are 404. No loading.tsx: streaming would start
// before notFound() could answer 404.
export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidate.shell.myApplications') };
}

export default async function MyApplicationsPage({ params }: PageProps<'/candidates/me/[[...section]]'>) {
  candidateSite();
  if ((await params).section) notFound();
  // Checked here too: a layout and its page render side by side, so the layout's redirect does not guard this read.
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(CANDIDATE_SIGN_IN);
  const accounts = getCandidateAccounts();
  const { fullName } = await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx));
  return (
    <MyApplicationsView firstName={fullName?.split(' ')[0] ?? ''} applications={await getMyApplications(userId)} />
  );
}
