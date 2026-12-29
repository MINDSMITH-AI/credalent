'use client';

import { CloseDeletion } from '@/features/ops/components/CloseDeletion.tsx';
import { CloseCorrection, DataRequestStart } from '@/features/ops/components/DataRequestStart.tsx';
import { DeletionStatusChange } from '@/features/ops/components/DeletionStatusChange.tsx';
import { EraseData, RerunErasure } from '@/features/ops/components/ErasureStart.tsx';
import { PrivacyQueue, type PrivacyRow } from '@/features/ops/components/PrivacyQueue.tsx';
import { useCloseDeletionController } from '@/features/ops/hooks/useCloseDeletionController.ts';
import {
  useCloseCorrectionController,
  useDataRequestController,
} from '@/features/ops/hooks/useDataRequestController.ts';
import { useDeletionStatusController } from '@/features/ops/hooks/useDeletionStatusController.ts';
import { useErasureController } from '@/features/ops/hooks/useErasureController.ts';
import { approveDeletion, rerunDeletion } from '@/features/ops/services/markDeletion.ts';
import { prepareExport, sendCorrection } from '@/features/ops/services/dataRequest.ts';

type Props = { row: Exclude<PrivacyRow, { kind: 'export' | 'correct' }>; request: string };
type DataRow = Extract<PrivacyRow, { kind: 'export' | 'correct' }>;

export function PrivacyClient({ rows }: { rows: PrivacyRow[] }) {
  return (
    <PrivacyQueue
      rows={rows}
      renderAction={(row, request) =>
        row.kind ? (
          <div className="flex items-center justify-end gap-1">
            {row.status === 'verified' && <DataClient row={row} request={request} />}
            {row.kind === 'correct' && <CloseCorrectionClient row={row} request={request} />}
          </div>
        ) : (
          <div className="flex items-center justify-end gap-1">
            {row.approvable && <EraseClient row={row} request={request} />}
            {row.stuck && <RerunClient row={row} request={request} />}
            {row.changeable && <CloseClient row={row} request={request} />}
            {row.changeable && <StatusClient row={row} request={request} />}
          </div>
        )
      }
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

function DataClient({ row, request }: { row: DataRow; request: string }) {
  return (
    <DataRequestStart
      kind={row.kind}
      request={request}
      total={row.total}
      view={useDataRequestController(row.requestId, row.kind === 'correct' ? sendCorrection : prepareExport)}
    />
  );
}

function CloseCorrectionClient({ row, request }: { row: DataRow; request: string }) {
  return <CloseCorrection request={request} view={useCloseCorrectionController(row.requestId)} />;
}
