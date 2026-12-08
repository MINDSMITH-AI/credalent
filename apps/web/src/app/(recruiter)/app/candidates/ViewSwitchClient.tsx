'use client';

import { PeopleViewSwitch } from '@/features/people/components/PeopleViewSwitch.tsx';
import type { PeopleViewName } from '@/features/people/domain/viewParam.ts';
import { usePeopleViewSwitch } from '@/features/people/hooks/usePeopleViewSwitch.ts';

export function ViewSwitchClient({ value }: { value: PeopleViewName }) {
  const onChange = usePeopleViewSwitch();
  return <PeopleViewSwitch value={value} onChange={onChange} />;
}
