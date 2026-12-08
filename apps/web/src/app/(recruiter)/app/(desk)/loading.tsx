import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader, Skeleton } from '@credalent/ui';
import { DeskStatus } from '@/features/desk/components/DeskStatus.tsx';

// Skeleton cards while the desk loads, never zeros (AIV-P1-266 "the loading skeleton shows").
export default async function DeskLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('shell.nav.desk')} description={<Skeleton className="h-5 w-96 max-w-full" />} />
      <DeskStatus state={{ status: 'loading' }} />
    </>
  );
}
