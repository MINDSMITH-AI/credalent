import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadProfile } from '@/features/account/services/loadProfile.ts';
import { loadConnectedApps } from '@/features/connected-apps/services/loadConnectedApps.ts';
import { outcomeOf } from '@/features/teams-connection/domain/teams.ts';
import { loadTeams } from '@/features/teams-connection/services/loadTeams.ts';
import { PageLayout } from '@credalent/ui';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace } from '@/server/workspace';
import { ConnectedAppsClient } from './ConnectedAppsClient.tsx';

// The page title names the page only, never the member's name or email (AIV-P1-382).
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('shell.nav.account') };
}

// The member's own account page (AIV-P1-228, AIV-P1-382): every role, each for their own profile and connected apps only.
// shortcut: the time zone and language are the workspace's, shown read only; a per-person choice needs a user-level
// store (a column on identity.user), added when a pilot member asks for a zone that differs from the workspace's.
export default async function AccountPage({ searchParams }: PageProps<'/app/account'>) {
  await requireScreen('account');
  const result = await inActiveWorkspace(async (ctx) => ({
    profile: await loadProfile(ctx),
    apps: await loadConnectedApps(ctx),
    teams: await loadTeams(ctx),
  }));
  if (!result?.value.profile) notFound();
  const { profile, apps, teams } = result.value;
  const outcome = outcomeOf((await searchParams).teams);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <PageLayout title={t('shell.nav.account')} description={t('account.description')}>
      <ConnectedAppsClient apps={apps} profile={profile} teams={teams && { ...teams, outcome }} />
    </PageLayout>
  );
}
