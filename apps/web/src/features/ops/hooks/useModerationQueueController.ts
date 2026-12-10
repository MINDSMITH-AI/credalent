import { useState } from 'react';
import type { ModerationFilter } from '../domain/moderation.ts';

/** The moderation queue's filter tab, and whether a decision was recorded on this page (AIV-P5-026). */
export function useModerationQueueController() {
  const [filter, setFilter] = useState<ModerationFilter>('all');
  const [done, setDone] = useState(false);
  return { filter, onFilterChange: setFilter, done, onDecided: () => setDone(true) };
}
