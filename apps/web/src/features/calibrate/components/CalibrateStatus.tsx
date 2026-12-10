'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Skeleton } from '@credalent/ui';

/** The page while it loads: the screen reader hears it, the shapes stand in for the six cards. */
export function CalibrateLoading() {
  const t = useTranslations('calibrate');
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <output className="sr-only">{t('loading')}</output>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-64" />
    </div>
  );
}

/** The page could not load: what happened and a retry; the error itself is never shown (its message may carry data). */
export function CalibrateError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('calibrate');
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p className="text-body text-text">{t('error')}</p>
      <Button onClick={onRetry}>{t('retry')}</Button>
    </div>
  );
}
