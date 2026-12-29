import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, Field, PreviewConfirmCard, Textarea } from '@credalent/ui';
import { AlertTriangle } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { CorrectionRow, CorrectionView } from '../domain/corrections.ts';

// A candidate's correction request, as a workspace admin answers it (AIV-P5-061). No artboard draws it: Settings,
// Support access's layout, one card a request.

export function CorrectionRequest({ request, view }: { request: CorrectionRow; view: CorrectionView }) {
  const t = useTranslations('settings.dataRequests');
  const format = useFormatter();
  const records = request.records.map((r) => ({ id: r.candidateId, name: r.name ?? t('unnamed') }));
  const name = [...new Set(records.map((r) => r.name))].join(', ');
  return (
    <Card as="section" level={2} title={name} contentClassName="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-2 text-meta text-text-2">
        <span>{t('asked', { date: format.dateTime(request.requestedAt, 'fullDate') })}</span>
        <span>{t('due', { date: format.dateTime(request.dueAt, 'fullDate') })}</span>
        {request.overdue && (
          <Chip tone="err" icon={<AlertTriangle aria-hidden="true" />}>
            {t('overdue')}
          </Chip>
        )}
      </div>
      <p className="max-w-[70ch] text-body wrap-anywhere whitespace-pre-wrap text-text">{request.description}</p>
      {records.map((record, index) => (
        <Link
          key={record.id}
          href={`/app/candidates/${record.id}` as Route}
          className="font-bold text-action-text underline"
        >
          {records.length > 1
            ? t('recordOf', { name: record.name, number: index + 1, total: records.length })
            : t('record', { name: record.name })}
        </Link>
      ))}
      <PreviewConfirmCard
        title={t('done.title')}
        trigger={<Button aria-label={t('done.openFor', { name })}>{t('done.open')}</Button>}
        open={view.open}
        onOpenChange={view.onOpenChange}
        closeLabel={t('done.close')}
        confirmLabel={t('done.confirm')}
        pendingLabel={t('done.pending')}
        cancelLabel={t('done.cancel')}
        errorMessage={t('done.failed')}
        confirmDisabled={!view.note.trim()}
        onConfirm={view.onConfirm}
        onCancel={() => {}}
      >
        <p>{t('done.body')}</p>
        <Field className="mt-4" label={t('done.note')} help={t('done.noteHelp')}>
          {(control) => (
            <Textarea
              {...control}
              required
              rows={3}
              maxLength={500}
              value={view.note}
              onChange={(event) => view.onNoteChange(event.target.value)}
            />
          )}
        </Field>
        {view.gone && (
          <p role="alert" className="mt-4 text-err-text">
            {t('done.gone')}
          </p>
        )}
      </PreviewConfirmCard>
    </Card>
  );
}
