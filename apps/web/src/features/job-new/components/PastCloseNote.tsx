// Deviation (AIV-P1-775): no artboard draws this warning; it is the shared warn note under "Applications close".
import { useTranslations } from '@credalent/i18n/react';
import { Note } from '@credalent/ui';
import { useState } from 'react';
import { closeDayPassed } from '../domain/closeDay.ts';

/** Says, before anything is saved, that applications would already be closed. A warning: nothing is blocked. */
export function PastCloseNote({ id, day }: { id: string; day: string }) {
  const t = useTranslations('applicationDates');
  // Today as of the field's mount: the rule itself takes the time (domain).
  const [now] = useState(() => new Date());
  return (
    // Always there, so a screen reader hears the warning arrive.
    <div id={id} aria-live="polite">
      {closeDayPassed(day, now) && <Note tone="warn" lead={t('pastWarning')} />}
    </div>
  );
}
