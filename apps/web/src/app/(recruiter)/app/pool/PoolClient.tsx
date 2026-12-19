'use client';

import { useAskAssistant } from '@/features/assistant';
import { Pool } from '@/features/pool/components/Pool.tsx';
import { usePoolController } from '@/features/pool/hooks/usePoolController.ts';
import type { PoolPerson } from '@/features/pool/domain/pool.ts';

export function PoolClient({ people }: { people: PoolPerson[] }) {
  return <Pool people={people} paging={usePoolController(people)} onAsk={useAskAssistant() ?? undefined} />;
}
