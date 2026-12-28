'use client';

import { AddPeople } from '@/features/members/components/AddPeople.tsx';
import type { GroupChoice } from '@/features/members/domain/addPeople.ts';
import type { Option, Places } from '@/features/members/domain/members.ts';
import { useAddPeopleController } from '@/features/members/hooks/useAddPeopleController.ts';

type Props = {
  jobs: Option[];
  clients: Option[] | null;
  places: Places | null;
  onTeam: string[];
  groups: GroupChoice[];
  leads: boolean;
  groupId?: string | undefined;
  outbound: boolean;
};

/** The add-people form with its preview (AIV-P2-209). */
export function AddPeopleClient(data: Props) {
  return <AddPeople view={useAddPeopleController(data)} outbound={data.outbound} />;
}
