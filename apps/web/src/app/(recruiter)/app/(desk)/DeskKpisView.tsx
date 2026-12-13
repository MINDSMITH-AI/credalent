'use client';

import { DeskKpis } from '@/features/desk/components/DeskKpis.tsx';
import { useRefreshController } from '@/features/desk/hooks/useRefreshController.ts';

type Props = Omit<Parameters<typeof DeskKpis>[0], 'onRetry'>;

/** The desk's cards with their retry wired to the router, so DeskKpis stays presentational. */
export function DeskKpisView(props: Props) {
  return <DeskKpis {...props} onRetry={useRefreshController()} />;
}
