'use client';

import { useState } from 'react';
import { ListingDecision } from '@/features/ops/components/ListingDecision.tsx';
import { ModerationQueue } from '@/features/ops/components/ModerationQueue.tsx';
import type { ModerationFilter, QueueItem } from '@/features/ops/domain/moderation.ts';
import { useListingDecisionController } from '@/features/ops/hooks/useListingDecisionController.ts';

/** The queue with its filter, and one decision card per flagged listing (AIV-P5-026). */
export function ModerationClient({ items, emailOn }: { items: QueueItem[]; emailOn: boolean }) {
  const [filter, setFilter] = useState<ModerationFilter>('all');
  const [done, setDone] = useState(false);
  return (
    <ModerationQueue
      items={items}
      filter={filter}
      onFilterChange={setFilter}
      done={done}
      renderItem={(item) => <ListingDecisionClient item={item} emailOn={emailOn} onDecided={() => setDone(true)} />}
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
