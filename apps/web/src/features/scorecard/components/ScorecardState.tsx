'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, Card, Empty, PageHeader } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import type { ScorecardView } from './Scorecard.tsx';

/** The page while it loads (AIV-P1-202) or when its read failed: the shared header with its breadcrumb, then a card. */
export function ScorecardState({ view }: { view: Extract<ScorecardView, { status: 'loading' | 'error' }> }) {
  const t = useTranslations();
  return (
    <>
      <PageHeader
        breadcrumb={<Breadcrumb label={t('breadcrumb.label')} items={[t('shell.nav.interviews')]} />}
        title={t('scorecard.pageTitle')}
      />
      {view.status === 'loading' ? (
        <Card loading loadingLabel={t('scorecard.loading')} />
      ) : (
        <Card flush>
          <Empty
            level={2}
            title={t('errors.title')}
            error={{
              icon: <TriangleAlert aria-hidden="true" className="size-5" />,
              retryLabel: t('errors.retry'),
              onRetry: view.onRetry,
              lost: t('errors.nothingLost'),
            }}
          />
        </Card>
      )}
    </>
  );
}
