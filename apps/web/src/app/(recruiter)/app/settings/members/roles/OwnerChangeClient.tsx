'use client';

import { OwnerChangeCard } from '@/features/members/components/OwnerChangeCard.tsx';
import type { OwnerChangeNotice } from '@/features/members/domain/members.ts';
import { useOwnerChangeController } from '@/features/members/hooks/useOwnerChangeController.ts';

/** "Stop this change" above the hand-over, for the owner a change of owner names (AIV-P2-205). */
export function OwnerChangeClient({ change }: { change: OwnerChangeNotice | null }) {
  return <OwnerChangeCard {...useOwnerChangeController(change)} />;
}
