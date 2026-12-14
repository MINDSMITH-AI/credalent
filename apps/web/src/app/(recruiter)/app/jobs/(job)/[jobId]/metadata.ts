import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import type { JobPage } from '@/features/job-header/domain/jobHeader.ts';
import { loadJob } from './loadJob.ts';

/** "Ranking · Senior AI Engineer", for a job page's title (WCAG 2.4.2); the layout loads the same job. */
export const jobPageMetadata =
  (page: JobPage | 'description' | 'compare' | 'message') =>
  async ({ params }: { params: Promise<{ jobId: string }> }): Promise<Metadata> => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const loaded = await loadJob((await params).jobId);
    const stage =
      page === 'description' || page === 'compare' || page === 'message'
        ? t(`jobHeader.${page}Page`)
        : t(`jobHeader.stages.${page}`);
    return { title: loaded && 'header' in loaded ? `${stage} · ${loaded.header.job.title}` : stage };
  };
