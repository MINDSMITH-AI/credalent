import { useTranslations } from '@credalent/i18n/react';
import { Field, Select } from '@credalent/ui';
import { Pencil } from 'lucide-react';
import { DELETION_STATUSES, type DeletionStatusView, type MarkedStatus } from '../domain/privacy.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** "Change status" on one request: the new status and a required reason, on the shared preview-confirm card. */
export function DeletionStatusChange({ request, view }: { request: string; view: DeletionStatusView }) {
  const t = useTranslations('ops.privacy.change');
  const status = useTranslations('ops.privacy.status');
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        openLabel: t('openLabel', { request }),
        title: t('title', { request }),
        body: t('body'),
        confirm: t('confirm'),
        pending: t('pending'),
        cancel: t('cancel'),
        close: t('close'),
        failed: t('failed'),
        reason: t('reason'),
      }}
      icon={<Pencil aria-hidden="true" className="size-4" />}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{ value: view.reason, onChange: view.onReasonChange, hint: t('reasonHint') }}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={null}
    >
      <Field className="mt-4" label={t('status')}>
        {(control) => (
          <Select
            {...control}
            value={view.status}
            onChange={(e) => view.onStatusChange(e.target.value as MarkedStatus)}
          >
            {DELETION_STATUSES.map((value) => (
              <option key={value} value={value}>
                {status(value)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {view.refused && (
        <p role="alert" className="mt-2 text-err-text">
          {t(view.refused)}
        </p>
      )}
    </ReasonedChange>
  );
}
