'use client';

import type { ReactNode } from 'react';
import { useAskAssistant } from '@/features/assistant';
import { People } from '@/features/people/components/People.tsx';
import type { PeopleData } from '@/features/people/domain/people.ts';
import { usePeopleController } from '@/features/people/hooks/usePeopleController.ts';

export function PeopleClient({ data, show }: { data: PeopleData; show: ReactNode }) {
  return <People show={show} view={usePeopleController(data)} onAsk={useAskAssistant() ?? undefined} />;
}
