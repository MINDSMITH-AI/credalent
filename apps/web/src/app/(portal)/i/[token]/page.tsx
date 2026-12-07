import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { JoinClosed } from '@/features/interview-join/components/JoinPage.tsx';
import { loadJoin } from '@/features/interview-join/services/loadJoin.ts';
import { JoinInterview } from './JoinInterview.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('interviewJoin.pageTitle') };
}

// Public (AIV-P1-199): the link in the candidate's invitation. The token in the path is the only credential. Opening it
// writes nothing; a link that is not open shows nothing of whose it was. Never cached: the page reads the request.
export default async function JoinInterviewRoute({ params }: PageProps<'/i/[token]'>) {
  const { token } = await params;
  const loaded = await loadJoin(token);
  return loaded.status === 'open' ? (
    <JoinInterview token={token} page={loaded.page} />
  ) : (
    <PortalFrame>
      <JoinClosed reason={loaded.status} />
    </PortalFrame>
  );
}
