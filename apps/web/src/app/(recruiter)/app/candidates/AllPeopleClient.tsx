'use client';

import type { ReactNode } from 'react';
import { AllPeople } from '@/features/people/components/AllPeople.tsx';
import { useAllPeopleController } from '@/features/people/hooks/useAllPeopleController.ts';
import { useArchiveController } from '@/features/people/hooks/useArchiveController.ts';

export function AllPeopleClient({ show }: { show: ReactNode }) {
  const view = useAllPeopleController();
  return <AllPeople show={show} view={view} archive={useArchiveController(view.reload)} />;
}
