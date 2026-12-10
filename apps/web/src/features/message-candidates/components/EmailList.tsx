'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import type { TimelineEmail } from '../domain/message.ts';
import { Delivery } from './Recipients.tsx';

// "Emails" on the candidate's profile (AIV-P2-073, AIV-P2-074): the emails sent to them about this job, newest first,
// each with what it was, when, and where it stands ("Sent", "Not delivered"). No artboard draws it: the Message page
// promises "each candidate's timeline shows the email", and the profile's timeline is the score's (ScoreTimeline). It
// follows "Answers to your request": a card with a section heading and rows. Never the subject or the text. A copied
// email was not sent, so it is not here. Each row is drawn from its data alone, so another status (a scheduled send,
// AIV-P2-075) adds a row state, not an option.

export function EmailList({ emails, retryHref }: { emails: TimelineEmail[] | 'failed'; retryHref: string }) {
  const t = useTranslations();
  return (
    <Card>
      <section aria-labelledby="emails" className="flex flex-col gap-2">
        <h2 id="emails" className="font-display text-section text-text">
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
                <Delivery status={e.status} decided={false} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}
