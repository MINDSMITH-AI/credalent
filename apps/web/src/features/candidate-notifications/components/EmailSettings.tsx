import { useTranslations } from '@credalent/i18n/react';
import { Card, Checkbox } from '@credalent/ui';
import { ALWAYS_EMAILED, EMAIL_SUBJECTS, type EmailChoices, type NotificationsModel } from '../domain/notifications.ts';

/** "How we tell you" (AIV-P2-193): email only, saved as each box is ticked. */
export function EmailSettings({ choices, model }: { choices: EmailChoices; model: NotificationsModel }) {
  const t = useTranslations('candidate.notifications.choices');
  // Only these two need a line of their own.
  const notes: Partial<Record<(typeof EMAIL_SUBJECTS)[number], string>> = {
    asked: t('note.asked'),
    interview: t('note.interview'),
  };
  return (
    <Card as="section" level={2} title={t('title')}>
      <ul>
        {EMAIL_SUBJECTS.map((subject) => (
          <li key={subject} className="border-t border-border py-1.5">
            <Checkbox
              className="w-full justify-between"
              label={<span className="order-first flex-1 font-bold">{t(`subject.${subject}`)}</span>}
              aria-label={t('emailFor', { subject: t(`subject.${subject}`) })}
              aria-describedby={notes[subject] && `choice-${subject}`}
              checked={choices[subject]}
              disabled={subject === ALWAYS_EMAILED || model.pending}
              onChange={(event) => subject !== 'interview' && model.onChoice({ subject, email: event.target.checked })}
            />
            {notes[subject] && (
              <p id={`choice-${subject}`} className="text-meta text-text-2">
                {notes[subject]}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-meta text-text-2">{t('score')}</p>
    </Card>
  );
}
