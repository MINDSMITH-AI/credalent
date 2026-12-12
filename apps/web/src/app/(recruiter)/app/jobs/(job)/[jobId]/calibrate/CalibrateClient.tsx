'use client';

import { useAskAssistant } from '@/features/assistant';
import { Calibrate } from '@/features/calibrate/components/Calibrate.tsx';
import type { CalibrateData } from '@/features/calibrate/domain/calibrate.ts';
import { useCardsController } from '@/features/calibrate/hooks/useCardsController.ts';
import { useDraftController } from '@/features/calibrate/hooks/useDraftController.ts';
import { useSuggestionController } from '@/features/calibrate/hooks/useSuggestionController.ts';

/**
 * The six cards' controller and the "Calibrate with AI" preview's (AIV-P2-142); the summary beside them is read again
 * after each save (`router.refresh`).
 */
export function CalibrateClient({ data, canDraft }: { data: CalibrateData; canDraft: boolean }) {
  const ready = data.status === 'ready' ? data : null;
  const cards = useCardsController(ready?.calibrationId ?? '', ready?.cards ?? []);
  const draft = useDraftController(data.jobId, ready?.calibrationId ?? '', cards.onConfirmed);
  const suggestion = useSuggestionController(data.jobId, ready?.reasons ?? null);
  // Null for members who may not ask: the page then draws no assistant strip.
  const ask = useAskAssistant();
  return (
    <Calibrate
      data={data}
      cards={cards}
      draft={draft}
      canDraft={canDraft}
      suggestion={suggestion}
      onAsk={ask ?? undefined}
    />
  );
}
