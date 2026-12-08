'use client';

import { AllPeople } from '@/features/people/components/AllPeople.tsx';
import { useAllPeopleController } from '@/features/people/hooks/useAllPeopleController.ts';
import { useArchiveController } from '@/features/people/hooks/useArchiveController.ts';

export function AllPeopleClient() {
  const view = useAllPeopleController();
  return <AllPeople view={view} archive={useArchiveController(view.reload)} />;
}
