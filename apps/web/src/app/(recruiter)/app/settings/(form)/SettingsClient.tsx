'use client';

import { HiringDefaults } from '@/features/settings/components/HiringDefaults.tsx';
import { SettingsNav } from '@/features/settings/components/SettingsNav.tsx';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { DEFAULTS_KEYS, type SettingsSectionId, type WorkspaceSettings } from '@/features/settings/domain/settings.ts';
import { useSectionInView } from '@/features/settings/hooks/useSectionInView.ts';
import { useSettingsController } from '@/features/settings/hooks/useSettingsController.ts';

export function SectionsNav({ sections }: { sections: SettingsSectionId[] }) {
  return <SettingsNav sections={sections} current={useSectionInView(sections)} />;
}

export function HiringDefaultsClient({ settings, canEdit }: { settings: WorkspaceSettings; canEdit: boolean }) {
  const t = useTranslations('settings.defaults');
  return (
    <SettingsSection id="defaults" title={t('title')} lead={t('lead')}>
      <HiringDefaults view={useSettingsController(settings, DEFAULTS_KEYS)} canEdit={canEdit} />
    </SettingsSection>
  );
}
