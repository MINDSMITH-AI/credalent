'use client';

import { OperatorTeam } from '@/features/ops/components/OperatorTeam.tsx';
import type { TeamRow } from '@/features/ops/domain/team.ts';
import { useOperatorTeamController } from '@/features/ops/hooks/useOperatorTeamController.ts';

/** The team list with its filter and pages (AIV-P2-201), and its invitations' "Send again" and "Take back" (AIV-P2-202). */
export function OperatorTeamClient({ rows, now, emails }: { rows: TeamRow[]; now: Date; emails: boolean }) {
  return <OperatorTeam view={useOperatorTeamController(rows, now, emails)} />;
}
