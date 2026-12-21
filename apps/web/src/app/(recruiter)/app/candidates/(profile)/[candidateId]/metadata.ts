import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadProfileAccess } from '@/features/evidence-profile/services/loadProfileAccess.ts';
import { noAccessMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

// The title names the page, never the person: it reaches the browser's history (AGENTS.md 1.2). It is cheap on purpose:
// Next runs it for every hover prefetch, and the full profile read here held the one-connection pool past its 10 s wait
// (AIV-P1-709). A few light reads answer the 404 and 403 the page would, because Next keeps this title
// over the not-found page's own otherwise.
export const generateMetadata = async ({
  params,
  searchParams,
}: PageProps<'/app/candidates/[candidateId]'>): Promise<Metadata> => {
  const { candidateId } = await params;
  const { job } = await searchParams;
  const access = await loadProfileAccess(candidateId, typeof job === 'string' ? job : undefined);
  if (access === 'notFound') notFound();
  if (access === 'forbidden') return noAccessMetadata();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidateProfile.title') };
};
