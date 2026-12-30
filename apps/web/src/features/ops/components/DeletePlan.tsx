'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Trash2 } from 'lucide-react';
import type { PlanDeletionPreview, RemovalView } from '../domain/removal.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** "Delete plan" (AIV-P2-240): how many workspaces keep it, a reason, and Confirm. On no artboard (listed in PlansList). */
export function DeletePlan(view: RemovalView<PlanDeletionPreview> & { name: string }) {
  const t = useTranslations('ops.plans.remove');
  const c = useTranslations('ops.workspaces.change');
  const e = useTranslations('ops.plans.form.errors');
  const { name, preview, failure } = view;
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        openLabel: t('openLabel', { name }),
        title: t('title', { name }),
        body: t('body'),
        pending: t('pending'),
        failed: failure ? e(failure as 'not_found') : c('failed'),
        confirm: c('confirm'),
        cancel: c('cancel'),
        close: c('close'),
        reason: c('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('hint') }}
      icon={<Trash2 aria-hidden="true" className="size-4" />}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={null}
    >
      <div aria-live="polite">
        {preview && <p>{preview.isDefault ? e('is_default') : t('held', { count: preview.workspaces })}</p>}
        {failure && !preview && <p role="alert">{c('failed')}</p>}
      </div>
    </ReasonedChange>
  );
}
