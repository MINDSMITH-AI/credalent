'use client';

import { useAskAssistant } from '@/features/assistant';
import { Pool } from '@/features/pool/components/Pool.tsx';
import type { PoolPerson } from '@/features/pool/domain/pool.ts';

export function PoolClient({ people }: { people: PoolPerson[] }) {
  return <Pool people={people} onAsk={useAskAssistant() ?? undefined} />;
}
