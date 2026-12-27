import { useTranslations } from '@credalent/i18n/react';
import { Card, Hbar } from '@credalent/ui';
import type { Places } from '../domain/members.ts';

/**
 * "4 of 10 places used" (AIV-P2-207, R-Team artboard): the count, its bar and who uses a place. Deviation: the bar is the
 * shared ink `Hbar`, not the artboard's score bar, which is for scores only (DESIGN.md).
 */
export function PlacesLine({ places }: { places: Places }) {
  const t = useTranslations('members.places');
  return (
    <Card className="flex flex-wrap items-center gap-x-7 gap-y-3">
      <div className="flex min-w-65 flex-1 flex-col gap-2">
        <b className="text-text">{t('used', places)}</b>
        <Hbar
          rows={[{ label: t('label'), value: Math.min(places.used, places.limit), text: String(places.used) }]}
          max={places.limit}
          unavailableLabel={t('used', places)}
        />
      </div>
      <p className="min-w-65 flex-1 text-meta text-text-2">{t('rule')}</p>
    </Card>
  );
}
