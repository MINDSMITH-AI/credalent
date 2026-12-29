import { useTranslations } from '@credalent/i18n/react';
import { PackageOpen, Send } from 'lucide-react';
import type { DataRequestStartView } from '../domain/privacy.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const ICONS = { correct: Send, export: PackageOpen };

/** A confirmed export or correct request's next step (AIV-P5-061): what happens, then Confirm. No reason is asked. */
export function DataRequestStart({
  kind,
  request,
  total,
  view,
}: {
  kind: 'export' | 'correct';
  request: string;
  total: number;
  view: DataRequestStartView;
}) {
  const t = useTranslations(`ops.privacy.${kind === 'correct' ? 'send' : 'prepare'}`);
  const card = useTranslations('ops.privacy');
  const Icon = ICONS[kind];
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
      icon={<Icon aria-hidden="true" className="size-4" />}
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
