import { useTranslations } from '@credalent/i18n/react';
import { RadioGroup } from '@credalent/ui';
import { CircleX } from 'lucide-react';
import { CLOSED_AS, type ClosedAs, type CloseDeletionView } from '../domain/privacy.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** "Close request" (AIV-P5-086): it erases nothing, so it says so, how the request ended and why. */
export function CloseDeletion({ request, view }: { request: string; view: CloseDeletionView }) {
  const t = useTranslations('ops.privacy.closing');
  const change = useTranslations('ops.privacy.change');
  const closedAs = useTranslations('ops.privacy.closedAs');
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        openLabel: t('openLabel', { request }),
        title: t('title', { request }),
        body: t('body'),
        confirm: t('confirm'),
        pending: t('pending'),
        cancel: change('cancel'),
        close: change('close'),
        failed: change('failed'),
        reason: change('reason'),
      }}
      icon={<CircleX aria-hidden="true" className="size-4" />}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: change('reasonHint') }}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={null}
    >
      <div className="mt-4">
        <RadioGroup
          legend={t('as')}
          required
          options={CLOSED_AS.map((value) => ({ value, label: closedAs(value) }))}
          value={view.as}
          onValueChange={(value) => view.onAsChange(value as ClosedAs)}
        />
      </div>
    </ReasonedChange>
  );
}
