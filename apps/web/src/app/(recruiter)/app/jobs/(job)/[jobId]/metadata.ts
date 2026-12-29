import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { JobPage } from '@/features/job-header/domain/jobHeader.ts';
import { noAccessMetadata } from '@/features/status-page/components/InAppNotFound.tsx';
import { loadJob } from './loadJob.ts';

/**
 * "Ranking · Senior AI Engineer", for a job page's title (WCAG 2.4.2); the layout loads the same job. A missing job is
 * decided here too: the browser keeps the page's title over the not-found page's own otherwise, once it has hydrated.
 */
export const jobPageMetadata =
  (page: JobPage | 'description' | 'compare' | 'message' | 'addFromCandidates' | 'appeal') =>
  async ({ params }: { params: Promise<{ jobId: string }> }): Promise<Metadata> => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const loaded = await loadJob((await params).jobId);
    if (loaded && 'missing' in loaded) return loaded.missing === 'forbidden' ? noAccessMetadata() : notFound();
    const stage =
      page === 'description' ||
      page === 'compare' ||
      page === 'message' ||
      page === 'addFromCandidates' ||
      page === 'appeal'
        ? t(`jobHeader.${page}Page`)
        : t(`jobHeader.stages.${page}`);
    return { title: loaded ? `${stage} · ${loaded.header.job.title}` : stage };
  };
