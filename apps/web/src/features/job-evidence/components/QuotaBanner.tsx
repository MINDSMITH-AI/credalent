'use client';

import { useTranslations } from '@credalent/i18n/react';
import { LockedMore, Note } from '@credalent/ui';

/**
 * The month's evidence checks are used up (ADR-023 point 5): new work waits. A banner only, nothing under it changes.
 * Deviation: no artboard draws the plan lock.
 */
export function QuotaBanner() {
  const t = useTranslations('featureLock');
  return (
    <div className="mb-4">
      <Note tone="warn" lead={t('quotaLead')}>
        {t('quotaBanner')}
      </Note>
      <LockedMore />
    </div>
  );
}
