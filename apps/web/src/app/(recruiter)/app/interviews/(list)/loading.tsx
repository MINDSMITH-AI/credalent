import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { InterviewsList } from '@/features/interviews/components/InterviewsList.tsx';
import { PageHeader } from '@credalent/ui';

export default async function InterviewsLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('shell.nav.interviews')} />
      <InterviewsList view={{ status: 'loading' }} />
    </>
  );
}
