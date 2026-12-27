'use client';

import { AskToJoinList, type AskToJoinLabels } from '@/features/members/components/AskToJoinList.tsx';
import type { AskOffer } from '@/features/members/domain/join.ts';
import { useAskToJoinController } from '@/features/members/hooks/useAskToJoinController.ts';

/** The workspaces a person with no workspace may ask to join (AIV-P2-218). */
export function AskToJoin({ offers, labels }: { offers: AskOffer[]; labels: AskToJoinLabels }) {
  return <AskToJoinList {...useAskToJoinController(offers)} labels={labels} />;
}
