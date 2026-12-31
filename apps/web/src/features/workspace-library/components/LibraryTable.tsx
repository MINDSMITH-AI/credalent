'use client';

import { useTranslations } from '@credalent/i18n/react';
import { DataTable, Pager, type DataTableColumn } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import {
  LIBRARY_PAGE_SIZE,
  libraryHref,
  type LibraryList,
  type LibraryQuery,
  type Paged,
} from '../domain/libraryPages.ts';

/** A row's name on one line, whole in its tooltip. */
export const rowName = (name: string) => (
  <span title={name} className="block max-w-96 truncate font-bold text-text">
    {name}
  </span>
);

/** One list of the library: 10 rows, its pages as links the server answers, and why it is empty. */
export function LibraryTable<Row>({
  list,
  caption,
  columns,
  data,
  query,
  empty,
  getRowId,
}: {
  list: LibraryList;
  caption: string;
  columns: DataTableColumn<Row>[];
  data: Paged<Row>;
  query: LibraryQuery;
  /** Said when the list has nothing and nothing was searched. */
  empty: string;
  getRowId: (row: Row) => string;
}) {
  const t = useTranslations('workspaceLibrary.search');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const { rows, total, page, pages } = data;
  const from = page * LIBRARY_PAGE_SIZE;
  return (
    <DataTable
      caption={caption}
      columns={columns}
      rows={rows}
      getRowId={getRowId}
      emptyMessage={query.q ? t('noMatch', { query: query.q }) : empty}
      stackBelow={{
        title: 'name',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      footer={
        pages > 1 && (
          <Pager
            page={page}
            pages={pages}
            hrefFor={(to) => libraryHref(query, list, to)}
            renderLink={(href, props) => <Link href={href as Route} scroll={false} {...props} />}
            summary={tp('summary', { from: from + 1, to: from + rows.length, total })}
            label={t(`pages.${list}`)}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: page + 1, pages })}
          />
        )
      }
    />
  );
}
