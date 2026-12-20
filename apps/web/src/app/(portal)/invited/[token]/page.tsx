import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { loadAccept } from '@/features/invitations/services/loadAccept.ts';
import { Accept } from './Accept.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('jobInvite.pageTitle') };
}

// Public (AIV-P2-023): the link a recruiter sent to someone who applied before. The token in the path is the only
// credential. Opening it changes nothing; a link that is not open shows nothing of whose it was.
export default async function InvitedRoute({ params }: PageProps<'/invited/[token]'>) {
  const { token } = await params;
  return <Accept token={token} view={await loadAccept(token)} />;
}
