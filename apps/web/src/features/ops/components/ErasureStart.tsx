import { useTranslations } from '@credalent/i18n/react';
import { RotateCw, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ErasureStartView } from '../domain/privacy.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const ICONS = { erase: Trash2, rerun: RotateCw };

function StartCard({
  kind,
  request,
  title,
  body,
  confirm,
  view,
  children,
}: {
  kind: 'erase' | 'rerun';
  request: string;
  title: string;
  body: string;
  confirm: string;
  view: ErasureStartView;
  children?: ReactNode;
}) {
  const t = useTranslations('ops.privacy');
  const Icon = ICONS[kind];
  return (
    <ReasonedChange
      labels={{
        open: t(`${kind}.open`),
        openLabel: t(`${kind}.openLabel`, { request }),
        title,
        body,
        confirm,
        pending: t(`${kind}.pending`),
        cancel: t('change.cancel'),
        close: t('change.close'),
        failed: t('change.failed'),
        reason: '',
      }}
      icon={<Icon aria-hidden="true" className="size-4" />}
      open={view.open}
      onOpenChange={view.onOpenChange}
      canConfirm
      onConfirm={view.onConfirm}
      done={null}
    >
      {children}
      {view.problem && (
        <p role="alert" className="mt-4 text-err-text">
          {t(`problem.${view.problem}`)}
        </p>
      )}
    </ReasonedChange>
  );
}

/** What the erasure participants delete (apps/backend/worker/src/erasure.ts), as the preview lists it. */
const DELETED = ['files', 'applications', 'scores', 'interviews', 'decisions', 'person'] as const;

/** "Delete my data" on an unapproved request (AIV-P5-086): what goes and what stays, then Confirm. */
export function EraseData({ request, total, view }: { request: string; total: number; view: ErasureStartView }) {
  const t = useTranslations('ops.privacy.erase');
  return (
    <StartCard
      kind="erase"
      request={request}
      title={t('title')}
      body={t('body', { total })}
      confirm={t('confirm', { total })}
      view={view}
    >
      <ul className="mt-2 flex list-disc flex-col gap-1 ps-5">
        {DELETED.map((what) => (
          <li key={what}>{t(`deleted.${what}`)}</li>
        ))}
      </ul>
      <p className="mt-4">{t('kept')}</p>
      <p className="mt-2">{t('notYet')}</p>
      <p className="mt-2 font-bold">{t('final')}</p>
    </StartCard>
  );
}

/** "Run again" on an approved request whose erasure did not finish (AIV-P5-085). */
export function RerunErasure({ request, view }: { request: string; view: ErasureStartView }) {
  const t = useTranslations('ops.privacy.rerun');
  return (
    <StartCard
      kind="rerun"
      request={request}
      title={t('title', { request })}
      body={t('body')}
      confirm={t('confirm')}
      view={view}
    />
  );
}
