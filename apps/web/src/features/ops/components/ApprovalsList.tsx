'use client';

import type { Messages } from '@credalent/i18n';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { DataTable, type DataTableColumn } from '@credalent/ui';
import type { ReactNode } from 'react';
import type { PendingRow } from '../domain/workspaces.ts';

type Row = PendingRow & { waitingDays: number; decide: ReactNode };
type ColumnId = keyof Messages['ops']['approvals']['columns'];

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: ColumnId })[] = [
  { id: 'workspace', cell: (row) => row.name },
  { id: 'type', nowrap: true, cell: (row) => <TypeCell row={row} /> },
  { id: 'created', nowrap: true, cell: (row) => <CreatedCell row={row} /> },
  { id: 'waiting', numeric: true, nowrap: true, cell: (row) => <WaitingCell row={row} /> },
  { id: 'creator', cell: (row) => <CreatorCell row={row} /> },
  { id: 'decision', actions: true, cell: (row) => <div className="flex justify-end gap-1">{row.decide}</div> },
];

/**
 * Workspaces waiting for approval, oldest first (AIV-P2-039): name, type, created date, how long it has waited, and
 * the creator's email so the
 * operator can contact them, and the Approve and Reject cards (`decide`) for each. `failed` shows the load error.
 */
export function ApprovalsList({ rows, failed }: { rows: Row[]; failed?: { onRetry: () => void } }) {
  const t = useTranslations('ops.approvals');
  const tc = useTranslations('tableCards');
  const timeZone = useTimeZone();
  const columns = cells.map((column) => ({
    ...column,
    header: t(`columns.${column.id}`, { timeZone: zoneLabel(timeZone) }),
  }));
  return (
    <DataTable
      fill
      caption={t('caption')}
      columns={columns}
      rows={rows}
      stackBelow={{
        title: 'workspace',
        action: 'decision',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      getRowId={(row) => row.id}
      emptyMessage={t('empty')}
      {...(failed && { error: { message: t('error'), retryLabel: t('retry'), onRetry: failed.onRetry } })}
    />
  );
}

function TypeCell({ row }: { row: Row }) {
  const t = useTranslations('ops.workspaces');
  return t(`type.${row.type}`);
}

function CreatedCell({ row }: { row: Row }) {
  const t = useTranslations('ops.workspaces');
  return t('createdOn', { value: row.createdAt });
}

function CreatorCell({ row }: { row: Row }) {
  const t = useTranslations('ops.approvals');
  return row.creatorEmail ?? t('noCreator');
}

function WaitingCell({ row }: { row: Row }) {
  const t = useTranslations('ops.approvals');
  return <span className="tabular-nums">{t('waitingDays', { count: row.waitingDays })}</span>;
}
