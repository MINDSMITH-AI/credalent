import { useTranslations } from '@credalent/i18n/react';
import { dayAsDate, type applicationsNotice } from '@credalent/jobs';
import { StatusBadge } from '@credalent/ui';

/**
 * When public applications open or close (AIV-P3-017), with an icon and a word, on the job header and the publish card:
 * "Applications open 14 December 2026" before the open day, "Applications close 31 December 2026" while open,
 * "Applications closed" after. Deviation: no artboard draws the dates; it is the shared informational StatusBadge.
 */
export function ApplicationsBadge({ notice }: { notice: NonNullable<ReturnType<typeof applicationsNotice>> }) {
  const t = useTranslations('applicationDates');
  const day = dayAsDate(notice.day);
  const label =
    notice.state === 'not_open_yet'
      ? t('opensOn', { day })
      : notice.state === 'open'
        ? t('closesOn', { day })
        : t('closed');
  return <StatusBadge status="informational" label={label} />;
}
