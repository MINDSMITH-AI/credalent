'use client';

import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { PlacesLine } from '@/features/members/components/PlacesLine.tsx';
import type { MemberRow, Option, Places } from '@/features/members/domain/members.ts';
import { useCopyLink } from '@/features/members/hooks/useCopyLink.ts';
import { useMembersController } from '@/features/members/hooks/useMembersController.ts';

type Props = {
  rows: MemberRow[];
  jobs: Option[];
  clients: Option[] | null;
  /** Whether invitations go out by email here (OUTBOUND). */
  emails: boolean;
  /** Places used and the plan's limit (AIV-P2-207); null where nothing is limited. */
  places: Places | null;
};

/** The places line, then the team list with its filters, pages and changes (AIV-P2-208). */
export function TeamClient({ rows, jobs, clients, emails, places }: Props) {
  const view = useMembersController(rows);
  const panel = useCopyLink();
  return (
    <>
      {places && <PlacesLine places={places} />}
      <MembersTable
        view={view}
        jobs={jobs}
        clients={clients}
        emails={emails}
        link={view.state.link && panel(view.state.link)}
      />
    </>
  );
}
