'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Note } from '@credalent/ui';

/**
 * The month's evidence checks are used up (ADR-023 point 5): new work waits. A banner only, nothing under it changes.
 * Deviation: no artboard draws the plan lock.
 */
export function QuotaBanner() {
  const t = useTranslations('featureLock');
  return (
    <Note tone="warn" lead={t('quotaLead')} className="mb-4">
      {t('quotaBanner')}
    </Note>
  );
}
