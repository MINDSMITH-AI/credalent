'use client';

import { useTranslations } from '@credalent/i18n/react';
import { SuccessBanner } from '@credalent/ui';
import type { PlannedEnd, RemovalView } from '../domain/removal.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);
const REFUSALS = ['changed', 'end_arrived', 'no_planned_end', 'reason_required', 'reason_has_contact'] as const;
const refusalKey = (code: string) => REFUSALS.find((known) => known === code) ?? 'other';

/** "Cancel the planned end" (AIV-P2-240), shown while the end day has not arrived. On no artboard. */
export function CancelEnd(view: RemovalView & { ending: PlannedEnd | null }) {
  const t = useTranslations('ops.workspaces.account.cancelEnd');
  const c = useTranslations('ops.workspaces.change');
  const { ending } = view;
  if (!ending) return <SuccessBanner>{view.done && t('done')}</SuccessBanner>;
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        title: t('title'),
        body: t('body', {
          plan: ending.planName,
          end: dayOf(ending.endsOn),
          renews: dayOf(ending.renewsOn),
        }),
        pending: t('pending'),
        failed: view.failure ? t(`refusals.${refusalKey(view.failure)}`) : c('failed'),
        confirm: c('confirm'),
        cancel: c('cancel'),
        close: c('close'),
        reason: c('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('hint') }}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={view.done && t('done')}
    />
  );
}
