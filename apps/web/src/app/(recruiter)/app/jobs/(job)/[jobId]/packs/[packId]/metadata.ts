import { notFound } from 'next/navigation';
import { orNoAccess } from '@/features/status-page/components/InAppNotFound.tsx';
import { jobPageMetadata } from '../../metadata.ts';
import { loadPackOnce } from './loadPackOnce.ts';

/** "Decision · {job}". An unknown pack is decided here too, as in jobPageMetadata, from the layout's cached read. */
export const packMetadata = ({ params }: { params: Promise<{ jobId: string; packId: string }> }) =>
  orNoAccess(async () => {
    const { jobId, packId } = await params;
    if ((await loadPackOnce(jobId, packId)) === 'notFound') notFound();
    return jobPageMetadata('pack')({ params });
  });
