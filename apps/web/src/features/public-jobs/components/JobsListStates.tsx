import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, PageHeader } from '@credalent/ui';

// Apart from JobsList.tsx: loading.tsx and error.tsx are client modules of their own, so whatever they import is
// bundled again for each; importing JobsList.tsx put the whole list in the /jobs script three times (AIV-P1-694).

/** The list while the server reads the jobs (loading.tsx). */
export function JobsListLoading() {
  const t = useTranslations('candidate.jobs');
  return (
    <>
      <PageHeader title={t('title')} description={t('intro')} />
      <Card loading loadingLabel={t('loading')} />
    </>
  );
}

/** The jobs could not be read (error.tsx): the frame stays, with a way to try again. */
export function JobsListFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('candidate.jobs');
  return (
    <div className="flex flex-col items-start gap-3">
      <PageHeader title={t('title')} />
      <p role="alert" className="text-text-2">
        {t('failed')}
      </p>
      <Button onClick={onRetry}>{t('retry')}</Button>
    </div>
  );
}
