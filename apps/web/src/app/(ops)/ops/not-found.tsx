import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

// A missing page in the operations console (AIV-P1-346), inside the console's own shell.
export default async function NotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage inShell code="404" title={t('access.notFoundTitle')} body={t('access.notFound')}>
      <Link href="/ops" className={buttonClassName('primary')}>
        {t('access.goToOverview')}
      </Link>
    </StatusPage>
  );
}
