import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TeamRoles } from '@/features/members/components/TeamRoles.tsx';
import { loadRoles } from '@/features/members/services/loadRoles.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { TeamHeader } from '../TeamHeader.tsx';
import { HandOverClient } from './HandOverClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('members.rolesPage.title') };
}

// "Roles" (AIV-P2-208, R-Roles.dc.html): what each role can do, drawn from the permission map the server checks.
// `loadRoles` authorises `team.roles`: the owner, admins and recruiters; a hiring owner and an interviewer get the 403
// page. "Hand over the workspace" is the owner's and admins' (AIV-P2-206).
export default async function TeamRolesPage() {
  await requireScreen('team');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const result = await inActiveWorkspace(loadRoles);
  if (!result) notFound();
  const { cards, table, manages, leads, handOver } = result.value;
  return (
    <>
      <TeamHeader current="roles" manages={manages} leads={leads} />
      <TeamRoles cards={cards} table={table} />
      {handOver && <HandOverClient card={handOver} />}
    </>
  );
}
