'use client';

import { NewWorkspace } from '@/features/ops/components/NewWorkspace.tsx';
import { useNewWorkspaceController } from '@/features/ops/hooks/useNewWorkspaceController.ts';

export function NewWorkspaceClient() {
  return <NewWorkspace {...useNewWorkspaceController()} />;
}
