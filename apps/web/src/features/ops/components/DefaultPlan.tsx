'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Star, StarOff } from 'lucide-react';
import type { DefaultPlanView } from '../domain/plans.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** Marks or unmarks the default plan on the shared preview-confirm card, with a required reason (AIV-P5-042). */
export function DefaultPlan(view: DefaultPlanView) {
  const t = useTranslations('ops.plans.defaultPlan');
  const c = useTranslations('ops.workspaces.change');
  const e = useTranslations('ops.plans.form.errors');
  const { name, current, isDefault } = view;
  const Icon = isDefault ? StarOff : Star;
  return (
    <ReasonedChange
      labels={{
        open: isDefault ? t('clear') : t('open'),
        openLabel: isDefault ? t('clearLabel', { name }) : t('openLabel', { name }),
        title: isDefault ? t('clearTitle', { name }) : t('title', { name }),
        body: isDefault ? t('clearBody') : t('body', { name }),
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
      icon={<Icon aria-hidden="true" className="size-4" />}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={null}
    >
      {!isDefault && <p>{current ? t('replaces', { current }) : t('first')}</p>}
    </ReasonedChange>
  );
}
