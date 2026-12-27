'use client';

// The website's role requests (AIV-P5-016). No artboard draws it (the ticket's design update, 22 Nov 2026): the console's
// page header, the shared FilterTabs, one DataTable with a row's note behind its arrow, and the shared Pager.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { ROLE_REQUEST_STATUSES, type RoleRequestRecord, type RoleRequestStatus } from '@credalent/ops';
import { DataTable, FilterTabs, IconButton, Pager, SuccessBanner, type DataTableColumn } from '@credalent/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ROLE_REQUEST_PAGE_SIZE, roleRequestsHref, type RoleRequestList } from '../domain/roleRequests.ts';

type Props = {
  list: RoleRequestList;
  openId: string | null;
  onOpen: (id: string | null) => void;
  done: 'handled' | 'declined' | null;
  onFilterChange: (filter: RoleRequestStatus) => void;
  renderActions: (request: RoleRequestRecord) => ReactNode;
};

type Row = RoleRequestRecord & { received: string; arrow: ReactNode; actions: ReactNode };

function DetailsArrow({
  row,
  open,
  onOpen,
}: {
  row: RoleRequestRecord;
  open: boolean;
  onOpen: (id: string | null) => void;
}) {
  const t = useTranslations('ops.requests');
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <IconButton
      variant="ghost"
      label={t(open ? 'hide' : 'show')}
      aria-label={t(open ? 'hideFor' : 'showFor', { role: row.role, email: row.email })}
      aria-expanded={open}
      icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
      onClick={() => onOpen(open ? null : row.id)}
    />
  );
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: Record<
  'role' | 'name' | 'email' | 'received' | 'arrow' | 'actions',
  Omit<DataTableColumn<Row>, 'header'>
> = {
  role: { id: 'role', cell: (row) => <span className="block max-w-64 truncate font-bold text-text">{row.role}</span> },
  name: { id: 'name', cell: (row) => <span className="block max-w-40 truncate">{row.name}</span> },
  email: { id: 'email', cell: (row) => <span className="block max-w-56 truncate">{row.email}</span> },
  received: { id: 'received', nowrap: true, cell: (row) => row.received },
  arrow: { id: 'details', actions: true, cell: (row) => row.arrow },
  actions: { id: 'actions', nowrap: true, cell: (row) => row.actions },
};

export function RoleRequestsList({ list, openId, onOpen, done, onFilterChange, renderActions }: Props) {
  const t = useTranslations('ops.requests');
  const tp = useTranslations('pager');
  const zone = zoneLabel(useTimeZone());
  const { filter, page, counts, rows } = list;
  const shown: Row[] = rows.map((row) => ({
    ...row,
    received: t('received', { at: row.receivedAt, zone }),
    arrow: <DetailsArrow row={row} open={row.id === openId} onOpen={onOpen} />,
    actions: filter === 'open' ? renderActions(row) : null,
  }));
  const headers = {
    role: t('columns.role'),
    name: t('columns.name'),
    email: t('columns.email'),
    received: t('columns.received'),
  };
  const columns: DataTableColumn<Row>[] = [
    ...(['role', 'name', 'email', 'received'] as const).map((id) => ({ ...cells[id], header: headers[id] })),
    { ...cells.arrow, header: t('columns.details') },
    ...(filter === 'open' ? [{ ...cells.actions, header: t('columns.actions') }] : []),
  ];
  const pages = Math.ceil(counts[filter] / ROLE_REQUEST_PAGE_SIZE);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <FilterTabs
        label={t('filterLabel')}
        value={filter}
        onValueChange={(value) => onFilterChange(value as RoleRequestStatus)}
        tabs={ROLE_REQUEST_STATUSES.map((id) => ({ value: id, label: t(`filters.${id}`), count: counts[id] }))}
      />
      <SuccessBanner>{done && t(done === 'handled' ? 'handled' : 'declinedDone')}</SuccessBanner>
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={shown}
        getRowId={(row) => row.id}
        renderDetails={(row) =>
          row.id === openId && (
            <div className="flex flex-col gap-1 text-body wrap-anywhere text-text">
              {/* In full here: a long one is cut in its row. */}
              <p className="font-bold">{row.role}</p>
              <p>{`${row.name}, ${row.email}`}</p>
              <p className="whitespace-pre-wrap">{row.note === null ? t('noNote') : `${t('note')}: ${row.note}`}</p>
            </div>
          )
        }
        emptyMessage={t(`empty.${filter}`)}
        footer={
          pages > 1 && (
            <Pager
              page={page - 1}
              pages={pages}
              hrefFor={(to) => roleRequestsHref(filter, to + 1)}
              renderLink={(href, props) => <Link href={href as Route} {...props} />}
              summary={tp('summary', {
                from: (page - 1) * ROLE_REQUEST_PAGE_SIZE + 1,
                to: (page - 1) * ROLE_REQUEST_PAGE_SIZE + rows.length,
                total: counts[filter],
              })}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page, pages })}
            />
          )
        }
      />
    </div>
  );
}
