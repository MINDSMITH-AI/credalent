import { proofMessage } from '@/features/evidence-portal/services/loadPortal.ts';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { CANDIDATE_HOME, CANDIDATE_SIGN_IN } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { getPortal } from '@/server/portal';
import { RequestView } from './RequestView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('portal.pageTitle') };
}

// "Add evidence" in My applications (AIV-P3-013): the upload portal for one of the signed-in candidate's own requests, with
// the session instead of the emailed token. Any other id, another candidate's among them, is 404.
export default async function MyRequestPage({ params }: PageProps<'/candidates/me/requests/[requestId]'>) {
  candidateSite();
  // Checked here too: a layout and its page render side by side, so the layout's redirect does not guard this read.
  const userId = await getCandidateSessionUserId();
  if (!userId) redirect(CANDIDATE_SIGN_IN);
  const { requestId } = await params;
  if (!z.uuid().safeParse(requestId).success) notFound();
  const key = await getMyRequest(userId, requestId);
  const page = key && (await getPortal().openPortal(key));
  if (!page) notFound();
  // Sent already: My applications says so. "Delete what I sent" stays on the emailed link (AIV-P1-042).
  if (page.answered) redirect(CANDIDATE_HOME as Route);
  return <RequestView proofMessage={await proofMessage()} requestId={requestId} page={page} />;
}
