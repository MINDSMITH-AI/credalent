'use client';

import { AllPeople } from '@/features/people/components/AllPeople.tsx';
import { useAllPeopleController } from '@/features/people/hooks/useAllPeopleController.ts';

export function AllPeopleClient() {
  return <AllPeople view={useAllPeopleController()} />;
}
