'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Label, PreviewConfirmCard, Select, Textarea } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import { PANEL_REASON_MAX, type PanelView } from '../domain/interviews.ts';
import { interviewersFor, type InterviewerOption } from '../domain/schedule.ts';

// AIV-P1-486: the list is the job's members who may interview and its guests not accepted yet, and "Invite a guest"
// opens from here too.
// AIV-P1-281: "Add interviewer" to a scheduled round, and "Not taking part" for one of a round's interviewers. No
// artboard draws either; both take the shared preview-confirm card with a reason, which the audit log records.

export function PanelDialog({
  view,
  interviewers,
  guest,
}: {
  view: PanelView;
  interviewers: InterviewerOption[];
  /** "Invite a guest interviewer" for the row's job (AIV-P1-486). */
  guest?: ReactNode;
}) {
  const t = useTranslations('interviews.panel');
  const tr = useTranslations('interviews');
  const id = useId();
  const { row } = view;
  const round = row ? (row.roundName ?? tr('roundNumber', { n: row.round })) : '';
  const name = row ? (row.candidate ?? tr('unnamed')) : '';
  const adding = view.mode === 'add';
  const removing = view.mode === 'removeGuest';
  return (
    <PreviewConfirmCard
      title={
        adding
          ? t('addTitle', { round, name })
          : removing
            ? t('removeGuestTitle', { guest: view.guest?.name ?? '', round })
            : t('withdrawTitle', { interviewer: row?.interviewer ?? tr('you'), round })
      }
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) view.onClose();
      }}
      closeLabel={t('close')}
      confirmLabel={t(adding ? 'confirmAdd' : removing ? 'confirmRemoveGuest' : 'confirmWithdraw')}
      pendingLabel={t('pending')}
      cancelLabel={t('cancel')}
      errorMessage={t(view.error && view.error !== 'failed' ? `errors.${view.error}` : 'failed')}
      confirmDisabled={!view.canConfirm}
      onConfirm={view.onConfirm}
      onCancel={view.onClose}
      consequence={t(adding ? 'addConsequence' : removing ? 'removeGuestConsequence' : 'withdrawConsequence')}
    >
      <div className="flex flex-col gap-4">
        {adding && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-who`}>{t('interviewer')}</Label>
            <Select
              id={`${id}-who`}
              value={view.interviewerUserId}
              onChange={(event) => view.onInterviewerChange(event.target.value)}
            >
              <option value="">{t('choose')}</option>
              {interviewersFor(interviewers, row?.jobId)
                .filter((option) => option.value !== row?.interviewerUserId)
                // A guest already waiting on this round is not offered again.
                .filter(
                  (option) => !(option.pending && row?.guestsWaiting?.some((g) => g.invitationId === option.value)),
                )
                .map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.pending ? tr('guestPending', { name: option.label }) : option.label}
                  </option>
                ))}
            </Select>
          </div>
        )}
        {adding && guest}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-reason`}>{t('reason')}</Label>
          <Textarea
            id={`${id}-reason`}
            required
            rows={2}
            maxLength={PANEL_REASON_MAX}
            value={view.reason}
            onChange={(event) => view.onReasonChange(event.target.value)}
          />
        </div>
      </div>
    </PreviewConfirmCard>
  );
}
