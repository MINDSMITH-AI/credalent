'use client';

// Events the relay stopped trying to send (AIV-P1-425, #1160): workspace, type, reason and time, never a payload. No
// artboard draws this page.
import { defaultLocale, formatDateTime } from '@credalent/i18n';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import { Button, Card, DataTable, Empty, type DataTableColumn } from '@credalent/ui';

export type ParkedRow = {
  workspaceId: string;
  workspaceName: string;
  schema: string;
  id: string;
  type: string;
  reason: string;
  occurredAt: Date;
};

// The relay stores English codes (packages/db/src/relay.ts); a code with no key shows as stored.
const REASONS = { 'send refused': 'sendRefused', 'no queue for event type': 'noQueue' } as const;

function SendAgain({ row, action }: { row: ParkedRow; action: (form: FormData) => Promise<void> }) {
  const t = useTranslations('ops.events');
  return (
    <form action={action}>
      <input type="hidden" name="workspaceId" value={row.workspaceId} />
      <input type="hidden" name="schema" value={row.schema} />
      <input type="hidden" name="id" value={row.id} />
      <Button type="submit" variant="secondary" aria-label={t('sendAgainLabel', { type: row.type })}>
        {t('sendAgain')}
      </Button>
    </form>
  );
}

const sendAgain = (action: (form: FormData) => Promise<void>) => (row: ParkedRow) => (
  <SendAgain row={row} action={action} />
);

export function ParkedEvents({ rows, action }: { rows: ParkedRow[]; action: (form: FormData) => Promise<void> }) {
  const t = useTranslations('ops.events');
  const reasons = useTranslations('ops.events.reasons');
  const zone = useTimeZone();
  if (rows.length === 0)
    return (
      <Card flush>
        <Empty level={2} title={t('empty')} />
      </Card>
    );
  const columns: DataTableColumn<ParkedRow>[] = [
    { id: 'workspace', header: t('columns.workspace'), cell: (row) => row.workspaceName },
    { id: 'type', header: t('columns.type'), cell: (row) => row.type },
    {
      id: 'reason',
      header: t('columns.reason'),
      cell: (row) => {
        const key = REASONS[row.reason as keyof typeof REASONS];
        return key ? reasons(key) : row.reason;
      },
    },
    {
      id: 'time',
      header: t('columns.time'),
      nowrap: true,
      cell: (row) => formatDateTime(row.occurredAt, defaultLocale, zone ?? 'UTC'),
    },
    { id: 'action', header: t('columns.action'), actions: true, cell: sendAgain(action) },
  ];
  return (
    // shortcut: every parked event is listed; page it (shared Pager, 10) when it outgrows a screen.
    <DataTable
      caption={t('title')}
      columns={columns}
      rows={rows}
      getRowId={(row) => `${row.schema}:${row.id}`}
      emptyMessage={t('empty')}
    />
  );
}
