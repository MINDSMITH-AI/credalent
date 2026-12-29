import { useTranslations } from '@credalent/i18n/react';
import { CircleX, Send } from 'lucide-react';
import type { CloseCorrectionView, DataRequestStartView } from '../domain/privacy.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** A confirmed correction request's next step (AIV-P5-061): what happens, then Confirm. No reason is asked. */
export function DataRequestStart({
  request,
  total,
  view,
}: {
  request: string;
  total: number;
  view: DataRequestStartView;
}) {
  const t = useTranslations('ops.privacy.send');
  const card = useTranslations('ops.privacy');
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        openLabel: t('openLabel', { request }),
        title: t('title'),
        body: t('body', { total }),
        confirm: t('confirm'),
        pending: t('pending'),
        cancel: card('change.cancel'),
        close: card('change.close'),
        failed: card('change.failed'),
        reason: '',
      }}
      icon={<Send aria-hidden="true" className="size-4" />}
      open={view.open}
      onOpenChange={view.onOpenChange}
      canConfirm
      onConfirm={view.onConfirm}
      done={null}
    >
      {view.gone && (
        <p role="alert" className="mt-4 text-err-text">
          {card('problem.gone')}
        </p>
      )}
    </ReasonedChange>
  );
}

/** "Close request" on a correction no workspace will finish (AIV-P5-061): what goes, who is not told, and why. */
export function CloseCorrection({ request, view }: { request: string; view: CloseCorrectionView }) {
  const t = useTranslations('ops.privacy.closeCorrection');
  const card = useTranslations('ops.privacy');
  return (
    <ReasonedChange
      labels={{
        open: card('closing.open'),
        openLabel: card('closing.openLabel', { request }),
        title: card('closing.title', { request }),
        body: t('body'),
        confirm: card('closing.confirm'),
        pending: card('closing.pending'),
        cancel: card('change.cancel'),
        close: card('change.close'),
        failed: card('change.failed'),
        reason: card('change.reason'),
      }}
      icon={<CircleX aria-hidden="true" className="size-4" />}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: card('change.reasonHint') }}
      canConfirm={view.reason.trim().length > 0}
      onConfirm={view.onConfirm}
      done={null}
    >
      {view.gone && (
        <p role="alert" className="mt-4 text-err-text">
          {card('problem.gone')}
        </p>
      )}
    </ReasonedChange>
  );
}
