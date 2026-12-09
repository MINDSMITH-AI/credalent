'use client';

import { HiringDefaults } from '@/features/settings/components/HiringDefaults.tsx';
import { SettingsNav } from '@/features/settings/components/SettingsNav.tsx';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { ChoiceRow } from '@/features/settings/components/ChoiceRow.tsx';
import { TIME_ZONES, WORK_WEEKS, type TimeZone, type WorkWeek } from '@/features/settings/domain/choice.ts';
import { useChoiceController } from '@/features/settings/hooks/useChoiceController.ts';
import { setTimeZone } from '@/features/settings/services/setTimeZone.ts';
import { setWorkWeek } from '@/features/settings/services/setWorkWeek.ts';
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { DEFAULTS_KEYS, type SettingsSectionId, type WorkspaceSettings } from '@/features/settings/domain/settings.ts';
import { useSectionInView } from '@/features/settings/hooks/useSectionInView.ts';
import { useSettingsController } from '@/features/settings/hooks/useSettingsController.ts';

export function SectionsNav({ sections }: { sections: SettingsSectionId[] }) {
  return <SettingsNav sections={sections} current={useSectionInView(sections)} />;
}

export function HiringDefaultsClient(props: { settings: WorkspaceSettings; canEdit: boolean; workspace: string }) {
  const { settings, canEdit, workspace } = props;
  const t = useTranslations('settings.defaults');
  const tWeek = useTranslations('settings.workWeek');
  const tZone = useTranslations('settings.timeZone');
  const week = useChoiceController<WorkWeek>(settings.workWeek, async (workWeek, reason) =>
    setWorkWeek({ workWeek, reason }),
  );
  const zone = useChoiceController<TimeZone>(settings.timeZone, async (timeZone, reason) =>
    setTimeZone({ timeZone, reason }),
  );
  return (
    <SettingsSection id="defaults" title={t('title')} lead={t('lead')}>
      <HiringDefaults view={useSettingsController(settings, DEFAULTS_KEYS)} canEdit={canEdit} />
      <ChoiceRow
        view={week}
        canEdit={canEdit}
        workspace={workspace}
        t={tWeek}
        options={WORK_WEEKS}
        label={(option) => tWeek(`week.${option}`)}
        testId="work-week"
      />
      <ChoiceRow
        view={zone}
        canEdit={canEdit}
        workspace={workspace}
        t={tZone}
        options={TIME_ZONES}
        label={zoneLabel}
        testId="time-zone"
      />
    </SettingsSection>
  );
}
