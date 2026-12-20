'use client';

import { PracticalFactsPanel } from '@/features/evidence-profile/components/PracticalFactsPanel.tsx';
import type { PracticalFactsData } from '@/features/evidence-profile/domain/practicalFacts.ts';
import { usePracticalFactsController } from '@/features/evidence-profile/hooks/usePracticalFactsController.ts';

/** "Practical facts" (AIV-P2-163): the application's facts, and their dialog for admins and recruiters. */
export function ProfileFacts({ data }: { data: PracticalFactsData }) {
  return <PracticalFactsPanel data={data} view={usePracticalFactsController(data)} />;
}
