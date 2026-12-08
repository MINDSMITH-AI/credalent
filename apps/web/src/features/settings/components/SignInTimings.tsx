import { useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import { SIGN_IN_KEYS, type SettingsView } from '../domain/settings.ts';
import { FoldedTimings, SaveArea } from './SettingFields.tsx';

/**
 * Members and roles > "Invitations and sign-in" (AIV-P1-108): how long invitations and sign-ins last, folded; not on
 * the artboard. Its save is a secondary button: "Invite member" is the section's one primary.
 */
export function SignInTimings({ view, canEdit }: { view: SettingsView; canEdit: boolean }) {
  const t = useTranslations('settings.signIn');
  return (
    <Card>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (canEdit) void view.onSave();
        }}
      >
        <FoldedTimings title={t('title')} help={t('help')} keys={SIGN_IN_KEYS} view={view} canEdit={canEdit}>
          {canEdit && <SaveArea view={view} label={t('save')} variant="secondary" />}
        </FoldedTimings>
      </form>
    </Card>
  );
}
