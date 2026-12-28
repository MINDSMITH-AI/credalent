'use client';

import { DeletionStatusChange } from '@/features/ops/components/DeletionStatusChange.tsx';
import { PrivacyQueue, type PrivacyRow } from '@/features/ops/components/PrivacyQueue.tsx';
import { useDeletionStatusController } from '@/features/ops/hooks/useDeletionStatusController.ts';

export function PrivacyClient({ rows }: { rows: PrivacyRow[] }) {
  return <PrivacyQueue rows={rows} renderAction={(row, request) => <StatusClient row={row} request={request} />} />;
}

function StatusClient({ row, request }: { row: PrivacyRow; request: string }) {
  return <DeletionStatusChange request={request} view={useDeletionStatusController(row)} />;
}
