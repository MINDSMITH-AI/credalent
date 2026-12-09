'use client';

import { ProfileSection } from '@/features/account/components/ProfileSection.tsx';
import type { Profile } from '@/features/account/domain/profile.ts';
import { useProfileController } from '@/features/account/hooks/useProfileController.ts';
import { ConnectedAppsSection } from '@/features/connected-apps/components/ConnectedAppsSection.tsx';
import type { ConnectedApp } from '@/features/connected-apps/domain/connectedApps.ts';
import { useConnectedAppsController } from '@/features/connected-apps/hooks/useConnectedAppsController.ts';

/** Your account: the profile, then the connected apps (AIV-P1-382, AIV-P1-228). */
export function ConnectedAppsClient({ apps, profile }: { apps: ConnectedApp[]; profile: Profile }) {
  return (
    <div className="flex flex-col gap-8">
      <ProfileSection view={useProfileController(profile.displayName)} profile={profile} />
      <ConnectedAppsSection view={useConnectedAppsController(apps)} />
    </div>
  );
}
