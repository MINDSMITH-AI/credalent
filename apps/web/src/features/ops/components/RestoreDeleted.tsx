'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ArchiveRestore } from 'lucide-react';
import type { RemovalView } from '../domain/removal.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** "Restore" on a row of a "Deleted" list (AIV-P2-240). `body` says what comes back, `failed` why it did not. */
export function RestoreDeleted({
  name,
  body,
  failed,
  view,
}: {
  name: string;
  body: string;
  failed: string | null;
  view: RemovalView;
}) {
  const t = useTranslations('ops.deleted');
  const c = useTranslations('ops.workspaces.change');
  return (
    <ReasonedChange
      labels={{
        open: t('restore'),
        openLabel: t('restoreLabel', { name }),
        title: t('restoreTitle', { name }),
        body,
        pending: t('pending'),
        failed: failed ?? c('failed'),
        confirm: c('confirm'),
        cancel: c('cancel'),
        close: c('close'),
        reason: c('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('hint') }}
      icon={<ArchiveRestore aria-hidden="true" className="size-4" />}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={null}
    />
  );
}
