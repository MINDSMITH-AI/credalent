'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Check, X } from 'lucide-react';
import type { StatusChangeView } from '../domain/workspaces.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

// Only approve and reject sit side by side in a row; Suspend and Reactivate are a page's lone action, so stay text.
const icons = { approve: Check, reject: X } as const;

// Deviation from the artboard: the confirm step is the shared PreviewConfirmCard dialog, not an inline panel (one
// preview-confirm pattern, AGENTS.md 4).
// Deviation from the ticket and artboard: the suspend reason reads "shown to the workspace’s members", not "sent to the
// workspace admin": nothing is sent, and every member reads it on the paused page (AIV-P2-037).
/** Suspend, reactivate, approve or reject one workspace (AIV-P2-037, AIV-P2-039). */
export function StatusChange(view: StatusChangeView) {
  const t = useTranslations('ops.workspaces.change');
  const ta = useTranslations('ops.secondPerson.ask');
  const Icon = view.change === 'approve' || view.change === 'reject' ? icons[view.change] : null;
  return (
    <ReasonedChange
      labels={{
        open: t(`${view.change}.open`),
        openLabel: t(`${view.change}.openLabel`, { name: view.name }),
        title: t(`${view.change}.title`, { name: view.name }),
        body: t(`${view.change}.body`),
        confirm: view.asks ? ta('agree') : view.change === 'suspend' ? t('suspend.confirm') : t('confirm'),
        pending: view.asks ? ta('asking') : t(`${view.change}.pending`),
        cancel: t('cancel'),
        close: t('close'),
        failed: t('failed'),
        reason: view.change === 'suspend' ? t('suspend.reason') : t('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      {...(Icon && { icon: <Icon aria-hidden="true" className="size-4" /> })}
      {...(view.needsReason &&
        view.change !== 'approve' && {
          reason: { value: view.reason, onChange: view.onReasonChange, hint: t(`${view.change}.hint`) },
        })}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={view.done && (view.done === 'waiting' ? t('waiting') : t(`${view.done}.done`))}
    />
  );
}
