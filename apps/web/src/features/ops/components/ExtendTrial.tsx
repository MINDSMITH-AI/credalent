'use client';

import { useTranslations } from '@credalent/i18n/react';
import { SegmentedControl } from '@credalent/ui';
import { TRIAL_EXTENSIONS, type ExtendTrialView } from '../domain/account.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * "Extend trial" on a workspace (AIV-P5-057), from artboard 2.2 (AWorkspace), which draws the button only: the days, the
 * preview and the reason sit in the shared preview-confirm dialog, and "The workspace admin is emailed" is not said, as
 * no email artboard exists (listed here and to be copied into the PR body).
 */
export function ExtendTrial(view: ExtendTrialView) {
  const t = useTranslations('ops.workspaces.account.trial');
  const c = useTranslations('ops.workspaces.change');
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        title: t('title'),
        body: t('body'),
        confirm: c('confirm'),
        pending: t('pending'),
        cancel: c('cancel'),
        close: c('close'),
        failed: c('failed'),
        reason: c('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('hint') }}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={view.done && t('done')}
    >
      <div className="mt-4 flex flex-col items-start gap-4">
        <SegmentedControl
          legend={t('by')}
          value={String(view.days)}
          onValueChange={(value) =>
            view.onDaysChange(value === String(TRIAL_EXTENSIONS[1]) ? TRIAL_EXTENSIONS[1] : TRIAL_EXTENSIONS[0])
          }
          options={TRIAL_EXTENSIONS.map((days) => ({ value: String(days), label: t('days', { days }) }))}
        />
        {view.newEndsOn ? (
          <p aria-live="polite">
            {t('preview', { name: view.name, from: dayOf(view.endsOn), to: dayOf(view.newEndsOn) })}
          </p>
        ) : (
          <p role="alert" className="text-err-text">
            {t('cap')}
          </p>
        )}
      </div>
    </ReasonedChange>
  );
}
