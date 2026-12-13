'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Skeleton } from '@credalent/ui';

/**
 * My desk while it loads (one skeleton per card of the desk, never zeros) or after its read failed ("Try again"). The error itself is not
 * shown or logged here: its message may carry candidate data; the server log has it by digest (AGENTS.md 1.2).
 */
export function DeskStatus({ state }: { state: { status: 'loading' } | { status: 'error'; onRetry: () => void } }) {
  const t = useTranslations('desk');
  return state.status === 'loading' ? (
    <output aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-16" />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4">
        {[0, 1, 2].map((i) => (
          <Card key={i} loading />
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <Card key={i} loading />
      ))}
    </output>
  ) : (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p>{t('error')}</p>
      <Button onClick={state.onRetry}>{t('retry')}</Button>
    </div>
  );
}
