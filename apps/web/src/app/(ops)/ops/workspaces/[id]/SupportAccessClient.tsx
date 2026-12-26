'use client';

import { SupportAccessPanel } from '@/features/ops/components/SupportAccessPanel.tsx';
import type { SupportAccessPanel as Panel } from '@/features/ops/domain/supportAccess.ts';
import { useSupportAccessController } from '@/features/ops/hooks/useSupportAccessController.ts';

export function SupportAccessClient({ panel, primary }: { panel: Panel; primary: boolean }) {
  return (
    <SupportAccessPanel
      panel={panel}
      primary={primary}
      view={useSupportAccessController({ workspaceId: panel.workspaceId })}
    />
  );
}
