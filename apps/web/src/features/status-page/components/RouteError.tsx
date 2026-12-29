'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Empty, PageHeader } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';

/**
 * The one failed-load state of an in-app route's error.tsx (AIV-P1-694): the page's own header, then the shared
 * `Empty` error card with Try again. `title` is the page's H1 (`step` for a job tab under the job's H1), left out
 * under a layout that already draws it. The error
 * itself is never shown: its message may carry data (AGENTS.md 1.2).
 */
export function RouteError({
  title,
  retry,
  step,
  message,
}: {
  title?: string;
  retry: () => void;
  step?: boolean;
  /** Says what failed to load, where a ticket gives the words; without it, the shared sentence. */
  message?: string;
}) {
  const t = useTranslations('errors');
  return (
    <>
      {title !== undefined && <PageHeader title={title} step={step === true} />}
      <Card flush>
        <Empty
          level={2}
          title={message ?? t('title')}
          error={{
            icon: <TriangleAlert aria-hidden="true" className="size-5" />,
            retryLabel: t('retry'),
            onRetry: retry,
            lost: t('nothingLost'),
          }}
        />
      </Card>
    </>
  );
}
