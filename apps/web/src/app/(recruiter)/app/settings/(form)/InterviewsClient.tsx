'use client';

import { useTranslations } from '@credalent/i18n/react';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { TeamsTranscripts } from '@/features/teams-connection/components/TeamsTranscripts.tsx';
import type { TranscriptsView } from '@/features/teams-connection/domain/teams.ts';
import { allowTeamsTranscripts } from '@/features/teams-connection/services/connectTeams.ts';

/** Settings > "Interviews" (AIV-P2-100). */
export function InterviewsClient({ view }: { view: TranscriptsView }) {
  const t = useTranslations('settings.interviews');
  return (
    <SettingsSection id="interviews" title={t('title')}>
      <TeamsTranscripts view={view} onAllow={allowTeamsTranscripts} />
    </SettingsSection>
  );
}
