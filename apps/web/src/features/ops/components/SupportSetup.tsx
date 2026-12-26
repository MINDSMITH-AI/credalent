'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Breadcrumb, DataTable, IconButton, PageHeader, Pager, type DataTableColumn } from '@credalent/ui';
import { SUPPORT_SECTIONS } from '@credalent/workspaces';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';
import { SETUP_PAGE_SIZE, type SetupCell, type SetupColumn, type SetupRow, type SetupTable } from '../domain/setup.ts';

// The read-only view of a workspace's setup during approved support access (AIV-P5-083, ADR-030). No artboard draws it:
// the console's page header and breadcrumb, one link per section and one DataTable with the shared Pager (AGENTS.md 4).
// Sections and pages are plain links, not prefetched: each read is audited, so nothing is read before it is asked for.

/** The arrow at a row's end: opens what would not fit on its one line, as in the audit log. */
const detailsColumn = (
  header: string,
  words: (open: boolean, row: SetupRow) => { label: string; name: string },
  openId: string | null,
  onOpen: (id: string | null) => void,
): DataTableColumn<SetupRow> => ({
  id: 'details',
  header,
  actions: true,
  cell: (row) => {
    if (!row.details) return null;
    const open = row.id === openId;
    const Icon = open ? ChevronDown : ChevronRight;
    const { label, name } = words(open, row);
    return (
      <IconButton
        variant="ghost"
        label={label}
        aria-label={name}
        aria-expanded={open}
        icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
        onClick={() => onOpen(open ? null : row.id)}
      />
    );
  },
});

export function SupportSetup({
  workspace,
  until,
  table,
  page,
}: {
  workspace: { id: string; name: string };
  until: Date;
  table: SetupTable;
  page: number;
}) {
  const t = useTranslations('ops.supportSetup');
  const tp = useTranslations('pager');
  const zone = zoneLabel(useTimeZone());
  const [openId, setOpenId] = useState<string | null>(null);
  const { section, rows } = table;
  const base = `/ops/workspaces/${workspace.id}/setup` as const;
  const href = (to: string, at = 1) => `${base}?section=${to}${at > 1 ? `&page=${at}` : ''}` as Route;

  const show = (cell: SetupCell | undefined) => {
    if (cell === null || cell === undefined || cell === '') return t('none');
    if (typeof cell === 'boolean') return cell ? t('yes') : t('no');
    if (cell instanceof Date) return t('at', { at: cell, zone });
    if (typeof cell !== 'object') return String(cell);
    if ('code' in cell) return t(`values.${cell.code}`);
    if ('setting' in cell) return t(`settings.${cell.setting}`);
    return cell.name ? t('namedRound', { number: cell.round, name: cell.name }) : t('round', { number: cell.round });
  };
  // A column with nothing, or "No", on every row is left out and said once above the table (AGENTS.md 4).
  const every = (id: SetupColumn, test: (cell: SetupCell | undefined) => boolean) =>
    rows.length > 0 && rows.every((row) => test(row.cells[id]));
  const empty = table.columns.filter((id) => every(id, (cell) => cell === null || cell === undefined || cell === ''));
  const allNo = table.columns.filter((id) => every(id, (cell) => cell === false));
  const kept = table.columns.filter((id) => !empty.includes(id) && !allNo.includes(id));
  const columns: DataTableColumn<SetupRow>[] = kept.map((id) => ({
    id,
    header: t(`columns.${id}`),
    nowrap: true,
    cell: (row) => show(row.cells[id]),
  }));
  if (rows.some((row) => row.details))
    columns.push(
      detailsColumn(
        t('columns.details'),
        (open, row) => ({
          label: t(open ? 'hide' : 'show'),
          name: t(open ? 'hideFor' : 'showFor', {
            name: String(show(row.cells.jobTitle ?? row.cells.name ?? row.cells.email)),
          }),
        }),
        openId,
        setOpenId,
      ),
    );

  const pages = Math.max(1, Math.ceil(rows.length / SETUP_PAGE_SIZE));
  const at = Math.min(page, pages);
  const shown = rows.slice((at - 1) * SETUP_PAGE_SIZE, at * SETUP_PAGE_SIZE);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb')}
            items={[
              <Link key="1" href="/ops/workspaces">
                {t('workspaces')}
              </Link>,
              <Link key="2" href={`/ops/workspaces/${workspace.id}`}>
                {workspace.name}
              </Link>,
              t('title'),
            ]}
          />
        }
        title={t('title')}
        description={t('intro', { until, zone })}
      />
      <div className="flex min-w-0 flex-col gap-3">
        <nav aria-label={t('sectionsLabel')} className="flex flex-wrap gap-1 border-b border-border">
          {SUPPORT_SECTIONS.map((id) => (
            <Link
              key={id}
              href={href(id)}
              prefetch={false}
              aria-current={id === section ? 'page' : undefined}
              className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-label font-bold text-text-2 hover:text-text aria-[current=page]:border-brand aria-[current=page]:text-brand-text"
            >
              {t(`sections.${id}`)}
            </Link>
          ))}
        </nav>
        {[
          ...empty.map((id) => t('absent', { column: t(`columns.${id}`) })),
          ...allNo.map((id) => t('absentNo', { column: t(`columns.${id}`) })),
          ...(section === 'emails' ? [t('newest')] : []),
        ].map((line) => (
          <p key={line} className="text-meta text-text-2">
            {line}
          </p>
        ))}
        <DataTable
          caption={t(`sections.${section}`)}
          columns={columns}
          rows={shown}
          getRowId={(row) => row.id}
          renderDetails={(row) =>
            row.id === openId && <p className="text-body whitespace-pre-wrap text-text">{row.details}</p>
          }
          emptyMessage={t('empty')}
          footer={
            pages > 1 && (
              <Pager
                page={at - 1}
                pages={pages}
                hrefFor={(to) => href(section, to + 1)}
                renderLink={(to, props) => <Link href={to as Route} prefetch={false} {...props} />}
                summary={tp('summary', {
                  from: (at - 1) * SETUP_PAGE_SIZE + 1,
                  to: (at - 1) * SETUP_PAGE_SIZE + shown.length,
                  total: rows.length,
                })}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: at, pages })}
              />
            )
          }
        />
      </div>
    </>
  );
}
