import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { loadReference } from '@/features/evidence-profile/services/loadReference.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { ReferenceLive } from './ReferenceLive.tsx';

export async function generateMetadata() {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('references.record') };
}

export default async function ReferencePage({
  params,
  searchParams,
}: PageProps<'/app/candidates/[candidateId]/reference'>) {
  await requireScreen('candidates');
  const { candidateId } = await params;
  return <ReferenceLive data={await loadReference(candidateId, (await searchParams).job)} />;
}
