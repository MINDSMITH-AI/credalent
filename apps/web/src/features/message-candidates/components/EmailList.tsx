'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Chip, ClockIcon } from '@credalent/ui';
import type { EmailListView, TimelineEmail } from '../domain/message.ts';
import { Delivery } from './Recipients.tsx';

// "Emails" on the candidate's profile (AIV-P2-073, AIV-P2-074): the emails sent to them about this job, newest first,
// each with what it was, when, and where it stands ("Sent", "Not delivered"). No artboard draws it: the Message page
// promises "each candidate's timeline shows the email", and the profile's timeline is the score's (ScoreTimeline). It
// follows "Answers to your request": a card with a section heading and rows. Never the subject or the text. A copied
// email was not sent, so it is not here. A scheduled one (AIV-P2-075) reads "Scheduled for 19 Nov, 09:00 Gulf time"
// with "Cancel", as the ticket words it (the Message artboard draws only the "When" choice); Cancel asks no reason
// and no confirm: it only stops an email that has not gone, and is audited.

export function EmailList({
  emails,
  retryHref,
  view,
}: {
  emails: TimelineEmail[] | 'failed';
  retryHref: string;
  view?: EmailListView;
}) {
  const t = useTranslations();
  const zone = zoneLabel(useTimeZone());
  return (
    <Card>
      <section aria-labelledby="emails" className="flex flex-col gap-2">
        <h2 id="emails" ref={view?.heading} tabIndex={-1} className="font-display text-section text-text">
          {t('candidateProfile.emails.title')}
        </h2>
        {emails === 'failed' ? (
          <p className="text-body text-text-2">
            {t('candidateProfile.emails.failed')}{' '}
            <a href={retryHref} className="font-medium text-text underline underline-offset-2">
              {t('candidateProfile.emails.retry')}
            </a>
          </p>
        ) : (
          <ul>
            {emails.map((e) => (
              <li
                key={e.messageId}
                className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border py-3 first:border-t-0"
              >
                <span className="min-w-0 flex-[1_1_220px] text-body text-text">
                  {t('candidateProfile.emails.line', {
                    template: e.kind ? t(`messageCandidates.kinds.${e.kind}`) : t('candidateProfile.emails.other'),
                    date: e.at,
                  })}
                </span>
                {e.status === 'scheduled' && e.sendAfter ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <Chip icon={<ClockIcon className="size-3.5" />}>
                      {t('candidateProfile.emails.scheduled', { at: e.sendAfter, zone })}
                    </Chip>
                    {view && (
                      <Button
                        size="compact"
                        variant="ghost"
                        aria-label={t('candidateProfile.emails.cancelLabel', { at: e.sendAfter, zone })}
                        disabled={view.cancelling === e.messageId}
                        onClick={() => void view.onCancel(e.messageId)}
                      >
                        {t('candidateProfile.emails.cancel')}
                      </Button>
                    )}
                  </span>
                ) : (
                  <Delivery status={e.status} decided={false} />
                )}
              </li>
            ))}
          </ul>
        )}
        {view?.outcome === 'failed' && (
          <p role="alert" className="text-meta text-err-text">
            {t('candidateProfile.emails.cancelFailed')}
          </p>
        )}
        {/* Mounted empty with the list, so "Cancelled" is announced when it arrives. */}
        {view && (
          <output className="block text-meta text-text-2">
            {view.outcome === 'cancelled' && t('candidateProfile.emails.cancelled')}
          </output>
        )}
      </section>
    </Card>
  );
}
