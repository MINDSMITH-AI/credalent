'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Store } from 'lucide-react';
import type { PutOnSaleView } from '../domain/plans.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** "Put on sale" for one draft, on the shared preview-confirm card with a required reason (AIV-P5-027). */
export function PutOnSale(view: PutOnSaleView) {
  const t = useTranslations('ops.plans.onSale');
  const c = useTranslations('ops.workspaces.change');
  const e = useTranslations('ops.plans.form.errors');
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        openLabel: t('openLabel', { name: view.name }),
        title: t('title', { name: view.name }),
        body: t('body'),
        confirm: c('confirm'),
        pending: t('pending'),
        cancel: c('cancel'),
        close: c('close'),
        failed: view.failure ? e(view.failure) : c('failed'),
        reason: c('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('hint') }}
      icon={<Store aria-hidden="true" className="size-4" />}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={null}
    />
  );
}
