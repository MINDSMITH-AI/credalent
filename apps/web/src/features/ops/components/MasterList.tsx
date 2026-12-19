'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, DataTable, IconButton, Input, Menu, RowActions, Select, type DataTableColumn } from '@credalent/ui';
import { ArrowRightLeft, Check, ChevronLeft, ChevronRight, Copy, Ellipsis, Pencil, Search } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { EditorViewModel, EntryStatus } from '../domain/catalogueEditor.ts';
import { pageNumbers, STATUS_FILTERS, type MasterListModel } from '../domain/masterData.ts';
import { EntryStatusBadge } from './CatalogueEditor.tsx';

/*
 * The one list layout of master data (owner's mockup docs/01-design/artboards/master-data/skills-list.png, AIV-P1-683):
 * search, status and a list filter above the table, the table, then "Showing 1–10 of N" and the pages, all in one card.
 * Deviations from the mockup:
 * - "Code" is "Key" (one name per thing, the catalogue's own key); Active/Inactive are the lifecycle words (Live, Draft,
 *   Deprecated, Archived) with their icons, and the status filter offers the same four.
 * - Rows are a little taller and page buttons 44 px: controls keep the 44 px target (36 px inside the table, DESIGN.md).
 * - Add <thing> is the one primary, in the footer bar fixed to the window's bottom (owner, 19 Dec 2026), not in the header.
 * - The pencil is the shared RowActions and the ⋯ menu the shared Menu (Change state…, Copy key); nothing is deleted
 *   (an entry leaves by its state).
 * - Lists without a list filter (all but Skills) show search and status only.
 */

export type MasterListKind =
  'job-types' | 'competencies' | 'families' | 'industry-packs' | 'skills' | 'regions' | 'kit';

export const keyText = (value: string) => <span className="font-mono text-meta text-text-2">{value}</span>;
export const strong = (value: ReactNode) => <span className="text-body font-bold text-text">{value}</span>;

/** The status column, then the row's actions under a drawn "Actions" header (skills-list.png); an archived row has none. */
export const statusAndActions = <Row extends { status: EntryStatus }>(
  t: ReturnType<typeof useTranslations<'ops.catalogue'>>,
  actions: ((row: Row) => ReactNode) | undefined,
): DataTableColumn<Row>[] => [
  { id: 'status', header: t('columns.status'), cell: (row) => <EntryStatusBadge status={row.status} /> },
  ...(actions
    ? [
        {
          id: 'actions',
          header: t('columns.actions'),
          width: '1%',
          cell: (row: Row) => row.status !== 'archived' && actions(row),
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
  view,
}: {
  name: string;
  /** The key Copy key copies; a kit's competency has none. */
  entryKey?: string;
  edit?: { href: string } | { onClick: () => void } | undefined;
  onState: () => void;
  view: EditorViewModel;
}) {
  const t = useTranslations('ops.catalogue');
  const copied = entryKey !== undefined && view.copiedKey === entryKey;
  const editName = t('editor.editNamed', { name });
  const pencil = <Pencil aria-hidden="true" className="size-4" />;
  return (
    <div className="flex items-center justify-end gap-1">
      {edit && (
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
          {
            id: 'state',
            label: t('list.changeState'),
            icon: <ArrowRightLeft aria-hidden="true" className="size-4" />,
            onSelect: onState,
          },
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
}: {
  kind: MasterListKind;
  caption: string;
  columns: DataTableColumn<Row>[];
  list: MasterListModel<Row>;
  getRowId: (row: Row) => string;
  /** The list's own filter (Skills: category); '' is all. */
  filter?: { label: string; all: string; options: { value: string; label: string }[] } | undefined;
}) {
  const t = useTranslations('ops.catalogue');
  const noun = (count: number) => t(`list.nouns.${kind}`, { count });
  return (
    <DataTable
      caption={caption}
      columns={columns}
      rows={list.rows}
      getRowId={getRowId}
      // An empty list says so; a filter that finds nothing says it matched nothing.
      emptyMessage={t(list.query.trim() || list.status || list.extra ? 'list.noMatch' : 'list.empty', {
        noun: noun(2),
      })}
      toolbar={
        <>
          <span className="relative w-full max-w-sm">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
            />
            <Input
              type="search"
              aria-label={t('list.searchLabel')}
              placeholder={t(`list.search.${kind}`)}
              value={list.query}
              onChange={(e) => list.onFilter({ query: e.target.value })}
              className="ps-10"
            />
          </span>
          <span className="w-48">
            <Select
              aria-label={t('list.status')}
              value={list.status}
              onChange={(e) => list.onFilter({ status: STATUS_FILTERS.find((s) => s === e.target.value) ?? '' })}
            >
              <option value="">{t('list.allStatuses')}</option>
              {STATUS_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {s === 'inactive' ? t('list.inactive') : t(`editor.status.${s === 'published' ? 'live' : s}`)}
                </option>
              ))}
            </Select>
          </span>
          {filter && (
            <span className="w-52">
              <Select
                aria-label={filter.label}
                value={list.extra}
                onChange={(e) => list.onFilter({ extra: e.target.value })}
              >
                <option value="">{filter.all}</option>
                {filter.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </span>
          )}
        </>
      }
      footer={
        list.total > 0 && (
          <>
            <output className="ps-3 text-body text-text-2">
              {t('list.showing', { from: list.from, to: list.to, total: list.total, noun: noun(list.total) })}
            </output>
            {list.pageCount > 1 && <Pages list={list} />}
          </>
        )
      }
    />
  );
}

function Pages({ list }: { list: Pick<MasterListModel<unknown>, 'page' | 'pageCount' | 'onPage'> }) {
  const t = useTranslations('ops.catalogue.list');
  const { page, pageCount, onPage } = list;
  return (
    <nav aria-label={t('pages')}>
      <ul className="flex items-center gap-1">
        <li>
          <IconButton
            variant="ghost"
            label={t('previous')}
            icon={<ChevronLeft aria-hidden="true" className="size-4" />}
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          />
        </li>
        {pageNumbers(page, pageCount).map((n, i) => (
          <li key={n ?? `gap-${i}`}>
            {n === null ? (
              <span aria-hidden="true" className="inline-grid size-11 place-items-center text-text-2">
                <Ellipsis className="size-4" />
              </span>
            ) : (
              <Button
                variant="ghost"
                size="iconOnly"
                aria-label={t('page', { page: n })}
                aria-current={n === page ? 'page' : undefined}
                className="tabular-nums aria-[current=page]:border-action aria-[current=page]:bg-action aria-[current=page]:text-on-action"
                onClick={() => onPage(n)}
              >
                {n}
              </Button>
            )}
          </li>
        ))}
        <li>
          <IconButton
            variant="ghost"
            label={t('next')}
            icon={<ChevronRight aria-hidden="true" className="size-4" />}
            disabled={page >= pageCount}
            onClick={() => onPage(page + 1)}
          />
        </li>
      </ul>
    </nav>
  );
}
