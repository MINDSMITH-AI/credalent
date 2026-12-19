import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

// A number no published catalogue version has (a draft's included). Inside the layout, which checked the policy.
export default async function CatalogueVersionNotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage
      inShell
      code="404"
      title={t('ops.catalogue.history.notFoundTitle')}
      body={t('ops.catalogue.history.notFound')}
    >
      <Link href="/ops/master-data/versions" className={buttonClassName('primary')}>
        {t('ops.catalogue.history.backToHistory')}
      </Link>
    </StatusPage>
  );
}
