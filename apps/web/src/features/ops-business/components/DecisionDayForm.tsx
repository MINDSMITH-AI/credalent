'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Field, Input, PreviewConfirmCard, SuccessBanner, Textarea } from '@credalent/ui';
import type { DecisionDayView } from '../domain/decisionDay.ts';

/** The Owner's decision day: the old and new date are shown, and only Confirm stores it. Not drawn on the artboard. */
export function DecisionDayForm(view: DecisionDayView) {
  const t = useTranslations('ops.business.pilot.form');
  const format = useFormatter();
  const date = (iso: string | null) => (iso ? format.dateTime(new Date(`${iso}T00:00:00Z`), 'fullDate') : t('notSet'));
  return (
    <div className="flex flex-col gap-3">
      <PreviewConfirmCard
        title={t('title')}
        trigger={
          <Button className="self-start" variant="secondary">
            {view.current ? t('change') : t('set')}
          </Button>
        }
        open={view.open}
        onOpenChange={view.onOpenChange}
        closeLabel={t('close')}
        confirmLabel={t('confirm')}
        pendingLabel={t('pending')}
        cancelLabel={t('cancel')}
        errorMessage={t('failed')}
        confirmDisabled={!view.canConfirm}
        onConfirm={view.onConfirm}
        onCancel={() => {}}
      >
        <p>{t('old', { date: date(view.current) })}</p>
        <p>{t('new', { date: date(view.day || null) })}</p>
        <Field className="mt-4" label={t('day')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              required
              value={view.day}
              onChange={(e) => view.onDayChange(e.target.value)}
              className="max-w-48"
            />
          )}
        </Field>
        <Field className="mt-4" label={t('reason')} help={t('hint')}>
          {(control) => (
            <Textarea
              {...control}
              required
              maxLength={500}
              rows={3}
              value={view.reason}
              onChange={(e) => view.onReasonChange(e.target.value)}
            />
          )}
        </Field>
      </PreviewConfirmCard>
      <SuccessBanner>{view.done && t('done')}</SuccessBanner>
    </div>
  );
}
