'use client';
// Owner, 15 Dec 2026: My desk's chart of how long the things that need the member have waited, in four buckets of days
// (the shared Vbar prints each count). Ages are the desk's own `age` (calendar days, observed); nothing waiting draws nothing.

import { useTranslations } from '@credalent/i18n/react';
import { Card, ValueBasis, Vbar } from '@credalent/ui';

/** Buckets in days, in order: up to 2, 3 to 7, 8 to 30, over 30. */
export const bucketOf = (age: number) => (age <= 2 ? 0 : age <= 7 ? 1 : age <= 30 ? 2 : 3);

export function WaitingChart({ ages }: { ages: number[] }) {
  const t = useTranslations('desk.simple');
  const observed = useTranslations('ranking')('observed');
  const notYet = useTranslations('insights.basis')('not_yet_available');
  if (ages.length === 0) return null;
  const counts = [0, 0, 0, 0];
  for (const age of ages) counts[bucketOf(age)] = (counts[bucketOf(age)] ?? 0) + 1;
  const labels = [t('waitingUpTo2'), t('waiting3to7'), t('waiting8to30'), t('waitingOver30')];
  return (
    <Card level={2} title={t('waitingTitle')} contentClassName="flex flex-col gap-3">
      <Vbar
        max={Math.max(...counts)}
        unavailableLabel={notYet}
        bars={counts.map((value, i) => ({ label: labels[i] ?? '', value, text: String(value), tone: 'on' as const }))}
      />
      <ValueBasis basis="observed" label={observed} />
    </Card>
  );
}
