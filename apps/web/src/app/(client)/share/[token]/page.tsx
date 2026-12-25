import { ClientLinkLimited, ClientLinkLocked } from '@/features/decision-pack/components/ClientPack.tsx';
import { loadClientShare } from '@/features/decision-pack/services/loadClientShare.ts';
import { ZoneIntl } from '@/features/shell/components/ZoneIntl.tsx';
import { notFound } from 'next/navigation';
import { ClientShare } from './ClientShare.tsx';

// Public (AIV-P2-013): the link a recruiter shared with a client. The token in the path is the only credential; the
// page shows only that share's stored view, and a dead link shows nothing about whose it was. The client sends their
// choices from it once (AIV-P2-014).
export default async function ClientSharePage({ params }: PageProps<'/share/[token]'>) {
  const { token } = await params;
  const loaded = await loadClientShare(token);
  // Unknown, expired and revoked read alike: the 404 page of (client)/not-found.tsx (AIV-P1-346).
  if (loaded.status === 'limited') return <ClientLinkLimited />;
  if (loaded.status === 'locked') return <ClientLinkLocked />;
  if (loaded.status !== 'open') notFound();
  return (
    <ZoneIntl timeZone={loaded.timeZone}>
      <ClientShare
        token={token}
        view={loaded.view}
        share={loaded.share}
        sent={loaded.sent}
        decided={loaded.decided}
        brand={loaded.brand}
      />
    </ZoneIntl>
  );
}
