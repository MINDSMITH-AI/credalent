import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { OperatorRoles } from '@/features/ops/components/OperatorRoles.tsx';
import { roleHolders } from '@/features/ops/domain/team.ts';
import { platformOperator, teamList } from '@/server/operator';
import { TeamHeader } from '../TeamHeader.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('team.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.team.rolesPage.title') };
}

// What each operator role can do (AIV-P2-201, A-Roles.dc.html), generated from the permission map the server checks.
export default async function TeamRolesPage() {
  await platformOperator('team.manage');
  return (
    <>
      <TeamHeader current="roles" />
      <OperatorRoles holders={roleHolders((await teamList()).rows)} />
    </>
  );
}
