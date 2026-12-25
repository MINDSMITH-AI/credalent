import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { PickClosed } from '@/features/pick-time/components/PickTimePage.tsx';
import { loadPick } from '@/features/pick-time/services/loadPick.ts';
import { ZoneIntl } from '@/features/shell/components/ZoneIntl.tsx';
import { PickTime } from './PickTime.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('pickTime.pageTitle') };
}

// Public (AIV-P1-312): the link a recruiter sent to choose an interview time. The token in the path is the only
// credential. Opening it books and records nothing; a link that is not open shows nothing of whose it was.
export default async function PickTimeRoute({ params }: PageProps<'/pick/[token]'>) {
  const { token } = await params;
  const loaded = await loadPick(token);
  return loaded.status === 'open' ? (
    <ZoneIntl timeZone={loaded.page.timeZone}>
      <PickTime token={token} page={loaded.page} />
    </ZoneIntl>
  ) : (
    <PortalFrame>
      <PickClosed reason={loaded.status} />
    </PortalFrame>
  );
}
