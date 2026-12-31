import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { pilotMode } from '@/server/flags';

export async function generateMetadata(): Promise<Metadata> {
  // Closed site (pilot): the layout's own "Page not found" title stands. Not-found metadata gets no title template, so
  // the brand suffix is added here.
  if (pilotMode()) return {};
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('shell.titleTemplate').replace('%s', t('candidate.job.notFoundTitle')) } };
}

// A link no job ever had, or a job never open to the public: the same 404 for both. A job taken down says it is closed
// (page.tsx, AIV-P1-785).
export default async function JobNotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <div className="flex flex-col items-start gap-3">
      <PageHeader title={t('candidate.job.closedTitle')} description={t('candidate.job.closedBody')} />
      <Link href="/jobs" className={buttonClassName('secondary')}>
        {t('candidate.job.allJobs')}
      </Link>
    </div>
  );
}
