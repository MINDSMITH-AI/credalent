import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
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

// A job that was taken down, or a link no job ever had: the same 404 for both, so a slug says nothing about history.
export default async function JobNotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <div className="flex flex-col items-start gap-3">
      <h1 className="font-display text-title tracking-tight">{t('candidate.job.closedTitle')}</h1>
      <p className="text-text-2">{t('candidate.job.closedBody')}</p>
      <Link href="/jobs" className={buttonClassName('secondary')}>
        {t('candidate.job.allJobs')}
      </Link>
    </div>
  );
}
