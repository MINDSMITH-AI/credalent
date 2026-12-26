'use client';

import { SecondPersonRequests } from '@/features/ops/components/SecondPersonRequests.tsx';
import type { WaitingRequest } from '@/features/ops/domain/secondPerson.ts';
import { useSecondPersonController } from '@/features/ops/hooks/useSecondPersonController.ts';

/** The console home's requests waiting for a second person (AIV-P2-200); null when they could not be read. */
export function SecondPersonClient({ requests }: { requests: WaitingRequest[] | null }) {
  return <SecondPersonRequests {...useSecondPersonController(requests)} />;
}
