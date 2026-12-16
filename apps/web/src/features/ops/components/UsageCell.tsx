'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { Use } from '@credalent/jobs';

/**
 * Where a definition is used (AIV-P1-555): workspaces and jobs as counts, never a name. The basis (Observed) is said once
 * in the column header. `dependents`: the definitions that rest on this one, when there are any.
 */
export function UsageCell({ use, dependents }: { use: Use | null; dependents: number }) {
  const t = useTranslations('ops.catalogue.usage');
  return (
    <div className="flex flex-col gap-1">
      <span>{use ? t('counts', use) : t('notAvailable')}</span>
      {dependents > 0 && <span className="text-meta text-text-2">{t('dependents', { count: dependents })}</span>}
    </div>
  );
}
