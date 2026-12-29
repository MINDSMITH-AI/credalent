'use client';

import { CloseDeletion } from '@/features/ops/components/CloseDeletion.tsx';
import { DeletionStatusChange } from '@/features/ops/components/DeletionStatusChange.tsx';
import { EraseData, RerunErasure } from '@/features/ops/components/ErasureStart.tsx';
import { PrivacyQueue, type PrivacyRow } from '@/features/ops/components/PrivacyQueue.tsx';
import { useCloseDeletionController } from '@/features/ops/hooks/useCloseDeletionController.ts';
import { useDeletionStatusController } from '@/features/ops/hooks/useDeletionStatusController.ts';
import { useErasureController } from '@/features/ops/hooks/useErasureController.ts';
import { approveDeletion, rerunDeletion } from '@/features/ops/services/markDeletion.ts';

type Props = { row: PrivacyRow; request: string };

export function PrivacyClient({ rows }: { rows: PrivacyRow[] }) {
  return (
    <PrivacyQueue
      rows={rows}
      renderAction={(row, request) => (
        <div className="flex items-center justify-end gap-1">
          {row.approvable && <EraseClient row={row} request={request} />}
          {row.stuck && <RerunClient row={row} request={request} />}
          {row.changeable && <CloseClient row={row} request={request} />}
          {row.changeable && <StatusClient row={row} request={request} />}
        </div>
      )}
    />
  );
}

function EraseClient({ row, request }: Props) {
  return <EraseData request={request} total={row.total} view={useErasureController(row.requestId, approveDeletion)} />;
}

function RerunClient({ row, request }: Props) {
  return <RerunErasure request={request} view={useErasureController(row.requestId, rerunDeletion)} />;
}

function CloseClient({ row, request }: Props) {
  return <CloseDeletion request={request} view={useCloseDeletionController(row)} />;
}

function StatusClient({ row, request }: Props) {
  return <DeletionStatusChange request={request} view={useDeletionStatusController(row)} />;
}
