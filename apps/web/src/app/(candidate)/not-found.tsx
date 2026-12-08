import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

// A missing page on the candidate site (AIV-P1-346), inside the site's own header and footer; the way on is the jobs.
export default async function NotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage inShell code="404" title={t('access.notFoundTitle')} body={t('access.notFound')}>
      <Link href="/jobs" className={buttonClassName('primary')}>
        {t('access.browseJobs')}
      </Link>
    </StatusPage>
  );
}
