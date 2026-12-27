'use client';

import { AddPeople } from '@/features/members/components/AddPeople.tsx';
import type { Option, Places } from '@/features/members/domain/members.ts';
import { useAddPeopleController } from '@/features/members/hooks/useAddPeopleController.ts';

type Props = {
  jobs: Option[];
  clients: Option[] | null;
  places: Places | null;
  onTeam: string[];
  outbound: boolean;
};

/** The add-people form with its preview (AIV-P2-209). */
export function AddPeopleClient({ jobs, clients, outbound, ...data }: Props) {
  return (
    <AddPeople view={useAddPeopleController({ ...data, outbound })} jobs={jobs} clients={clients} outbound={outbound} />
  );
}
