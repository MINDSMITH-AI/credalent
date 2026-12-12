'use client';

import { useState } from 'react';
import { useAskAssistant } from '@/features/assistant';
import { LiveInterview } from '@/features/scorecard/components/LiveInterview.tsx';
import { ScoreEffect } from '@/features/scorecard/components/ScoreEffect.tsx';
import type { ScorecardData } from '@/features/scorecard/domain/scorecard.ts';
import { useScoreEffectController } from '@/features/scorecard/hooks/useScoreEffectController.ts';
import { useScorecardController } from '@/features/scorecard/hooks/useScorecardController.ts';

/**
 * The live page's form (AIV-P1-196): the scorecard's own draft, saved by itself; submitting stays on the scorecard.
 * "Score as you rate" is the scorecard's own preview (AIV-P2-005), which changes nothing (AIV-P1-514).
 */
export function LiveClient({ data }: { data: ScorecardData }) {
  const scorecard = useScorecardController(data);
  const effect = useScoreEffectController(data, scorecard.draft);
  const [current, setCurrent] = useState(0);
  // Null for members who may not ask: no assistant strip then.
  const canAsk = useAskAssistant() !== null;
  const [first] = data.competencies;
  return (
    <LiveInterview
      view={{ status: 'ready', ...data, ...scorecard, previewBlock: null, onSubmit: () => undefined }}
      scorecardHref={`/app/interviews/${data.interviewId}`}
      current={current}
      onCurrent={setCurrent}
      canAsk={canAsk}
      effect={data.canEdit && first && <ScoreEffect state={effect} first={first.name} live />}
    />
  );
}
