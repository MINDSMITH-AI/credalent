'use server';

import { revalidatePath } from 'next/cache';
import { getCorrections } from '@/server/privacyRequests';
import { workspaceAction } from '@/server/workspace';
import { correctionDoneInput } from '../domain/corrections.ts';

// "Mark done" on a candidate's correction request (AIV-P5-061). Admins only; another workspace's request is `gone`.

export const markCorrectionDone = workspaceAction(
  'candidate.correct',
  async (ctx, { requestId, note }) => {
    const result = await getCorrections().markCorrectionDone(ctx, requestId, note);
    if (result === 'done') revalidatePath('/app/settings/data-requests');
    return result;
  },
  { input: correctionDoneInput },
);
