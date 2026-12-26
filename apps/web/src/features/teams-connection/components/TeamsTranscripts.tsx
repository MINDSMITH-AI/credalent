'use client';
// AIV-P2-100: "Allow Teams transcripts" in Settings, "Interviews". The Settings artboard draws no such row; it follows the
// section's others (what it is on the start side, the action on the end side). Listed deviation, until the canvas draws it.
import { useTranslations } from '@credalent/i18n/react';
import { CheckIcon, Chip, Note } from '@credalent/ui';
import type { TranscriptsView } from '../domain/teams.ts';
import { Submit } from './Submit.tsx';

export function TeamsTranscripts({ view, onAllow }: { view: TranscriptsView; onAllow: () => Promise<void> }) {
  const t = useTranslations('teams.transcripts');
  const { available, allowed, canEdit, outcome } = view;
  return (
    <div className="flex flex-col gap-3">
      {outcome && outcome !== 'allowed' && (
        <div role="alert">
          <Note tone="warn" lead={t(`outcome.${outcome}`)} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-border py-4">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
          <h3 className="text-body font-bold text-text">{t('title')}</h3>
          <p className="text-meta text-text-2">{t(available || allowed ? 'purpose' : 'unavailable')}</p>
          {available && !canEdit && <p className="text-meta text-text-2">{t('readOnly')}</p>}
        </div>
        {allowed && (
          <Chip tone="ok" icon={<CheckIcon className="size-3.5 shrink-0" />}>
            {t('allowed')}
          </Chip>
        )}
        {available && canEdit && (
          <form action={onAllow}>
            {/* Offered again once allowed: the way back when the organisation's admin took the access away. */}
            <Submit>{t(allowed ? 'allowAgain' : 'allow')}</Submit>
          </form>
        )}
      </div>
    </div>
  );
}
