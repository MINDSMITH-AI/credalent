import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { jobPageMetadata } from '../../metadata.ts';
import { loadPackOnce } from './loadPackOnce.ts';

/** "Decision · {job}". An unknown pack is decided here too, as in jobPageMetadata, from the layout's cached read. */
export const packMetadata = async ({
  params,
}: {
  params: Promise<{ jobId: string; packId: string }>;
}): Promise<Metadata> => {
  const { jobId, packId } = await params;
  // A refusal or a failed read is the layout's to answer.
  if ((await loadPackOnce(jobId, packId).catch(() => null)) === 'notFound') notFound();
  return jobPageMetadata('pack')({ params });
};
