'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Agent } from '@credalent/ui';
import { useAskAssistant } from '@/features/assistant';

const QUESTIONS = ['decideFirst', 'chaseEvidence'] as const;

/**
 * The assistant strip under My desk's head (R-Desk 2.1): each question opens Ask Credalent with it. No strip for a member
 * who may not ask (`useAskAssistant` is null). The strip applies nothing: a question only asks.
 */
export function DeskAgent() {
  const t = useTranslations('desk.agent');
  const ask = useAskAssistant();
  if (!ask) return null;
  return (
    <Agent
      prompt={t('prompt')}
      suggestions={QUESTIONS.map((id) => ({ id, label: t(id) }))}
      onSelect={(id) => ask(t(id as (typeof QUESTIONS)[number]))}
      tool="get_job_progress"
    />
  );
}
