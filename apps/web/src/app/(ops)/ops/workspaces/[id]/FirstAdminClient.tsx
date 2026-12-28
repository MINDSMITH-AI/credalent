'use client';

import { FirstAdminInvitation } from '@/features/ops/components/FirstAdminInvitation.tsx';
import type { FirstAdmin } from '@/features/ops/domain/firstAdmin.ts';
import { useFirstAdminController } from '@/features/ops/hooks/useFirstAdminController.ts';

/** Stays mounted once someone joined, so what the last press did outlives the refresh that removes the actions. */
export function FirstAdminClient({ workspaceId, invitation }: { workspaceId: string; invitation: FirstAdmin | null }) {
  return <FirstAdminInvitation {...useFirstAdminController(workspaceId, invitation)} />;
}
