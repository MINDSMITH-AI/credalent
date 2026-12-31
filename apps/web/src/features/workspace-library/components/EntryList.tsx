'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { LibraryEntry } from '@credalent/jobs';
import { Button, Chip, buttonClassName, type DataTableColumn } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { definitionHref, platformDefinitionHref } from '../domain/definitionForm.ts';
import type { LibraryQuery, Paged } from '../domain/libraryPages.ts';
import { LibraryTable, rowName } from './LibraryTable.tsx';

type Props = {
  list: 'skills' | 'competencies';
  entries: Paged<LibraryEntry>;
  query: LibraryQuery;
  canManage: boolean;
  onRemove: (id: string, name: string) => void;
};

function useEntryColumns({
  list,
  canManage,
  onRemove,
}: Pick<Props, 'list' | 'canManage' | 'onRemove'>): DataTableColumn<LibraryEntry>[] {
  const t = useTranslations('workspaceLibrary.list');
  const tl = useTranslations('workspaceLibrary');
  const actions = (entry: LibraryEntry) => {
    const id = entry.definitionId;
    return (
      <span className="flex justify-end gap-2">
        {id ? (
          <>
            <Link
              href={definitionHref(id) as Route}
              className={buttonClassName('secondary', 'compact')}
              aria-label={t('edit', { name: entry.name })}
            >
              {t('editLabel')}
            </Link>
            <Button
              size="compact"
              onClick={() => onRemove(id, entry.name)}
              aria-label={t('remove', { name: entry.name })}
            >
              {t('removeLabel')}
            </Button>
          </>
        ) : (
          (['overrides', 'extends'] as const).map((mode) => (
            <Link
              key={mode}
              href={platformDefinitionHref(entry.kind, mode, entry.packKey, entry.key) as Route}
              className={buttonClassName('secondary', 'compact')}
              aria-label={t(`${mode}`, { name: entry.name })}
            >
              {t(`${mode}Label`)}
            </Link>
          ))
        )}
      </span>
    );
  };
  return [
    { id: 'name', header: t('columns.name'), cell: (entry) => rowName(entry.name) },
    {
      id: 'group',
      header: t(list === 'skills' ? 'columns.category' : 'columns.pack'),
      nowrap: true,
      cell: (entry) => entry.packLabel ?? (entry.category && tl(`categories.${entry.category}`)),
    },
    {
      id: 'origin',
      header: t('columns.origin'),
      nowrap: true,
      cell: (entry) => (
        <Chip tone={entry.origin === 'platform' ? 'neutral' : entry.orphan ? 'warn' : 'info'}>
          {entry.orphan ? t('origin.orphan') : t(`origin.${entry.origin}`)}
        </Chip>
      ),
    },
    ...(canManage ? [{ id: 'actions', header: t('columns.actions'), actions: true, cell: actions }] : []),
  ];
}

/**
 * The skills or the competencies of the workspace's library (AIV-P1-559): the platform's entries, read-only here (an
 * admin may only override or extend one), and the workspace's own. Every state is a chip with its word.
 */
export function EntryList({ list, entries, query, canManage, onRemove }: Props) {
  const t = useTranslations('workspaceLibrary');
  const columns = useEntryColumns({ list, canManage, onRemove });
  return (
    <LibraryTable
      list={list}
      caption={t(`${list}.title`)}
      columns={columns}
      data={entries}
      query={query}
      empty={t('list.empty')}
      getRowId={(entry) => `${entry.packKey}:${entry.key}:${entry.definitionId ?? 'platform'}`}
    />
  );
}
