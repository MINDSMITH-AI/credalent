'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Agent } from '@credalent/ui';

// Only questions the desk's sources can answer: jobs, stages, scoring guides and coverage.
const QUESTIONS = ['decideFirst', 'leastEvidence'] as const;

/**
 * The assistant strip under My desk's head (R-Desk 2.1): each question opens Ask Credalent with it, through `onAsk`, which
 * the composition passes (`DeskAgentStrip`); it applies nothing: a question only asks.
 */
export function DeskAgent({ onAsk }: { onAsk: (question: string) => void }) {
  const t = useTranslations('desk.agent');
  const titles = useTranslations('mcp.titles');
  return (
    <Agent
      prompt={t('prompt')}
      suggestions={QUESTIONS.map((id) => ({ id, label: t(id) }))}
      onSelect={(id) => onAsk(t(id as (typeof QUESTIONS)[number]))}
      actions={[titles('get_job_progress')]}
    />
  );
}
