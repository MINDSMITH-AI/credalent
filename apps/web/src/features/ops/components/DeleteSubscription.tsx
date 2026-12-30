'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { SuccessBanner } from '@credalent/ui';
import type { DeleteSubscriptionPreview } from '../domain/account.ts';
import type { RemovalView } from '../domain/removal.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const REFUSALS = ['invoiced', 'changed', 'no_subscription', 'reason_required', 'reason_has_contact'] as const;
const refusalKey = (code: string) => REFUSALS.find((known) => known === code) ?? 'other';

/**
 * "Delete subscription", for one made by mistake (AIV-P2-240), among the account actions of artboard 2.2. No artboard
 * draws it (deviation, also in the PR body): the server's preview, a reason and Confirm on the shared card.
 */
export function DeleteSubscription(view: RemovalView<DeleteSubscriptionPreview> & { offered: boolean }) {
  const t = useTranslations('ops.workspaces.account.remove');
  const c = useTranslations('ops.workspaces.change');
  const end = useTranslations('ops.workspaces.account.end');
  const format = useFormatter();
  const { preview, failure } = view;
  if (!view.offered) return <SuccessBanner>{view.done && t('done')}</SuccessBanner>;
  const message = failure && t(`refusals.${refusalKey(failure)}`);
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        title: t('title'),
        body: t('body'),
        pending: t('pending'),
        failed: message || c('failed'),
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
    >
      <div aria-live="polite" className="mt-3 flex flex-col gap-1">
        {message && !preview && <p role="alert">{message}</p>}
        {preview && (
          <>
            <p>
              {preview.defaultPlanName
                ? t('reads', { plan: preview.planName, next: preview.defaultPlanName })
                : t('readsNone', { plan: preview.planName })}
            </p>
            {preview.trialEndsOn && <p>{t('trial', { date: new Date(`${preview.trialEndsOn}T00:00:00Z`) })}</p>}
            <p>{t('drafts', { count: preview.draftInvoices })}</p>
            {preview.locks.length > 0 && (
              <>
                <p>{t('locks')}</p>
                <ul className="flex list-disc flex-col gap-1 ps-5">
                  {preview.locks.map((lock) => (
                    <li key={lock.key}>
                      {lock.to === 'off'
                        ? end('lockOff', { feature: lock.label })
                        : end(lock.waits ? 'lockWaits' : 'lockNumber', {
                            feature: lock.label,
                            value: format.number(lock.to),
                          })}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p>{end('keeps')}</p>
          </>
        )}
      </div>
    </ReasonedChange>
  );
}
