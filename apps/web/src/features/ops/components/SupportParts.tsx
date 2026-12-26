'use client';

import type { Stuck } from '@credalent/support';
import { useTranslations } from '@credalent/i18n/react';
import { Chip, type ChipTone } from '@credalent/ui';
import { CircleAlert, Clock, Coffee } from 'lucide-react';
import { hoursAndMinutes, type SupportFailure, type TakeNotice } from '../domain/support.ts';

const stuckLooks: Record<Stuck, [ChipTone, typeof Clock]> = {
  stuck: ['err', CircleAlert],
  slow: ['warn', Clock],
  no_hurry: ['neutral', Coffee],
};

/** How stuck the asker is: colour, icon and word together (DESIGN.md). */
export function StuckChip({ stuck }: { stuck: Stuck }) {
  const t = useTranslations('ops.support.stuck');
  const [tone, Icon] = stuckLooks[stuck];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {t(stuck)}
    </Chip>
  );
}

/** "12 min left", "2 h 30 min left" or "Late by 1 h 5 min". */
export function useTimeLeft() {
  const t = useTranslations('ops.support.time');
  return (minutesLeft: number) => {
    const { hours, minutes } = hoursAndMinutes(minutesLeft);
    const time = hours ? t('hours', { hours, minutes }) : t('minutes', { minutes });
    return t(minutesLeft < 0 ? 'late' : 'left', { time });
  };
}

/** Why a change did nothing, announced as soon as it appears. */
export function SupportError({ error }: { error: SupportFailure | null }) {
  const t = useTranslations('ops.support.errors');
  return (
    <p role="alert" className="w-full text-meta font-bold text-err-text empty:hidden">
      {error && t(error)}
    </p>
  );
}

/** What "Take it" or a pass answered: who has it already, or why it did nothing. */
export function Notice({ notice }: { notice: TakeNotice }) {
  const t = useTranslations('ops.support');
  if (!notice || !('takenBy' in notice)) return <SupportError error={notice?.error ?? null} />;
  return (
    <p role="alert" className="text-meta font-bold text-warn-text">
      {t('takenBy', { name: notice.takenBy ?? t('noName') })}
    </p>
  );
}
