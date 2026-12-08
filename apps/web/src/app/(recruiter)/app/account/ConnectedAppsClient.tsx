'use client';

import { ConnectedAppsSection } from '@/features/connected-apps/components/ConnectedAppsSection.tsx';
import type { ConnectedApp } from '@/features/connected-apps/domain/connectedApps.ts';
import { useConnectedAppsController } from '@/features/connected-apps/hooks/useConnectedAppsController.ts';
import { YourSessions } from '@/features/settings/components/YourSessions.tsx';
import { signOutEverywhere } from '@/features/settings/services/signOutEverywhere.ts';

// "Your sessions" (AIV-P1-398) sits on the account page, every role's own, not in Settings: an admin without a fresh
// second factor cannot open Settings (AIV-P1-396), and must still be able to sign out everywhere.
export function ConnectedAppsClient({ apps }: { apps: ConnectedApp[] }) {
  return (
    <div className="flex flex-col gap-6">
      <ConnectedAppsSection view={useConnectedAppsController(apps)} />
      <YourSessions onSignOutEverywhere={signOutEverywhere} />
    </div>
  );
}
