'use client';

import { HandOverCard } from '@/features/members/components/HandOverCard.tsx';
import type { HandOverCard as HandOverData } from '@/features/members/domain/members.ts';
import { useHandOverController } from '@/features/members/hooks/useHandOverController.ts';

/** "Hand over the workspace" under the roles table (AIV-P2-206, R-Roles artboard). */
export function HandOverClient({ card }: { card: HandOverData }) {
  return <HandOverCard {...useHandOverController(card)} />;
}
