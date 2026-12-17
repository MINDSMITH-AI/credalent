import { proofMessage } from '@/features/evidence-portal/services/loadPortal.ts';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { offersLink } from '@/features/candidate-applications/services/offersLink.ts';
import { PortalGone } from '@/features/evidence-portal/components/PortalPage.tsx';
import { loadPortal } from '@/features/evidence-portal/services/loadPortal.ts';
import { notFound } from 'next/navigation';
import { Portal, Sent } from './Portal.tsx';

// Public (AIV-P1-041): the link from an evidence request email. The token in the path is the only credential; the page
// shows only that request's items, and a dead link shows nothing about whose it was. A link already answered offers only
// "Delete what I sent" (AIV-P1-042) until it expires. A live link's page carries its workspace's branding, found from the
// token only (AIV-P2-079); a dead link keeps Credalent's.
export default async function PortalRoute({ params }: PageProps<'/r/[token]'>) {
  const { token } = await params;
  const loaded = await loadPortal(token);
  // A link that does not work is a 404 with the neutral page of (portal)/not-found.tsx (AIV-P1-346).
  if (loaded.status !== 'open') {
    if (loaded.status === 'gone') notFound();
    return <PortalGone message={(await getTranslations(defaultLocale, defaultTimeZone))('portal.limited')} />;
  }
  if (loaded.page.answered) return <Sent token={token} page={loaded.page} branding={loaded.branding} />;
  // A signed-in candidate may link the answer to their account (AIV-P3-013); the page is otherwise the guest's.
  return (
    <Portal
      proofMessage={await proofMessage()}
      token={token}
      page={loaded.page}
      branding={loaded.branding}
      offersLink={await offersLink(token)}
    />
  );
}
