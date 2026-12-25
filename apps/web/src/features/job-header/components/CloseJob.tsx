'use client';

import { useTranslations } from '@credalent/i18n/react';
import { IconButton, Label, PreviewConfirmCard, Textarea } from '@credalent/ui';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useId } from 'react';
import type { CloseJobView } from '../domain/closeJob.ts';
import { REASON_MAX } from '../domain/hiringOwner.ts';
import { ApplicationDaysFields } from './ApplicationDaysFields.tsx';

/**
 * "Close job" (or "Reopen job" on a closed job) in the job header's actions (AIV-P1-206): the shared preview-confirm card
 * with a required reason, recorded as the audit note; reopening also asks for the day applications close (AIV-P1-725).
 * Closing contacts and moves no candidate.
 * Deviations: the Rubric and Roles artboards draw no job menu, close action or Closed filter (this ticket adds them).
 */
export function CloseJob({ view, reopen }: { view: CloseJobView; reopen: boolean }) {
  const t = useTranslations(reopen ? 'jobHeader.reopen' : 'jobHeader.close');
  // The card's close, cancel and failure copy is the header's one set, shared with "Change hiring owner".
  const tCard = useTranslations('jobHeader.owner');
  const tDays = useTranslations('applicationDates');
  const reasonId = useId();
  const dayErrorId = useId();
  const errorId = useId();
  return (
    <PreviewConfirmCard
      title={t('title')}
      trigger={
        <IconButton
          variant="secondary"
          label={t('open')}
          icon={reopen ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        />
      }
      open={view.open}
      onOpenChange={view.onOpenChange}
      closeLabel={tCard('close')}
      consequence={t('consequence')}
      confirmLabel={t('open')}
      pendingLabel={t('pending')}
      cancelLabel={tCard('cancel')}
      errorMessage={view.atLimit ? t('limit') : tCard('failed')}
      onConfirm={view.onConfirm}
      onCancel={() => {}}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={reasonId}>{t('reason')}</Label>
        <Textarea
          id={reasonId}
          required
          rows={3}
          maxLength={REASON_MAX}
          aria-invalid={view.reasonError || undefined}
          aria-describedby={view.reasonError ? errorId : undefined}
          value={view.reason}
          onChange={(event) => view.onReasonChange(event.target.value)}
        />
        {view.reasonError && (
          <span id={errorId} role="alert" className="text-meta text-err-text">
            {t('required')}
          </span>
        )}
      </div>
      {reopen && (
        <div className="flex flex-col gap-1.5">
          <ApplicationDaysFields
            closeOn={view.closeOn}
            onChange={(_field, day) => view.onCloseOnChange(day)}
            invalid={view.dayError !== null}
            errorId={dayErrorId}
          />
          {view.dayError && (
            <span id={dayErrorId} role="alert" className="text-meta text-err-text">
              {tDays(view.dayError === 'dayPast' ? 'pastError' : 'orderError')}
            </span>
          )}
        </div>
      )}
    </PreviewConfirmCard>
  );
}
