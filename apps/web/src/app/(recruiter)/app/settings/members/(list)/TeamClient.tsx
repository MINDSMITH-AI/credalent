'use client';

import { JoinCard, JoinWaiting } from '@/features/members/components/JoinCard.tsx';
import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { PlacesLine } from '@/features/members/components/PlacesLine.tsx';
import type { JoinFacts } from '@/features/members/domain/join.ts';
import type { MemberRow, Places } from '@/features/members/domain/members.ts';
import { useCopyLink } from '@/features/members/hooks/useCopyLink.ts';
import { useJoinController } from '@/features/members/hooks/useJoinController.ts';
import { useMembersController } from '@/features/members/hooks/useMembersController.ts';

type Props = {
  rows: MemberRow[];
  /** Whether invitations go out by email here (OUTBOUND). */
  emails: boolean;
  /** Places used and the plan's limit (AIV-P2-207); null where nothing is limited. */
  places: Places | null;
  /** "Let colleagues join by themselves" and the requests waiting (AIV-P2-218). */
  join: JoinFacts;
};

/** The places line, the team list with its filters, pages and changes (AIV-P2-208), then "Let colleagues join". */
export function TeamClient({ rows, emails, places, join }: Props) {
  const view = useMembersController(rows);
  const panel = useCopyLink();
  const joining = useJoinController(join, places);
  return (
    <>
      {places && <PlacesLine places={places} />}
      <JoinWaiting facts={join} />
      <MembersTable view={view} emails={emails} link={view.state.link && panel(view.state.link)} />
      <JoinCard view={joining} />
    </>
  );
}
