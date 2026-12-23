import 'server-only';
import { defaultLocale, formatDateTime } from '@credalent/i18n';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { featureState } from '@/server/features';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import type { ChannelsData, ReviewRow } from '../domain/channels.ts';

/** The job's channels and Needs review list; intake refuses anyone but an admin or recruiter. Null with no workspace. */
export async function loadChannels(jobId: string): Promise<ChannelsData | null> {
  const channels = await inActiveWorkspace(async (ctx) => ({
    // Intake authorises the member first.
    ...(await getIntake().jobChannels(ctx, jobId)),
    apiLocked: (await featureState(ctx, 'api.access')).lock !== null,
  }));
  if (!channels) return null;
  return {
    apiOn: channels.value.on.includes('api'),
    apiLocked: channels.value.apiLocked,
    capReached: channels.value.capReached,
    review: await loadReview(jobId),
  };
}

/** In a transaction of its own, so a list that cannot be read leaves the rest of the page. */
async function loadReview(jobId: string): Promise<ReviewRow[] | null> {
  try {
    const found = await inActiveWorkspace(async (ctx) => {
      const zone = await workspaceTimeZone(ctx);
      return (await getIntake().listNeedsReview(ctx, jobId)).map((item) => ({
        id: item.arrivalId,
        fileName: item.fileName,
        fileType: item.fileType,
        channel: item.channel,
        arrived: formatDateTime(item.receivedAt, defaultLocale, zone),
        reason: item.reason,
        addable: item.addable,
        blockedByOff: item.blockedByOff,
      }));
    });
    return found?.value ?? [];
  } catch (error) {
    unstable_rethrow(error);
    // The type only: an error can carry a value (AGENTS.md 1.2).
    log.warn(
      { area: 'intake', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'needs review not read',
    );
    return null;
  }
}
