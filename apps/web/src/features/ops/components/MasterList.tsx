'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  DataTable,
  IconButton,
  Menu,
  Pager,
  RowActions,
  ToolbarSearch,
  ToolbarSelect,
  type DataTableColumn,
} from '@credalent/ui';
import { ArchiveRestore, ArrowRightLeft, Check, Copy, Ellipsis, Pencil } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { EditorViewModel, EntryStatus } from '../domain/catalogueEditor.ts';
import { STATUS_FILTERS, type MasterListModel } from '../domain/masterData.ts';
import { EntryStatusBadge } from './CatalogueEditor.tsx';

/*
 * The one list layout of master data (owner's mockup docs/01-design/artboards/master-data/skills-list.png, AIV-P1-683):
 * search, status and a list filter above the table, the table, then "Showing 1–10 of N" and the pages, all in one card.
 * Deviations from the mockup:
 * - "Code" is "Key" (one name per thing, the catalogue's own key); Active/Inactive are the lifecycle words (Live, Draft,
 *   Deprecated, Archived) with their icons, and the status filter offers the same four.
 * - Search and filters are the table's own toolbar (label inside each select), the pages the shared Pager (Previous, "Page N
 *   of M", Next) and, below 768 px, each row a card (stackBelow), as every list; 10 a page, paged in the browser.
 * - Add <thing> is the one primary, in the footer bar fixed to the window's bottom (owner, 19 Dec 2026), not in the header.
 * - The pencil is the shared RowActions and the ⋯ menu the shared Menu (Change state…, Copy key); nothing is deleted
 *   (an entry leaves by its state). An archived row has Restore instead (AIV-P2-244).
 * - Lists without a list filter (all but Skills) show search and status only.
 */

export type MasterListKind = 'job-types' | 'competencies' | 'families' | 'industry-packs' | 'skills' | 'kit';

export const keyText = (value: string) => <span className="font-mono text-meta text-text-2">{value}</span>;
export const strong = (value: ReactNode) => <span className="text-body font-bold text-text">{value}</span>;

/** The status column, then the row's actions (header read, not drawn); an archived row's only one is Restore. */
export const statusAndActions = <Row extends { status: EntryStatus }>(
  t: ReturnType<typeof useTranslations<'ops.catalogue'>>,
  actions: ((row: Row) => ReactNode) | undefined,
): DataTableColumn<Row>[] => [
  { id: 'status', header: t('columns.status'), nowrap: true, cell: (row) => <EntryStatusBadge status={row.status} /> },
  ...(actions
    ? [
        {
          id: 'actions',
          header: t('columns.actions'),
          actions: true,
          cell: (row: Row) => actions(row),
        },
      ]
    : []),
];

/**
 * A row's Edit (a pencil to its page, or a button for a dialog form) and its ⋯ menu: Change state… and Copy key.
 * Nothing is deleted: an entry leaves by a state change.
 */
export function ListRowActions({
  name,
  entryKey,
  edit,
  onState,
  archived,
  view,
}: {
  name: string;
  /** The key Copy key copies; a kit's competency has none. */
  entryKey?: string;
  edit?: { href: string } | { onClick: () => void } | undefined;
  onState: () => void;
  /** An archived row offers only Restore, which opens the same state dialog. */
  archived: boolean;
  view: EditorViewModel;
}) {
  const t = useTranslations('ops.catalogue');
  const copied = entryKey !== undefined && view.copiedKey === entryKey;
  const editName = t('editor.editNamed', { name });
  const pencil = <Pencil aria-hidden="true" className="size-4" />;
  if (archived)
    return (
      !view.readOnly && (
        <div className="flex justify-end">
          <Button size="compact" aria-label={t('list.restoreNamed', { name })} onClick={onState}>
            <ArchiveRestore aria-hidden="true" className="size-4" />
            {t('editor.restore')}
          </Button>
        </div>
      )
    );
  // A role that may only read gets no Edit and no Change state (their pages and actions answer 403); Copy key stays.
  if (view.readOnly && entryKey === undefined) return null;
  return (
    <div className="flex items-center justify-end gap-1">
      {edit && !view.readOnly && (
        <RowActions
          actions={[
            'href' in edit
              ? { id: 'edit', label: editName, icon: pencil, link: <Link href={edit.href as Route} /> }
              : { id: 'edit', label: editName, icon: pencil, onClick: edit.onClick },
          ]}
        />
      )}
      <Menu
        trigger={
          <IconButton label={t('list.more', { name })} icon={<Ellipsis aria-hidden="true" className="size-4" />} />
        }
        items={[
          ...(view.readOnly
            ? []
            : [
                {
                  id: 'state',
                  label: t('list.changeState'),
                  icon: <ArrowRightLeft aria-hidden="true" className="size-4" />,
                  onSelect: onState,
                },
              ]),
          ...(entryKey
            ? [
                {
                  id: 'copy',
                  label: copied ? t('list.copied') : t('list.copyKey'),
                  icon: copied ? (
                    <Check aria-hidden="true" className="size-4" />
                  ) : (
                    <Copy aria-hidden="true" className="size-4" />
                  ),
                  onSelect: () => view.onCopyKey(entryKey),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

/** One list's card: its search and filters, its table and its pages. */
export function MasterList<Row>({
  kind,
  caption,
  columns,
  list,
  getRowId,
  filter,
  fill = false,
}: {
  kind: MasterListKind;
  caption: string;
  columns: DataTableColumn<Row>[];
  list: MasterListModel<Row>;
  getRowId: (row: Row) => string;
  /** The list's own filter (Skills: category); '' is all. */
  filter?: { label: string; all: string; options: { value: string; label: string }[] } | undefined;
  /** The page holds this list and nothing under it: only its rows scroll (DataTable `fill`). */
  fill?: boolean;
}) {
  const t = useTranslations('ops.catalogue');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const noun = (count: number) => t(`list.nouns.${kind}`, { count });
  return (
    <DataTable
      fill={fill}
      // The search and filters are the table's own toolbar, inside its card: a block of their own above it cost the
      // list two rows (owner, 27 Dec 2026).
      toolbar={
        <fieldset aria-label={t('list.filters')} className="flex min-w-0 flex-wrap items-center gap-3">
          <ToolbarSearch
            label={t(`list.search.${kind}`)}
            value={list.query}
            onChange={(e) => list.onFilter({ query: e.target.value })}
          />
          <ToolbarSelect
            label={t('list.status')}
            value={list.status}
            onValueChange={(value) => list.onFilter({ status: STATUS_FILTERS.find((s) => s === value) ?? '' })}
            options={[
              { value: '', label: t('list.allStatuses') },
              ...STATUS_FILTERS.map((s) => ({
                value: s,
                label: s === 'inactive' ? t('list.inactive') : t(`editor.status.${s === 'published' ? 'live' : s}`),
              })),
            ]}
          />
          {filter && (
            <ToolbarSelect
              label={filter.label}
              value={list.extra}
              onValueChange={(value) => list.onFilter({ extra: value })}
              options={[{ value: '', label: filter.all }, ...filter.options]}
            />
          )}
        </fieldset>
      }
      caption={caption}
      columns={columns}
      rows={list.rows}
      getRowId={getRowId}
      // An empty list says so; a filter that finds nothing says it matched nothing.
      emptyMessage={t(list.query.trim() || list.status || list.extra ? 'list.noMatch' : 'list.empty', {
        noun: noun(2),
      })}
      stackBelow={{
        title: columns[0]?.id ?? 'name',
        action: 'actions',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      footer={
        list.total > 0 && (
          <Pager
            page={list.page - 1}
            pages={list.pageCount}
            onPage={(p) => list.onPage(p + 1)}
            summary={tp('summary', { from: list.from, to: list.to, total: list.total })}
            label={tp('label')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: list.page, pages: list.pageCount })}
          />
        )
      }
    />
  );
}
