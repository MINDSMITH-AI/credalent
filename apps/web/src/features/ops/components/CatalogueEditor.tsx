'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, StatusBadge, type StatusBadgeStatus } from '@credalent/ui';
import { Archive, FilePen, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { EditorViewModel, EntryStatus } from '../domain/catalogueEditor.ts';
import { RefusalText } from './CatalogueFormParts.tsx';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';

/*
 * Master data (AIV-P2-045 to 047, 059, 136; a save is live at once): the status word every list and record shows, and
 * the frame that carries a list's refusal and its Change state dialog. The lists are MasterDataLists.tsx.
 */

const BADGES: Record<Exclude<EntryStatus, 'draft' | 'deprecated' | 'archived'>, StatusBadgeStatus> = {
  live: 'supported',
  changed: 'needsValidation',
  new: 'informational',
};

// Draft, deprecated and archived: a neutral chip with an icon beside the word, never colour alone.
const STATE_ICONS = {
  draft: <FilePen aria-hidden="true" className="size-3.5 shrink-0" />,
  deprecated: <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />,
  archived: <Archive aria-hidden="true" className="size-3.5 shrink-0" />,
};

/** The entry's status with its icon and word, never colour alone. */
export function EntryStatusBadge({ status }: { status: EntryStatus }) {
  const t = useTranslations('ops.catalogue.editor.status');
  return status === 'draft' || status === 'deprecated' || status === 'archived' ? (
    <Chip icon={STATE_ICONS[status]}>{t(status)}</Chip>
  ) : (
    <StatusBadge status={BADGES[status]} label={t(status)} />
  );
}

/** A master data page's content with the refusal outside a form and the state dialog. */
export function CatalogueEditor({ view, children }: { view: EditorViewModel; children?: ReactNode }) {
  const t = useTranslations('ops.catalogue');
  return (
    <div className="flex flex-col gap-6">
      {!view.stateForm && view.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body font-bold text-err-text">
          <RefusalText error={view.error} />
          {view.error.error === 'stale' && <Button onClick={view.onReload}>{t('editor.reload')}</Button>}
        </div>
      )}
      {children}
      <CatalogueStateDialog view={view} />
    </div>
  );
}
