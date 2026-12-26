'use client';

import { ProfileSection } from '@/features/account/components/ProfileSection.tsx';
import type { Profile } from '@/features/account/domain/profile.ts';
import { useProfileController } from '@/features/account/hooks/useProfileController.ts';
import { ConnectedAppsSection } from '@/features/connected-apps/components/ConnectedAppsSection.tsx';
import type { ConnectedApp } from '@/features/connected-apps/domain/connectedApps.ts';
import { useConnectedAppsController } from '@/features/connected-apps/hooks/useConnectedAppsController.ts';
import { TeamsSection } from '@/features/teams-connection/components/TeamsSection.tsx';
import type { TeamsView } from '@/features/teams-connection/domain/teams.ts';
import { connectTeams, disconnectTeams } from '@/features/teams-connection/services/connectTeams.ts';
import { YourSessions } from '@/features/settings/components/YourSessions.tsx';
import { signOutEverywhere } from '@/features/settings/services/signOutEverywhere.ts';

// "Your sessions" (AIV-P1-398) sits on the account page, every role's own, not in Settings: an admin without a fresh
// second factor cannot open Settings (AIV-P1-396), and must still be able to sign out everywhere.
/**
 * Your account: the profile, Microsoft Teams for who schedules interviews (AIV-P1-198), the connected apps and the
 * sessions (AIV-P1-382, AIV-P1-228, AIV-P1-398).
 */
export function ConnectedAppsClient({
  apps,
  profile,
  teams,
}: {
  apps: ConnectedApp[];
  profile: Profile;
  teams: TeamsView | null;
}) {
  return (
    <div className="flex flex-col gap-8">
      <ProfileSection view={useProfileController(profile.displayName)} profile={profile} />
      {teams && <TeamsSection view={teams} onConnect={connectTeams} onDisconnect={disconnectTeams} />}
      <ConnectedAppsSection view={useConnectedAppsController(apps)} />
      <YourSessions onSignOutEverywhere={signOutEverywhere} />
    </div>
  );
}
