'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { LibraryEntry } from '@credalent/jobs';
import { Button, Chip, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { definitionHref, platformDefinitionHref } from '../domain/definitionForm.ts';

/**
 * The skills or the competencies of the workspace's library (AIV-P1-559): the platform's entries, read-only here (an
 * admin may only override or extend one), and the workspace's own. Every state is a chip with its word.
 */
export function EntryList({
  entries,
  canManage,
  onRemove,
}: {
  entries: readonly LibraryEntry[];
  canManage: boolean;
  onRemove: (id: string, name: string) => void;
}) {
  const t = useTranslations('workspaceLibrary.list');
  const tc = useTranslations('workspaceLibrary.categories');
  return (
    <ul className="flex flex-col divide-y divide-border">
      {entries.map((entry) => {
        const id = entry.definitionId;
        const meta = [entry.packLabel, entry.category && tc(entry.category)].filter(Boolean).join(' · ');
        return (
          <li
            key={`${entry.packKey}:${entry.key}:${id ?? 'platform'}`}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-body font-bold text-text">{entry.name}</span>
              {meta && <span className="text-meta text-text-2">{meta}</span>}
            </div>
            <Chip tone={entry.origin === 'platform' ? 'neutral' : entry.orphan ? 'warn' : 'info'}>
              {entry.orphan ? t('origin.orphan') : t(`origin.${entry.origin}`)}
            </Chip>
            {canManage && (
              <div className="flex flex-wrap gap-2">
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
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
