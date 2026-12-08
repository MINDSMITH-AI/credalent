'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { Branding } from '@credalent/workspaces';
import { BrandingSection } from '@/features/branding/components/BrandingSection.tsx';
import { useBrandingController } from '@/features/branding/hooks/useBrandingController.ts';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';

export function BrandingClient({ branding, canEdit }: { branding: Branding; canEdit: boolean }) {
  const t = useTranslations('branding');
  return (
    <SettingsSection id="branding" title={t('title')} lead={t('intro')}>
      <BrandingSection view={useBrandingController(branding)} canEdit={canEdit} />
    </SettingsSection>
  );
}
