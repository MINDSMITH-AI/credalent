'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Agent } from '@credalent/ui';

const QUESTIONS = ['decideFirst', 'chaseEvidence'] as const;

/**
 * The assistant strip under My desk's head (R-Desk 2.1), for admins and recruiters, who can ask. `onAsk` opens Ask
 * Credalent with the question; it is passed by the composition, and the strip does nothing while none is (AIV-P1-506,
 * the wiring is the integration step). The strip applies nothing: a question only asks.
 */
export function DeskAgent({ onAsk }: { onAsk?: ((question: string) => void) | undefined }) {
  const t = useTranslations('desk.agent');
  return (
    <Agent
      prompt={t('prompt')}
      suggestions={QUESTIONS.map((id) => ({ id, label: t(id) }))}
      onSelect={(id) => onAsk?.(t(id as (typeof QUESTIONS)[number]))}
      tool="get_job_progress"
    />
  );
}
