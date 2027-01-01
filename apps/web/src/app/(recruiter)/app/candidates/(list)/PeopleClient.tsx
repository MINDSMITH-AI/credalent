'use client';

import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useAskAssistant } from '@/features/assistant';
import { PlanNextProblem } from '@/features/interviews/components/PlanNextRound.tsx';
import { usePlanNextController } from '@/features/interviews/hooks/usePlanNextController.ts';
import { People } from '@/features/people/components/People.tsx';
import type { PeopleData } from '@/features/people/domain/people.ts';
import { usePeopleController } from '@/features/people/hooks/usePeopleController.ts';

export function PeopleClient({ data, show }: { data: PeopleData; show: ReactNode }) {
  const router = useRouter();
  const planNext = usePlanNextController(() => router.push('/app/interviews'));
  const ask = useAskAssistant();
  return (
    <>
      <PlanNextProblem view={planNext} />
      <People show={show} view={usePeopleController(data)} onAsk={ask ?? undefined} planNext={planNext} />
    </>
  );
}
