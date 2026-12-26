'use client';

import { NewRequestForm } from '@/features/support/components/NewRequestForm.tsx';
import { useNewRequestController } from '@/features/support/hooks/useNewRequestController.ts';

export function NewRequestClient() {
  return <NewRequestForm view={useNewRequestController()} />;
}
