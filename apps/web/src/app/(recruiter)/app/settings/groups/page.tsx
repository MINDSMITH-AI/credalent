import { notFound } from 'next/navigation';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { loadGroups } from '@/features/members/services/loadGroups.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { GroupsClient } from './GroupsClient.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('members.groups.title'),
});

// "Groups" (AIV-P2-216, R-Groups.dc.html; Groups.tsx lists the deviations). `loadGroups` refuses whoever may not see
// them, as this folder's layout does above the loading state.
export default async function GroupsPage() {
  // Under Settings, whose layout above says what a role may open; this folder's layout has asked for the groups.
  await requireScreen('settings');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const loaded = await inActiveWorkspace(loadGroups);
  if (!loaded) notFound();
  return <GroupsClient data={loaded.value} />;
}
