'use client';

import { NewRequestForm } from '@/features/support/components/NewRequestForm.tsx';
import type { KnownProblem } from '@/features/support/domain/help.ts';
import { useFollowController } from '@/features/support/hooks/useFollowController.ts';
import { useNewRequestController } from '@/features/support/hooks/useNewRequestController.ts';

export function NewRequestClient({ problems }: { problems: KnownProblem[] }) {
  return <NewRequestForm view={useNewRequestController()} problems={problems} follow={useFollowController()} />;
}
