'use client';
// AIV-P1-312: the recruiter's side of "Let Fatima pick a time instead" and the interviewer's "Remind me at 17:00", as
// InterviewsCal.dc.html draws both. Deviations:
// - the dialog, its preview and the offer's state under the name are not drawn: they follow the Schedule dialog, the
//   invitation preview and the evidence request's copy-link panel (AIV-P1-204); so are "Withdraw the times", its preview
//   and the lines on an open offer and on guests who have not accepted (AIV-P1-784);
// - once asked, "Reminder set for 17:00" takes the reminder button's place: the artboard draws no later state.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { INTERVIEW_MINUTES } from '@credalent/notifications';
import {
  Button,
  Dialog,
  IconButton,
  DialogFooter,
  Input,
  Label,
  PreviewBanner,
  PreviewConfirmCard,
  Select,
  StatusBadge,
  SuccessBanner,
} from '@credalent/ui';
import { Clock } from 'lucide-react';
import { createContext, use, useId, useRef } from 'react';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import type { ReminderView } from '../domain/reminder.ts';
import { interviewersFor, type InterviewerOption } from '../domain/schedule.ts';
import type { OfferState, TimeOfferView } from '../domain/timeOffer.ts';

/** What the two buttons call, from the page: `offer` is null for who cannot schedule. */
export const TimeOfferActions = createContext<{ offer: TimeOfferView | null; reminder: ReminderView | null }>({
  offer: null,
  reminder: null,
});

/** "Let Huda pick a time instead", starting from the suggested `times`. */
export function LetPickButton({ row, times }: { row: InterviewRow; times: string[] }) {
  const t = useTranslations('interviews');
  const { offer } = use(TimeOfferActions);
  if (!offer) return null;
  return (
    <IconButton
      variant="ghost"
      className="self-start"
      label={t('timeOffer.open', { name: firstNameOf(row.candidate) ?? t('timeOffer.them') })}
      icon={<Clock aria-hidden="true" className="size-4" />}
      onClick={() => offer.onOpen(row, times)}
    />
  );
}

/** The offer whose link still opens, or null: it can be withdrawn, and booking by hand says it is open (AIV-P1-784). */
export const useOpenOffer = (row: InterviewRow): OfferState | null => {
  const found = use(TimeOfferActions).offer?.offers[row.id];
  return found && found.state !== 'closed' ? found : null;
};

/** "Withdraw the times", on an offer nobody has chosen from yet; its preview is `WithdrawTimesDialog`. */
export function WithdrawTimesButton({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews.timeOffer.withdraw');
  const { offer } = use(TimeOfferActions);
  if (!useOpenOffer(row) || !offer) return null;
  return (
    <Button size="compact" aria-haspopup="dialog" onClick={() => offer.withdraw.onAsk(row)}>
      {t('open')}
    </Button>
  );
}

/** Nothing is withdrawn until the confirm, and the candidate is told nothing: the preview says so (AGENTS.md 1.5). */
export function WithdrawTimesDialog({ view }: { view: TimeOfferView['withdraw'] }) {
  const t = useTranslations('interviews.timeOffer.withdraw');
  const tr = useTranslations('interviews');
  const nameOf = (row: InterviewRow | null) => row?.candidate ?? tr('unnamed');
  const said = useRef<HTMLSpanElement>(null);
  return (
    <>
      {/* The button that opened the preview goes with the offer, so the focus comes here (WCAG 2.4.3). */}
      <SuccessBanner>
        {view.done && (
          <span ref={said} tabIndex={-1}>
            {t('done', { name: nameOf(view.done) })}
          </span>
        )}
      </SuccessBanner>
      <PreviewConfirmCard
        title={t('title', { name: nameOf(view.row) })}
        open={view.row !== null}
        onOpenChange={(open) => {
          if (!open) view.onCancel();
        }}
        closeLabel={tr('schedule.close')}
        confirmLabel={t('confirm')}
        pendingLabel={t('pending')}
        cancelLabel={t('cancel')}
        errorMessage={t(`errors.${view.error ?? 'failed'}`)}
        consequence={t('consequence', { name: nameOf(view.row) })}
        onConfirm={view.onConfirm}
        onCancel={view.onCancel}
        onCloseAutoFocus={(event) => {
          if (!said.current) return;
          event.preventDefault();
          said.current.focus();
        }}
      />
    </>
  );
}

/** The person's open offer, or that its times are gone; nothing with none. */
export function OfferStatus({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews.timeOffer');
  const zone = zoneLabel(useTimeZone());
  const found = use(TimeOfferActions).offer?.offers[row.id];
  if (!found) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 text-meta text-text-2">
      {found.state === 'waiting' ? (
        <>
          <StatusBadge status="informational" label={t('waiting')} />
          {t('until', { at: new Date(found.until), zone })}
        </>
      ) : (
        <>
          <StatusBadge status="needsValidation" label={t(found.state === 'allGone' ? 'closed' : found.state)} />
          {t('offerNew')}
        </>
      )}
    </div>
  );
}

/** "Remind me at 17:00" on the member's own scorecard that is due; then "Reminder set", and nothing once it was sent. */
export function RemindMe({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews.reminder');
  const { reminder } = use(TimeOfferActions);
  if (!reminder || row.status !== 'scorecard_due' || row.interviewer !== null) return null;
  const state = reminder.states[row.id];
  return (
    <>
      {reminder.offered && !state && (
        // Not `disabled` while it waits: that would drop focus to the page. The controller ignores a second press.
        <Button aria-busy={reminder.pendingId === row.id || undefined} onClick={() => reminder.onRemind(row.id)}>
          {t('ask')}
        </Button>
      )}
      {/* Mounted empty, so what it says is announced. */}
      <output className="w-full text-meta text-text-2 empty:hidden">
        {state === 'set' ? (
          <span ref={reminder.askedId === row.id ? focusIfLost : undefined} tabIndex={-1}>
            {t('set')}
          </span>
        ) : (
          reminder.error?.interviewId === row.id && t(`errors.${reminder.error.reason}`)
        )}
      </output>
    </>
  );
}

/** The pressed button has just gone, and focus with it: what took its place gets it. Never from anywhere else. */
const focusIfLost = (element: HTMLElement | null) => {
  if (document.activeElement === document.body) element?.focus();
};

/** Why an invited guest is not in the interviewer list (AIV-P1-784): they have not accepted yet. */
export function GuestsNotYet({ options }: { options: readonly InterviewerOption[] }) {
  const t = useTranslations('interviews.schedule');
  const names = options.filter((option) => option.pending).map((option) => option.label);
  if (names.length === 0) return null;
  return <p className="text-meta text-text-2">{t('guestsNotYet', { names: names.join(', '), count: names.length })}</p>;
}

export function TimeOfferDialog({ view }: { view: TimeOfferView }) {
  const t = useTranslations('interviews');
  const o = useTranslations('interviews.timeOffer');
  const { row } = view;
  const name = row?.candidate ?? t('unnamed');
  return (
    <Dialog
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) view.onClose();
      }}
      title={o('title', { name: firstNameOf(row?.candidate ?? null) ?? o('them') })}
      description={row ? t('schedule.description', { name, job: row.job }) : undefined}
      closeLabel={t('schedule.close')}
      closeDisabled={view.pending}
    >
      <div className="flex flex-col gap-4">
        {/* Mounted with the dialog: a status region that mounts with its text in it is often not announced. */}
        <SuccessBanner>{view.done && !view.done.link && o('sent', { name })}</SuccessBanner>
        {view.done ? (
          <Done view={view} name={name} />
        ) : view.preview && row ? (
          <Preview view={view} row={row} preview={view.preview} name={name} />
        ) : (
          <Times view={view} />
        )}
      </div>
    </Dialog>
  );
}

function Times({ view }: { view: TimeOfferView }) {
  const t = useTranslations('interviews.schedule');
  const o = useTranslations('interviews.timeOffer');
  const id = useId();
  const { problem } = view;
  const says = !problem
    ? null
    : problem.status === 'clash'
      ? o('clash', {
          at: new Date(problem.at),
          interviewer:
            view.interviewers.find((each) => each.value === view.interviewerUserId)?.label ?? t('anInterviewer'),
          clashAt: new Date(problem.clashAt),
          zone: zoneLabel(view.timeZone),
        })
      : problem.error === 'noTime' ||
          problem.error === 'tooMany' ||
          problem.error === 'sameTime' ||
          problem.error === 'notInterviewing' ||
          problem.error === 'failed'
        ? o(`errors.${problem.error}`)
        : t(`errors.${problem.error}`);
  return (
    <form
      className="flex flex-col gap-4"
      aria-describedby={says ? `${id}-error` : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void view.onPreview();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-interviewer`}>{t('interviewer')}</Label>
        <Select
          id={`${id}-interviewer`}
          value={view.interviewerUserId}
          onChange={(event) => view.onInterviewerChange(event.target.value)}
        >
          <option value="">{t('chooseInterviewer')}</option>
          {interviewersFor(view.interviewers, view.row?.jobId)
            .filter((option) => !option.pending)
            .map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
        </Select>
        <GuestsNotYet options={interviewersFor(view.interviewers, view.row?.jobId)} />
      </div>
      {view.fields.map((field, i) => (
        <fieldset key={i} className="flex flex-wrap gap-4">
          <legend className="mb-1 text-meta font-bold text-text-2">{o('time', { n: i + 1 })}</legend>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-date-${i}`}>{t('date')}</Label>
            <Input
              id={`${id}-date-${i}`}
              type="date"
              value={field.date}
              onChange={(event) => view.onFieldChange(i, { date: event.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-time-${i}`}>{t('time', { timeZone: zoneLabel(view.timeZone) })}</Label>
            <Input
              id={`${id}-time-${i}`}
              type="time"
              value={field.time}
              onChange={(event) => view.onFieldChange(i, { time: event.target.value })}
            />
          </div>
        </fieldset>
      ))}
      <p className="text-meta text-text-2">{o('help')}</p>
      <DialogFooter
        cancel={
          <Button type="button" onClick={view.onClose} disabled={view.pending}>
            {t('cancel')}
          </Button>
        }
        main={
          /* Not `disabled` while it waits: that would drop focus out of the dialog. The controller ignores a second press. */
          <Button type="submit" variant="primary" aria-busy={view.pending || undefined}>
            {o(view.pending ? 'checking' : 'preview')}
          </Button>
        }
      >
        {says && (
          <p id={`${id}-error`} role="alert" className="w-full text-meta font-bold text-err-text">
            {says}
          </p>
        )}
      </DialogFooter>
    </form>
  );
}

/** What the candidate gets, from the email's own copy; nothing is stored or sent until the confirm. */
function Preview({
  view,
  row,
  preview,
  name,
}: {
  view: TimeOfferView;
  row: InterviewRow;
  preview: NonNullable<TimeOfferView['preview']>;
  name: string;
}) {
  const o = useTranslations('interviews.timeOffer');
  const email = useTranslations('emails.interviewTimes');
  const facts = useTranslations('emails.interviewInvitation');
  const byLink = preview.linkReason !== null;
  return (
    <PreviewBanner
      title={o('previewTitle', { name })}
      confirmLabel={o(byLink ? 'makeLink' : 'send')}
      pendingLabel={o('sending')}
      cancelLabel={o('back')}
      errorMessage={o('errors.failed')}
      consequence={byLink ? o(`why.${preview.linkReason ?? 'off'}`, { name }) : o('consequence', { name })}
      onConfirm={view.onSend}
      onCancel={view.onBack}
    >
      <p className="text-meta font-bold text-text-2">{o('notSent')}</p>
      {view.offers[row.id]?.state === 'waiting' && <p className="mt-2 text-meta">{o('replaces')}</p>}
      {!byLink && (
        <p className="mt-2">
          <span className="text-text-2">{o('subject')} </span>
          {email('subject', { jobTitle: row.job })}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {[
          [facts('round'), row.roundName ?? facts('roundNumber', { n: row.round })],
          ...preview.times.map((at, i) => [
            email('time', { n: i + 1, count: preview.times.length }),
            facts('whenValue', { at: new Date(at), zone: zoneLabel(view.timeZone) }),
          ]),
          [facts('length'), facts('lengthValue', { minutes: INTERVIEW_MINUTES })],
        ].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-2">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3">
        {email.rich('ask', { at: new Date(preview.expiresAt), zone: zoneLabel(view.timeZone), hl: (chunks) => chunks })}
      </p>
      {!byLink && <p className="mt-3">{email('reply')}</p>}
    </PreviewBanner>
  );
}

// Focus lands on the link, so the keyboard path to "Copy" is one Tab; after an email, on Close.
const focusOnOpen = (element: HTMLElement | null) => element?.focus();

/** After the send: the link to copy, shown this once, or only Close. */
function Done({ view, name }: { view: TimeOfferView; name: string }) {
  const t = useTranslations('interviews.schedule');
  const o = useTranslations('interviews.timeOffer');
  const id = useId();
  const link = view.done?.link;
  return (
    <>
      {link && (
        <div className="flex flex-col gap-3">
          <p>{o('once', { name })}</p>
          <div className="flex flex-col gap-2">
            <Label htmlFor={id}>{o('link')}</Label>
            <div className="flex gap-2">
              <Input ref={focusOnOpen} id={id} readOnly value={link.url} className="flex-1" />
              <Button onClick={view.onCopy}>{o('copy')}</Button>
            </div>
          </div>
          <output className="block text-meta text-text-2">{view.copied && o(`copied.${view.copied}`)}</output>
        </div>
      )}
      <DialogFooter
        cancel={
          <Button {...(!link && { ref: focusOnOpen })} onClick={view.onClose}>
            {t('close')}
          </Button>
        }
      />
    </>
  );
}
