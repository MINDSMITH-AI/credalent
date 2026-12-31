'use client';

import { useTranslations } from '@credalent/i18n/react';
import { LockedMore, Note } from '@credalent/ui';
import type { Branding } from '@credalent/workspaces';
import { BrandingSection } from '@/features/branding/components/BrandingSection.tsx';
import { useBrandingController } from '@/features/branding/hooks/useBrandingController.ts';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';

// Deviation (ADR-023 point 6): no artboard draws the plan lock. Losing the feature takes nothing away, so the saved
// branding, which client pages still use, is shown read-only under the locked note.

export function BrandingClient({
  branding,
  canEdit,
  locked = false,
  agency,
}: {
  agency: boolean;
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
      <BrandingSection
        view={view}
        canEdit={canEdit && !locked}
        clientPacks={agency}
        lockedNote={
          locked ? (
            <div className="mb-4">
              <Note tone="warn" lead={tl('title')}>
                {tl('ask')}
              </Note>
              <LockedMore />
            </div>
          ) : undefined
        }
      />
    </SettingsSection>
  );
}
