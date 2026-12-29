import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { identityToken } from '@/features/candidate-account/domain/privacyRequest.ts';
import { identityLinkAllowed } from '@/features/candidate-account/services/limit.ts';
import { readIdentityLink } from '@/server/candidatePrivacy';
import { candidateSite } from '@/server/flags';
import { ConfirmIdentityView } from './ConfirmIdentityView.tsx';

// Public (AIV-P5-061): the link emailed to a candidate to confirm an export or correct request. The single-use token in
// the path is the credential, so the page is never indexed nor sent on as a referrer. Opening it changes nothing.
export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return {
    title: t('candidate.identityCheck.title'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function IdentityCheckPage({ params }: PageProps<'/candidates/data-request/[token]'>) {
  candidateSite();
  const token = identityToken.safeParse((await params).token);
  // Too many visits says so: the link may well be good, and the button tries it again.
  const link = !token.success
    ? { state: 'invalid' as const }
    : (await identityLinkAllowed())
      ? await readIdentityLink(token.data)
      : { state: 'limited' as const };
  return (
    <ConfirmIdentityView token={token.data ?? ''} opened={link.state} kind={'kind' in link ? link.kind : undefined} />
  );
}
