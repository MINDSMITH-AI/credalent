import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { platformOperator } from '@/server/operator';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  // A not-found page's title does not take its own segment's template, so it is branded here.
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // Next also resolves this title when a page's own metadata is refused (403) for someone who is not an operator: that
  // title must neither say "operations" nor "not found", so it is the 403 page's.
  const operator = await platformOperator('console.open').then(
    () => true,
    () => false,
  );
  return {
    title: {
      absolute: operator
        ? t('pageTitles.opsTemplate').replace('%s', t('pageTitles.notFound'))
        : t('shell.titleTemplate').replace('%s', t('pageTitles.noAccess')),
    },
  };
}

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
