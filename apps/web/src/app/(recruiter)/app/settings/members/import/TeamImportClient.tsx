'use client';

import { TeamImport } from '@/features/members/components/TeamImport.tsx';
import type { TeamImportData } from '@/features/members/domain/teamImport.ts';
import { useTeamImportController } from '@/features/members/hooks/useTeamImportController.ts';

/** The list of new people: brought, checked and sent (AIV-P2-210, AIV-P2-211). */
export function TeamImportClient({ outbound, ...data }: TeamImportData & { outbound: boolean }) {
  return <TeamImport view={useTeamImportController(data)} outbound={outbound} />;
}
