'use client';

import { useTranslations } from '@credalent/i18n/react';
import { DataTable, IconButton, Pager, type DataTableColumn } from '@credalent/ui';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { DeletedRow } from '../domain/removal.ts';
import { atNoon } from '../domain/invoices.ts';

const PAGE = 10;

const columnsOf = ({
  t,
  whatHeader,
  open,
  onToggle,
  renderRestore,
}: {
  t: ReturnType<typeof useTranslations<'ops.deleted'>>;
  whatHeader: string;
  open: string | null;
  onToggle: (id: string | null) => void;
  renderRestore: (row: DeletedRow) => ReactNode;
}): DataTableColumn<DeletedRow>[] => [
  {
    id: 'name',
    header: t('columns.name'),
    cell: (row) =>
      row.href ? (
        <Link href={row.href as Route} className="font-bold text-text underline-offset-4 hover:underline">
          {row.name}
        </Link>
      ) : (
        <span className="font-bold text-text">{row.name}</span>
      ),
  },
  { id: 'what', header: whatHeader, nowrap: true, cell: (row) => row.what },
  { id: 'at', header: t('columns.at'), nowrap: true, cell: (row) => t('on', { date: atNoon(row.at.slice(0, 10)) }) },
  { id: 'by', header: t('columns.by'), nowrap: true, cell: (row) => row.by ?? t('unknown') },
  {
    id: 'actions',
    header: t('columns.actions'),
    actions: true,
    cell: (row) => (
      <div className="flex justify-end gap-1">
        {renderRestore(row)}
        <IconButton
          label={t('why')}
          aria-label={t('whyLabel', { name: row.name })}
          aria-expanded={open === row.id}
          onClick={() => onToggle(open === row.id ? null : row.id)}
          icon={
            open === row.id ? (
              <ChevronUp aria-hidden="true" className="size-4" />
            ) : (
              <ChevronDown aria-hidden="true" className="size-4" />
            )
          }
        />
      </div>
    ),
  },
];

/**
 * The soft-deleted plans or subscriptions (AIV-P2-240): who and when on the row, why behind the arrow. On no artboard
 * (a deviation, also in the PR body): drawn as the console's other tables, 10 a page.
 */
export function DeletedList({
  rows,
  caption,
  whatHeader,
  renderRestore,
}: {
  rows: DeletedRow[];
  caption: string;
  whatHeader: string;
  renderRestore: (row: DeletedRow) => ReactNode;
}) {
  const t = useTranslations('ops.deleted');
  const tp = useTranslations('pager');
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE, (at + 1) * PAGE);
  return (
    <DataTable
      caption={caption}
      columns={columnsOf({ t, whatHeader, open, onToggle: setOpen, renderRestore })}
      rows={shown}
      getRowId={(row) => row.id}
      emptyMessage={t('empty')}
      renderDetails={(row) =>
        row.id === open && <p className="text-body text-text">{t('reason', { reason: row.reason })}</p>
      }
      footer={
        pages > 1 && (
          <Pager
            page={at}
            pages={pages}
            onPage={setPage}
            summary={tp('summary', { from: at * PAGE + 1, to: at * PAGE + shown.length, total: rows.length })}
            label={tp('label')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: at + 1, pages })}
          />
        )
      }
    />
  );
}
