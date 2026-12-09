'use client';

import { IntlProvider } from '@credalent/i18n/react';
import type { ComponentProps } from 'react';
import { StageChart } from '@/features/ranking/components/StageChart.tsx';
import type { CandidateRow } from '@/features/ranking/domain/ranking.ts';

// The dev page's client half (AIV-P1-035): the messages provider is a client component, as the gallery's.
export function StageChartDev({
  intl,
  rows,
}: {
  intl: Omit<ComponentProps<typeof IntlProvider>, 'children'>;
  rows: CandidateRow[];
}) {
  return (
    <IntlProvider {...intl}>
      <StageChart rows={rows} filtered={false} />
    </IntlProvider>
  );
}
