import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TeamRoles } from '@/features/members/components/TeamRoles.tsx';
import { loadRoles } from '@/features/members/services/loadRoles.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { TeamHeader } from '../TeamHeader.tsx';
import { HandOverClient } from './HandOverClient.tsx';
import { OwnerChangeClient } from './OwnerChangeClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('members.rolesPage.title') };
}

// "Roles" (AIV-P2-208, R-Roles.dc.html): what each role can do, drawn from the permission map the server checks.
// `loadRoles` authorises `team.roles`: the owner, admins and recruiters; a hiring owner and an interviewer get the 403
// page. "Hand over the workspace" is the owner's and admins' (AIV-P2-206); "Stop this change" is only for the owner a
// change of owner by Credalent's operators names (AIV-P2-205).
export default async function TeamRolesPage() {
  await requireScreen('team');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const result = await inActiveWorkspace(loadRoles);
  if (!result) notFound();
  const { cards, table, manages, leads, handOver, ownerChange } = result.value;
  return (
    <>
      <TeamHeader current="roles" manages={manages} leads={leads} />
      <TeamRoles cards={cards} table={table} />
      {/* Mounted for the owner also when none waits, so "You stopped the change." outlives the page's next read. */}
      {ownerChange !== undefined && <OwnerChangeClient change={ownerChange} />}
      {handOver && <HandOverClient card={handOver} />}
    </>
  );
}
