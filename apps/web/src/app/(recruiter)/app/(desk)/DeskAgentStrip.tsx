'use client';

import { useAskAssistant } from '@/features/assistant';
import { DeskAgent } from '@/features/desk/components/DeskAgent.tsx';

/** The desk's assistant strip, drawn only for a member who may ask (the shell provides `useAskAssistant`, else null). */
export function DeskAgentStrip() {
  const ask = useAskAssistant();
  return ask && <DeskAgent onAsk={ask} />;
}
