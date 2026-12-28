'use client';

// The deletion request queue (AIV-P1-404, #1219), ported from APrivacy.dc.html: Request, From, Data held by, Status and
// Due only. Not ported, each for a reason:
// - The "From" email: every row reads "Candidate · …" and three characters of the request id (ADR-012 point 7).
// - "Export my data" and "Correct my data" requests, "Identity verified", "Waiting for identity check" and "With the
//   workspace": AIV-P5-061 (#1371).
// - "Open" with its preview and "Delete across N workspaces": nothing is erased from here (AIV-P1-406); an operator
//   only records where a request stands, as the runbook says.
// - "Data held by" names the one workspace: a request belongs to one; age, "Due soon", progress and the Completed list
//   are AIV-P5-018 (#299).
// - The person's opaque id under the request is not drawn: the runbook needs it to find the records.
// - The sidebar item carries no count: only Support's does. No search box, "Synthetic demo data" chip or assistant
//   panel: the console frame has none (AIV-P1-335).
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, Chip, DataTable, Empty, type DataTableColumn } from '@credalent/ui';
import { AlertTriangle, Check, CircleDot, Clock } from 'lucide-react';
import type { ReactNode } from 'react';
import { requestEnding, type DeletionRow } from '../domain/privacy.ts';

export type PrivacyRow = DeletionRow & { handledByName: string | null };

const STATUS_LOOK = {
  open: { tone: 'info', Icon: CircleDot },
  in_progress: { tone: 'warn', Icon: Clock },
  done: { tone: 'ok', Icon: Check },
} as const;

const ending = (row: PrivacyRow) => requestEnding(row.requestId);

function RequestCell({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  const format = useFormatter();
  return (
    <span className="flex flex-col">
      <span className="font-bold text-text">{t('deleteData')}</span>
      <span className="text-meta text-text-2">{t('requestId', { id: row.requestId })}</span>
      <span className="text-meta text-text-2">{t('personId', { id: row.personId })}</span>
      <span className="text-meta text-text-2">
        {t('asked', { date: format.dateTime(row.requestedAt, 'fullDate') })}
      </span>
    </span>
  );
}

function StatusCell({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  const { tone, Icon } = STATUS_LOOK[row.status];
  return (
    <span className="flex flex-col items-start gap-1">
      <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
        {t(`status.${row.status}`)}
      </Chip>
      {row.handledByName && <span className="text-meta text-text-2">{t('setBy', { name: row.handledByName })}</span>}
    </span>
  );
}

function DueCell({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  const format = useFormatter();
  return (
    <span className="flex flex-col items-start gap-1">
      <span>{format.dateTime(row.dueAt, 'fullDate')}</span>
      {row.overdue ? (
        <Chip tone="err" icon={<AlertTriangle aria-hidden="true" />}>
          {t('overdue')}
        </Chip>
      ) : (
        row.status !== 'done' && <span className="text-meta text-text-2">{t('dueIn', { days: row.daysLeft })}</span>
      )}
    </span>
  );
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const requestColumn = { id: 'request', cell: (row: PrivacyRow) => <RequestCell row={row} /> };
const statusColumn = { id: 'status', cell: (row: PrivacyRow) => <StatusCell row={row} /> };
const dueColumn = { id: 'due', nowrap: true, cell: (row: PrivacyRow) => <DueCell row={row} /> };

export function PrivacyQueue({
  rows,
  renderAction,
}: {
  rows: PrivacyRow[];
  renderAction: (row: PrivacyRow, request: string) => ReactNode;
}) {
  const t = useTranslations('ops.privacy');
  if (rows.length === 0)
    return (
      <Card flush>
        <Empty level={2} title={t('empty')} />
      </Card>
    );
  const columns: DataTableColumn<PrivacyRow>[] = [
    { ...requestColumn, header: t('columns.request') },
    { id: 'from', header: t('columns.from'), nowrap: true, cell: (row) => t('from', { ending: ending(row) }) },
    { id: 'heldBy', header: t('columns.heldBy'), cell: (row) => row.workspaceName },
    { ...statusColumn, header: t('columns.status') },
    { ...dueColumn, header: t('columns.due') },
    {
      id: 'action',
      header: t('columns.action'),
      actions: true,
      cell: (row) => renderAction(row, t('from', { ending: ending(row) })),
    },
  ];
  return (
    // shortcut: the whole queue is listed; page it (shared Pager, 10) when it outgrows a screen.
    <DataTable
      caption={t('title')}
      columns={columns}
      rows={rows}
      getRowId={(row) => row.requestId}
      emptyMessage={t('empty')}
    />
  );
}
