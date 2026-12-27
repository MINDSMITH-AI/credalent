'use client';

import { TeamInvite } from '@/features/ops/components/TeamInvite.tsx';
import { useTeamInviteController } from '@/features/ops/hooks/useTeamInviteController.ts';

/** The add-people form with its preview (AIV-P2-202). */
export function TeamInviteClient({ onTeam, now, emails }: { onTeam: string[]; now: Date; emails: boolean }) {
  return <TeamInvite view={useTeamInviteController(onTeam, now)} emails={emails} />;
}
