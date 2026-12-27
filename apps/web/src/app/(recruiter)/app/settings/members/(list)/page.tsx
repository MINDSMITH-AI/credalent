import { notFound } from 'next/navigation';
import { loadJoin } from '@/features/members/services/loadJoin.ts';
import { loadMembers, withLastActive } from '@/features/members/services/loadMembers.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { featureState } from '@/server/features';
import { outboundOn } from '@/server/notifications';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { screenMetadata } from '../../../Placeholder.tsx';
import { TeamClient } from './TeamClient.tsx';
import { TeamHeader } from '../TeamHeader.tsx';

export const generateMetadata = screenMetadata('team');

// "Team" (AIV-P2-208, R-Team.dc.html): everyone in the workspace, for the owner and admins. `loadMembers` authorises
// `member.invite`, as this folder's layout does above the loading state, so a recruiter, a hiring owner and an
// interviewer get a 403. Loading and error: this folder's.
export default async function TeamPage() {
  await requireScreen('team');
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const result = await inActiveWorkspace(async (ctx) => {
    const data = await loadMembers(ctx);
    const seats = await featureState(ctx, 'core.members');
    return { ...data, seats, join: await loadJoin(ctx) };
  });
  if (!result) notFound();
  const { workspace, seats, join } = result.value;
  return (
    <>
      <TeamHeader current="people" workspace={workspace} manages />
      <TeamClient
        rows={await withLastActive(result.value)}
        emails={outboundOn()}
        join={join}
        places={
          typeof seats.used === 'number' && typeof seats.limit === 'number'
            ? { used: seats.used, limit: seats.limit }
            : null
        }
      />
    </>
  );
}
