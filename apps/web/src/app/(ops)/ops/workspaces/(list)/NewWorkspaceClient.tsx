'use client';

import type { PageHeaderProps } from '@credalent/ui';
import { NewWorkspace } from '@/features/ops/components/NewWorkspace.tsx';
import { useNewWorkspaceController } from '@/features/ops/hooks/useNewWorkspaceController.ts';

export function NewWorkspaceClient({ header }: { header: Omit<PageHeaderProps, 'actions'> }) {
  return <NewWorkspace {...useNewWorkspaceController()} header={header} />;
}
