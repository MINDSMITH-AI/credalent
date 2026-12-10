'use client';

import { ListingDecision } from '@/features/ops/components/ListingDecision.tsx';
import { ModerationQueue } from '@/features/ops/components/ModerationQueue.tsx';
import type { QueueItem } from '@/features/ops/domain/moderation.ts';
import { useListingDecisionController } from '@/features/ops/hooks/useListingDecisionController.ts';
import { useModerationQueueController } from '@/features/ops/hooks/useModerationQueueController.ts';

/** The queue with its filter, and one decision card per flagged listing (AIV-P5-026). */
export function ModerationClient({ items, emailOn }: { items: QueueItem[]; emailOn: boolean }) {
  const { onDecided, ...queue } = useModerationQueueController();
  return (
    <ModerationQueue
      items={items}
      {...queue}
      renderItem={(item) => <ListingDecisionClient item={item} emailOn={emailOn} onDecided={onDecided} />}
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
