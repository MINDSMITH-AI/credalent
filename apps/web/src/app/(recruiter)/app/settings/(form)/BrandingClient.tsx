'use client';

import { useTranslations } from '@credalent/i18n/react';
import { LockedState } from '@credalent/ui';
import type { Branding } from '@credalent/workspaces';
import { BrandingSection } from '@/features/branding/components/BrandingSection.tsx';
import { useBrandingController } from '@/features/branding/hooks/useBrandingController.ts';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';

export function BrandingClient({
  branding,
  canEdit,
  locked = false,
}: {
  branding: Branding;
  canEdit: boolean;
  /** The plan has no workspace branding (AIV-P5-070): what was saved is kept, emails use the default look. */
  locked?: boolean;
}) {
  const t = useTranslations('branding');
  const tl = useTranslations('featureLock');
  const view = useBrandingController(branding);
  return (
    <SettingsSection id="branding" title={t('title')}>
      {locked ? (
        <LockedState title={tl('title')} level={2}>
          {tl('ask')}
        </LockedState>
      ) : (
        <BrandingSection view={view} canEdit={canEdit} />
      )}
    </SettingsSection>
  );
}
