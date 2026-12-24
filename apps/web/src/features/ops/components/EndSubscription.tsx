'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Input, SuccessBanner } from '@credalent/ui';
import { useId } from 'react';
import type { EndSubscriptionView } from '../domain/account.ts';
import { FieldRow } from './FieldRow.tsx';
import { ReasonedChange } from './ReasonedChange.tsx';

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

const REFUSALS = [
  'ends_on_required',
  'ends_on_invalid',
  'already_ended',
  'no_subscription',
  'reason_required',
  'reason_has_contact',
] as const;
const refusalKey = (code: string) => REFUSALS.find((known) => known === code) ?? 'other';

/**
 * "End subscription" on a workspace (AIV-P5-079), beside the actions of artboard 2.2 (AWorkspace). No artboard draws it
 * (listed deviation, also in the PR body): the day, the server's preview of the plan read from then and what locks, and
 * the reason sit in the shared preview-confirm dialog, as "Change plan or seats" does. The day is a native date field.
 * No email to the workspace admin is said or sent: no ticket yet.
 */
export function EndSubscription(view: EndSubscriptionView) {
  const t = useTranslations('ops.workspaces.account.end');
  const c = useTranslations('ops.workspaces.change');
  const format = useFormatter();
  const prefix = useId();
  const { preview, refusal } = view;
  // A refusal of the day shows beside the day; any other under the Preview button.
  const ofDay = refusal?.error === 'ends_on_required' || refusal?.error === 'ends_on_invalid';
  const message = refusal && t(`refusals.${refusalKey(refusal.error)}`);
  // Once ended the action is gone, but the page it refreshed must still say that it was done.
  if (view.ended) return <SuccessBanner>{view.done && t('done')}</SuccessBanner>;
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
      {...(preview && { reason: { value: view.reason, onChange: view.onReasonChange, hint: t('hint') } })}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={view.done && t('done')}
    >
      <div className="mt-4 flex flex-col items-start gap-4">
        <FieldRow id={`${prefix}-day`} label={t('day')} error={(ofDay && message) || undefined}>
          {(describedBy) => (
            <Input
              id={`${prefix}-day`}
              type="date"
              min={view.today}
              value={view.endsOn}
              onChange={(e) => view.onEndsOnChange(e.target.value)}
              aria-invalid={ofDay ? true : undefined}
              aria-describedby={describedBy}
            />
          )}
        </FieldRow>
        <Button variant="secondary" disabled={view.previewing} onClick={view.onPreview}>
          {t(view.previewing ? 'previewing' : 'preview')}
        </Button>
        {message && !ofDay && (
          <p role="alert" className="text-body text-err-text">
            {message}
          </p>
        )}
        <div aria-live="polite" className="flex flex-col gap-1">
          {preview && (
            <>
              <p>
                {preview.defaultPlanName
                  ? t('reads', {
                      plan: preview.planName,
                      next: preview.defaultPlanName,
                      date: dayOf(preview.endsOn),
                    })
                  : t('readsNone', { plan: preview.planName, date: dayOf(preview.endsOn) })}
              </p>
              {preview.locks.length > 0 ? (
                <>
                  <p>{t('locks')}</p>
                  <ul className="flex list-disc flex-col gap-1 ps-5">
                    {preview.locks.map((lock) => (
                      <li key={lock.key}>
                        {lock.to === 'off'
                          ? t('lockOff', { feature: lock.label })
                          : t(lock.waits ? 'lockWaits' : 'lockNumber', {
                              feature: lock.label,
                              value: format.number(lock.to),
                            })}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>{t('locksNothing')}</p>
              )}
              <p>{t('keeps')}</p>
            </>
          )}
        </div>
      </div>
    </ReasonedChange>
  );
}
