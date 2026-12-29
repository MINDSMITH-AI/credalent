'use client';

import { AppealDecision } from '@/features/ops/components/AppealDecision.tsx';
import { ListingDecision } from '@/features/ops/components/ListingDecision.tsx';
import { ModerationQueue } from '@/features/ops/components/ModerationQueue.tsx';
import type { AppealItem, QueueItem } from '@/features/ops/domain/moderation.ts';
import { useAppealDecisionController } from '@/features/ops/hooks/useAppealDecisionController.ts';
import { useListingDecisionController } from '@/features/ops/hooks/useListingDecisionController.ts';
import { useModerationQueueController } from '@/features/ops/hooks/useModerationQueueController.ts';

/** The queue with its filter, one decision card per flagged listing (AIV-P5-026) and one per appeal (AIV-P5-062). */
export function ModerationClient({
  items,
  appeals,
  emailOn,
}: {
  items: QueueItem[];
  appeals: AppealItem[];
  emailOn: boolean;
}) {
  const { onDecided, ...queue } = useModerationQueueController();
  return (
    <ModerationQueue
      items={items}
      appeals={appeals}
      {...queue}
      renderItem={(item) => <ListingDecisionClient item={item} emailOn={emailOn} onDecided={onDecided} />}
      renderAppeal={(item) => <AppealDecisionClient item={item} emailOn={emailOn} onDecided={onDecided} />}
    />
  );
}

function ListingDecisionClient({
  item,
  emailOn,
  onDecided,
}: {
  item: QueueItem;
  emailOn: boolean;
  onDecided: () => void;
}) {
  return <ListingDecision item={item} emailOn={emailOn} view={useListingDecisionController(item, onDecided)} />;
}

function AppealDecisionClient({
  item,
  emailOn,
  onDecided,
}: {
  item: AppealItem;
  emailOn: boolean;
  onDecided: () => void;
}) {
  return <AppealDecision item={item} emailOn={emailOn} view={useAppealDecisionController(item, onDecided)} />;
}
