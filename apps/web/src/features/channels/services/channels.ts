'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { FeatureLock } from '@/features/shell/domain/featureLock';
import { featureLock } from '@/server/features';
import { getIntake } from '@/server/intake';
import { jobAddedTo } from '@/server/reachJob';
import { workspaceAction } from '@/server/workspace';
import { MAX_ADD } from '../domain/channels.ts';

// The job page's channel commands (AIV-P2-167, AIV-P2-168, AIV-P2-170, AIV-P2-172): admins and recruiters
// (`candidate.create`), and intake checks the job, audits last and refuses the rest. The wording key is the server's,
// never the browser's.

const CHANNEL_WORDING_KEY = 'channels.rightToProcess.v1';
const refresh = (jobId: string) => revalidatePath(`/app/jobs/${jobId}/import`);

export const turnOnApiChannel = workspaceAction(
  'candidate.create',
  async (ctx, { jobId }): Promise<FeatureLock | void> => {
    // AIV-P5-043: after `candidate.create`; turning it off always works.
    const lock = await featureLock(ctx, 'api.access');
    if (lock) return lock;
    await getIntake().setChannel(ctx, {
      jobId,
      channel: 'api',
      enabled: true,
      rightToProcessConfirmed: true,
      wordingKey: CHANNEL_WORDING_KEY,
    });
    refresh(jobId);
  },
  { input: z.object({ jobId: z.uuid(), rightToProcessConfirmed: z.literal(true) }), resource: jobAddedTo },
);

export const turnOffApiChannel = workspaceAction(
  'candidate.create',
  async (ctx, { jobId }): Promise<void> => {
    await getIntake().setChannel(ctx, { jobId, channel: 'api', enabled: false });
    refresh(jobId);
  },
  { input: z.object({ jobId: z.uuid() }), resource: jobAddedTo },
);

export const dismissArrival = workspaceAction(
  'candidate.create',
  async (ctx, input): Promise<void> => {
    await getIntake().dismissArrival(ctx, input);
    refresh(input.jobId);
  },
  { input: z.object({ jobId: z.uuid(), arrivalId: z.uuid() }), resource: jobAddedTo },
);

export const addWaitingArrivals = workspaceAction(
  'candidate.create',
  async (ctx, input): Promise<void> => {
    await getIntake().addWaiting(ctx, input);
    refresh(input.jobId);
  },
  { input: z.object({ jobId: z.uuid(), arrivalIds: z.array(z.uuid()).min(1).max(MAX_ADD) }), resource: jobAddedTo },
);
