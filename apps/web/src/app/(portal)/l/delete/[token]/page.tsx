import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { DeleteLinkInvalid } from '@/features/delete-data/components/DeleteDataPage.tsx';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { deleteDataAllowed } from '@/features/delete-data/services/limit.ts';
import { openDeleteLink, verifyDeleteLink } from '@/features/delete-data/services/verifyDeleteLink.ts';
import { DeleteData } from './DeleteData.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('deleteData.title') };
}

// Public (AIV-P2-090): the "Ask us to delete your data" link in a candidate's email. The signed, time-limited token in
// the path is the first credential; opening it emails a one-time code to the address on file (AIV-P1-408), the second,
// and records no request. An expired, changed or old link shows one neutral page, saying nothing of whose it was.
export default async function DeleteDataRoute({ params }: PageProps<'/l/delete/[token]'>) {
  const { token } = await params;
  const ids = (await deleteDataAllowed()) ? verifyDeleteLink(token) : null;
  if (!ids)
    return (
      <PortalFrame>
        <DeleteLinkInvalid />
      </PortalFrame>
    );
  return <DeleteData token={token} opened={await openDeleteLink(ids)} />;
}
