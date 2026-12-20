'use client';

import { InvitePreviewDialog } from '@/features/invitations/components/InvitePreviewDialog.tsx';
import { useInviteController } from '@/features/invitations/hooks/useInviteController.ts';
import { MatchList } from '@/features/ranking/components/MatchList.tsx';
import type { MatchData } from '@/features/ranking/domain/matches.ts';
import { useMatchesController } from '@/features/ranking/hooks/useMatchesController.ts';

function Ready({ data }: { data: MatchData }) {
  const view = useMatchesController(data);
  const invite = useInviteController(data.jobId);
  return (
    <MatchList
      state={{
        status: 'ready',
        data,
        view,
        onInvite: (personId) => void invite.onOpen(personId),
        inviting: <InvitePreviewDialog view={invite} jobTitle={data.jobTitle} />,
      }}
    />
  );
}

export function Matches({ data }: { data: MatchData | 'noGuide' }) {
  if (data === 'noGuide') return <MatchList state={{ status: 'noGuide' }} />;
  // Keyed by job: another job's list starts with its own switches, selection and one automatic start.
  return <Ready key={data.jobId} data={data} />;
}
