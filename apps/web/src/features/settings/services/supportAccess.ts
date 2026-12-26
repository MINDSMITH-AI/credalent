'use server';

import { SupportAccessError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getSupportAccess } from '@/server/supportAccess';
import { workspaceAction } from '@/server/workspace';

// The admin's answers to a support access request (AIV-P5-060). Each is admin-only, so it needs a fresh second factor
// (AIV-P1-396): without one the action signs them in again. Another workspace's request is not found.

const input = { input: z.object({ id: z.uuid() }) };

async function step(work: () => Promise<void>): Promise<{ error?: string }> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof SupportAccessError)) throw error;
    if (error.code === 'not_found') notFound();
    return { error: error.code };
  }
  // The banner is in the shell, so every page of the app is read again.
  revalidatePath('/app', 'layout');
  return {};
}

export const approveSupportAccess = workspaceAction(
  'support_access.approve',
  (ctx, { id }) => step(() => getSupportAccess().member.approve(ctx, id)),
  input,
);

export const refuseSupportAccess = workspaceAction(
  'support_access.stop',
  (ctx, { id }) => step(() => getSupportAccess().member.refuse(ctx, id)),
  input,
);

export const endSupportAccess = workspaceAction(
  'support_access.stop',
  (ctx, { id }) => step(() => getSupportAccess().member.end(ctx, id)),
  input,
);
