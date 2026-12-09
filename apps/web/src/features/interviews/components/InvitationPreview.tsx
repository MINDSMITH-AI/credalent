'use client';

// AIV-P2-090: the candidate's interview invitation as a preview, in the Schedule dialog once the time is saved. It shows
// the email the candidate will get (the Message artboard's Round 2 draft, with a "When" row in place of "Choose a
// time"), drafted from the same copy as the email itself (`emails.interviewInvitation`), in the shared preview card.
// Deviation: the greeting and the footer (privacy and delete-data links) are left out of the card; they are the same on
// every candidate email. Where Credalent's email is off (AIV-P1-307) it is the same card with "Create link" and no
// subject line (the text to copy has none): the recruiter copies the link and the text and sends them themselves.
// Deviation (AIV-P1-199): the page-link button shows its bold name only, with no address under it, because the link
// is made when the invitation is sent.
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { INTERVIEW_MINUTES } from '@credalent/notifications';
import { PreviewBanner } from '@credalent/ui';
import type { InvitationDraft } from '../domain/invitation.ts';
import type { ScheduleView } from '../domain/schedule.ts';

export function InvitationPreview({ view, draft }: { view: ScheduleView; draft: InvitationDraft }) {
  const t = useTranslations('interviews.invitation');
  const email = useTranslations('emails.interviewInvitation');
  // Where email is off the same card creates the link instead of sending (AIV-P1-307).
  const link = !view.canInvite;
  const name = draft.candidate ?? t('unnamed');
  const rows: [string, string][] = [
    [email('round'), draft.roundName ?? email('roundNumber', { n: draft.round })],
    [email('with'), draft.interviewer],
    [email('when'), email('whenValue', { at: new Date(draft.scheduledAt), zone: zoneLabel(view.timeZone) })],
    [email('length'), email('lengthValue', { minutes: INTERVIEW_MINUTES })],
  ];
  return (
    <PreviewBanner
      title={t('title', { name })}
      confirmLabel={link ? t('link.create') : t('send')}
      pendingLabel={link ? t('link.creating') : t('sending')}
      cancelLabel={t('notNow')}
      footer={t('footer')}
      errorMessage={link ? t('link.errors.failed') : t('errors.failed')}
      consequence={link ? t('link.consequence', { name }) : t('consequence', { name })}
      onConfirm={view.onSendInvitation}
      onCancel={view.onNotNow}
    >
      <p className="text-meta font-semibold text-text-2">{link ? t('link.notSent') : t('notSent')}</p>
      {draft.moved && <p className="mt-2 text-meta">{link ? t('link.moved') : t('moved')}</p>}
      {!link && (
        <p className="mt-2">
          <span className="text-text-2">{t('subject')} </span>
          {email('subject', { jobTitle: draft.job })}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-2">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {draft.competencies.length > 0 && (
        <p className="mt-3">{email('expect', { list: draft.competencies.join(', ') })}</p>
      )}
      {draft.meetingTool && <p className="mt-3">{email(`call.${draft.meetingTool}`)}</p>}
      <p className="mt-3">{email('pageLead')}</p>
      {/* The page link is made when the invitation is sent, or the link created: only the button's name is drafted here. */}
      <p className="mt-3 font-semibold">{email('button')}</p>
      <p className="mt-3">{email.rich('reply', { hl: (chunks) => chunks })}</p>
      {view.invitationError && (
        <p role="alert" className="mt-3 text-meta font-semibold text-err-text">
          {link
            ? t(`link.errors.${view.invitationError === 'noEmail' ? 'failed' : view.invitationError}`)
            : t(`errors.${view.invitationError}`)}
        </p>
      )}
    </PreviewBanner>
  );
}
