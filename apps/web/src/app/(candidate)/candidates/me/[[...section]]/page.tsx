import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { CANDIDATE_SIGN_IN } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { myPlan } from '@/features/candidate-plus/domain/plan.ts';
import { getCandidateAccounts, identityEmail } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { getPlusPlan } from '@/server/candidateBilling';
import { candidateSite } from '@/server/flags';
import { getMyApplications } from '@/server/candidateApplications';
import { claimGuestApplications } from '@/server/candidateMutes';
import { MyApplicationsView } from './MyApplicationsView.tsx';

// Serves /candidates/me and every path under it, so ../layout.tsx (the server-side candidate session check) wraps them
// all; deeper paths, another candidate's application id among them, are 404. No loading.tsx: streaming would start
// before notFound() could answer 404.
export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidate.shell.myApplications') };
}

export default async function MyApplicationsPage({ params, searchParams }: PageProps<'/candidates/me/[[...section]]'>) {
  candidateSite();
  if ((await params).section) notFound();
  // Checked here too: a layout and its page render side by side, so the layout's redirect does not guard this read.
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(CANDIDATE_SIGN_IN);
  const accounts = getCandidateAccounts();
  // Applications sent as a guest with this account's email join it first (AIV-P3-009), whether it is new or the candidate
  // was signed out when applying. Identity holds verified emails only.
  const verifiedEmail = await identityEmail(userId);
  if (verifiedEmail) await claimGuestApplications(userId, verifiedEmail);
  const { fullName } = await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx));
  const plan = await getPlusPlan(userId);
  return (
    <MyApplicationsView
      firstName={fullName?.split(' ')[0] ?? ''}
      applications={await getMyApplications(userId)}
      alreadyPlus={(await searchParams)['plus'] === 'already' && plan.plus}
      plan={myPlan(plan)}
    />
  );
}
