'use client';

// AIV-P2-007: give an interview its time and interviewer. No artboard draws this dialog (the Message artboard draws the
// later invitation email); it follows the ticket's fields with the shared Dialog and fields. Deviations from the ticket:
// - the round and competencies are shown, not edited: "Choose for interview" (AIV-P1-114) set them from the gaps, and
//   the scheduling command changes only the time and interviewer;
// - the drafted invitation shows after the time is saved, not beside the fields (AIV-P2-090): the interview is
//   scheduled first, then "Send invitation" or "Not now"; where email is off it offers "Create link" instead and shows
//   the link and the invitation text once, to copy (AIV-P1-307);
// - interviewers are the job's members who may interview on it and, on the panel, its guests who have not accepted yet
//   (AIV-P1-486); the server refuses one the job does not grant, with its reason;
// - a panel (AIV-P1-281) is ticked under the first interviewer; someone not yet a member is invited as a job-scoped
//   interviewer (`guest`, the owner's option (b), 6 Dec 2026) and added to the round once they have signed in;
// - on an interview that has a time it is "Reschedule" (AIV-P1-310): the date and time only. Its interviewers and link
//   stay, and have their own actions.
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { MEETING_URL_MAX } from '@credalent/interviews';
import { Button, Checkbox, Dialog, DialogFooter, Input, Label, Select } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import { interviewersFor, type ScheduleView } from '../domain/schedule.ts';
import { InterviewLinkPanel } from './InterviewLinkPanel.tsx';
import { InvitationPreview } from './InvitationPreview.tsx';

export function ScheduleDialog({
  view,
  guest,
  onCloseAutoFocus,
}: {
  view: ScheduleView;
  guest?: ReactNode;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
}) {
  const t = useTranslations('interviews');
  const id = useId();
  const { row } = view;
  const errorId = `${id}-error`;
  const nameOf = (userId: string) =>
    view.interviewers.find((option) => option.value === userId)?.label ?? t('schedule.anInterviewer');
  const moving = row?.scheduledAt ? new Date(row.scheduledAt) : null;
  // Only who may interview on this job (AIV-P1-486); an invited guest can join the panel but not lead the round.
  const forJob = interviewersFor(view.interviewers, row?.jobId);
  return (
    <Dialog
      open={row !== null || view.people !== null}
      {...(onCloseAutoFocus && { onCloseAutoFocus })}
      onOpenChange={(open) => {
        if (!open) view.onClose();
      }}
      title={
        row
          ? t(`schedule.${view.inviting ? 'inviteTitle' : moving ? 'moveTitle' : 'title'}`, {
              round: row.roundName ?? t('roundNumber', { n: row.round }),
            })
          : t('schedule.titleNobody')
      }
      description={row ? t('schedule.description', { name: row.candidate ?? t('unnamed'), job: row.job }) : undefined}
      closeLabel={t('schedule.close')}
      closeDisabled={view.pending}
    >
      {view.people && !view.invitation && (
        // AIV-P1-311: opened from "Schedule interview" or an empty time, so who it is for comes first.
        <div className="mb-4 flex flex-col gap-1">
          {view.people.length === 0 ? (
            <p>{t('schedule.nobody')}</p>
          ) : (
            <>
              <Label htmlFor={`${id}-person`}>{t('columns.candidate')}</Label>
              <Select
                id={`${id}-person`}
                value={row?.id ?? ''}
                onChange={(event) => view.onPersonChange(event.target.value)}
              >
                <option value="">{t('schedule.choosePerson')}</option>
                {view.people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {t('schedule.person', {
                      name: person.candidate ?? t('unnamed'),
                      job: person.job,
                      round: person.roundName ?? t('roundNumber', { n: person.round }),
                    })}
                  </option>
                ))}
              </Select>
            </>
          )}
        </div>
      )}
      {row && view.invitation && !view.created && <InvitationPreview view={view} draft={view.invitation} />}
      {row && view.created && <InterviewLinkPanel view={view} />}
      {row && !view.invitation && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void view.onSave();
          }}
          aria-describedby={view.error ? errorId : undefined}
        >
          {row.competencies.length > 0 && (
            <p className="text-meta text-text-2">{t('schedule.competencies', { list: row.competencies.join(', ') })}</p>
          )}
          {moving && (
            <p className="text-body">
              {t('schedule.moveFrom', {
                at: moving,
                interviewer: row.interviewer ?? t('you'),
                zone: zoneLabel(view.timeZone),
              })}
              {row.panel && ` ${t('schedule.moveTogether', { count: row.panel.of })}`}
            </p>
          )}
          {!moving && (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${id}-interviewer`}>{t('schedule.interviewer')}</Label>
                <Select
                  id={`${id}-interviewer`}
                  value={view.interviewerUserId}
                  onChange={(event) => view.onInterviewerChange(event.target.value)}
                >
                  <option value="">{t('schedule.chooseInterviewer')}</option>
                  {forJob
                    .filter((option) => !option.pending)
                    .map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                </Select>
              </div>
              {forJob.length > 1 && (
                <fieldset className="flex flex-col">
                  <legend className="mb-1 text-meta font-semibold text-text">{t('schedule.panel')}</legend>
                  {forJob
                    .filter((option) => option.value !== view.interviewerUserId)
                    .map((option) => (
                      <Checkbox
                        key={option.value}
                        label={option.pending ? t('schedule.guestPending', { name: option.label }) : option.label}
                        checked={view.panel.includes(option.value)}
                        onChange={() => view.onPanelToggle(option.value)}
                      />
                    ))}
                </fieldset>
              )}
              {guest}
            </>
          )}
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-date`}>{t('schedule.date')}</Label>
              <Input
                id={`${id}-date`}
                type="date"
                value={view.date}
                onChange={(event) => view.onDateChange(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-time`}>{t('schedule.time', { timeZone: zoneLabel(view.timeZone) })}</Label>
              <Input
                id={`${id}-time`}
                type="time"
                value={view.time}
                onChange={(event) => view.onTimeChange(event.target.value)}
              />
            </div>
          </div>
          {!moving && (
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-link`}>{t('schedule.meetingLink')}</Label>
              <Input
                id={`${id}-link`}
                maxLength={MEETING_URL_MAX + 1}
                type="url"
                inputMode="url"
                autoComplete="off"
                value={view.meetingUrl}
                aria-invalid={view.error === 'linkRefused'}
                aria-describedby={`${id}-link-help`}
                onChange={(event) => view.onMeetingUrlChange(event.target.value)}
              />
              <p id={`${id}-link-help`} className="text-meta text-text-2">
                {t('meetingLink.help')}
              </p>
            </div>
          )}
          {view.canInvite && (
            <p className="text-meta text-text-2">
              {t(`schedule.${moving ? 'moveNoContactYet' : 'noContactYet'}`, { count: view.interviewerCount })}
            </p>
          )}
          <DialogFooter>
            {view.error && (
              <p id={errorId} role="alert" className="w-full text-meta font-semibold text-err-text">
                {view.error === 'notOnJob' && view.notOnJob
                  ? t('schedule.moveNotOnJob', { interviewer: nameOf(view.notOnJob) })
                  : t(`schedule.errors.${view.error}`)}
              </p>
            )}
            {view.clashes.length > 0 && (
              <div
                role="alert"
                className="flex w-full flex-col gap-2 rounded-md border border-warn-border bg-warn-bg p-3 text-warn-text"
              >
                {view.clashes.map(({ interviewerUserId, at }) => (
                  <p key={interviewerUserId} className="flex items-start gap-2 text-meta font-semibold">
                    <WarnIcon />
                    {t('schedule.clash', {
                      interviewer: nameOf(interviewerUserId),
                      at: new Date(at),
                      zone: zoneLabel(view.timeZone),
                    })}
                  </p>
                ))}
                <Button
                  type="button"
                  onClick={() => void view.onSave(true)}
                  disabled={view.pending}
                  className="self-start"
                >
                  {t('schedule.keep')}
                </Button>
              </div>
            )}
            <Button type="button" onClick={view.onClose} disabled={view.pending}>
              {t('schedule.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={view.pending}>
              {t(`schedule.${view.pending ? (moving ? 'moving' : 'saving') : moving ? 'move' : 'save'}`)}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}

function WarnIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="mt-0.5 size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 2.5 14 13H2zM8 6.5v3m0 1.75v.25" />
    </svg>
  );
}
