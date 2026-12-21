import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

// An interview the member may not see (another workspace's, a job they are not granted, another interviewer's) is a
// 404 that does not say it exists (AIV-P1-714): no id or name echoed.
export default async function InterviewNotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage code="404" title={t('access.notFoundTitle')} body={t('scorecard.noAccess')}>
      <Link href="/app/interviews" className={buttonClassName('primary')}>
        {t('shell.nav.interviews')}
      </Link>
    </StatusPage>
  );
}
