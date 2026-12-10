'use client';

import { Calibrate } from '@/features/calibrate/components/Calibrate.tsx';
import type { CalibrateData } from '@/features/calibrate/domain/calibrate.ts';
import { useCardsController } from '@/features/calibrate/hooks/useCardsController.ts';

/** The one controller of the six cards; the summary beside them is read again after each save (`router.refresh`). */
export function CalibrateClient({ data }: { data: CalibrateData }) {
  const ready = data.status === 'ready' ? data : null;
  const cards = useCardsController(ready?.calibrationId ?? '', ready?.cards ?? []);
  return <Calibrate data={data} cards={cards} />;
}
