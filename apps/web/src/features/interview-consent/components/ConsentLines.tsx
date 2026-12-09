'use client';

// AIV-P1-200: what the candidate agreed to, as the live page's header and the calendar's panel show it: "Transcription
// agreed" or "Notes only", "Tasks agreed" or "No tasks", "Extra time requested", each a status badge (icon and word).
// Yes and no share one neutral tone, so neither reads as pass or fail: declining never counts against the candidate (AGENTS.md 1.5).
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { StatusBadge } from '@credalent/ui';
import { stoppedDuringCall, type ConsentView } from '../domain/consent.ts';

export function ConsentLines({
  consent,
  scheduledAt,
}: {
  /** Null or missing: no answer, which counts as no. */
  consent: ConsentView | null | undefined;
  scheduledAt: string | null;
}) {
  const t = useTranslations('interviews.consent');
  const zone = zoneLabel(useTimeZone());
  const stopped = stoppedDuringCall(consent, scheduledAt);
  return (
    <ul aria-label={t('label')} className="flex flex-wrap items-center gap-2">
      <li>
        {consent?.transcription ? (
          <StatusBadge status="informational" label={t('transcription')} />
        ) : (
          <StatusBadge status="informational" label={stopped ? t('notesFrom', { at: stopped, zone }) : t('notes')} />
        )}
      </li>
      <li>
        {consent?.challenges ? (
          <StatusBadge status="informational" label={t('tasks')} />
        ) : (
          <StatusBadge status="informational" label={t('noTasks')} />
        )}
      </li>
      {consent?.extraTime && (
        <li>
          <StatusBadge status="informational" label={t('extraTime')} />
        </li>
      )}
    </ul>
  );
}

/** The questions the candidate was asked, in the wording version they answered (`interviewJoin.consent.<version>`). */
export function ConsentWording({ version }: { version: string }) {
  // shortcut: one wording exists (interview-consent@1); a second version adds its namespace here and picks by `version`,
  // so an answer given on the first keeps showing the words it was asked in. An unknown version shows nothing.
  const t = useTranslations('interviewJoin.consent.interview-consent@1');
  const label = useTranslations('interviews.consent');
  if (version !== 'interview-consent@1') return null;
  return (
    <details className="text-meta text-text-2">
      <summary className="min-h-10 cursor-pointer font-semibold hover:text-text">{label('asked')}</summary>
      <div className="flex max-w-[62ch] flex-col gap-2 pb-2">
        <p>{t('transcriptionQuestion')}</p>
        <p>{t('transcriptionDetail')}</p>
        <p>{t('challengesQuestion')}</p>
        <p>{t('challengesDetail')}</p>
        <p>{t('extraTime')}</p>
      </div>
    </details>
  );
}
