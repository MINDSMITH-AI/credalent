'use server';

import { log } from '@credalent/observability';
import { SupportAccessError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  askSupportAccess,
  askSupportAccessFromRequest,
  platformOperator,
  takeBackSupportAccess,
} from '@/server/operator';
import { askAccessSchema, askFromRequestSchema, type AccessResult } from '../domain/supportAccess.ts';

// The console's side of support access (AIV-P5-060): only operators whose role may look inside (ADR-029 point 6).
// The operator comes from the session; the reason is never logged.

async function change(work: () => Promise<void>): Promise<AccessResult> {
  try {
    await work();
  } catch (error) {
    if (error instanceof SupportAccessError)
      return {
        error:
          error.code === 'reason_required' ||
          error.code === 'already_open' ||
          error.code === 'not_open' ||
          error.code === 'not_available' ||
          error.code === 'no_admin'
            ? error.code
            : 'failed',
      };
    log.warn(
      { area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'support access change failed',
    );
    return { error: 'failed' };
  }
  revalidatePath('/ops', 'layout');
  return {};
}

export async function askAccess(input: { workspaceId: string; reason: string }): Promise<AccessResult> {
  await platformOperator('workspace.look_inside');
  const parsed = askAccessSchema.safeParse(input);
  if (!parsed.success) return { error: 'reason_required' };
  return change(() => askSupportAccess(parsed.data.workspaceId, parsed.data.reason));
}

export async function askAccessFromRequest(input: { requestId: string; reason: string }): Promise<AccessResult> {
  await platformOperator('workspace.look_inside');
  const parsed = askFromRequestSchema.safeParse(input);
  if (!parsed.success) return { error: 'reason_required' };
  return change(() => askSupportAccessFromRequest(parsed.data.requestId, parsed.data.reason));
}

export async function takeBackAccess(workspaceId: string): Promise<AccessResult> {
  await platformOperator('workspace.look_inside');
  const id = z.uuid().safeParse(workspaceId);
  if (!id.success) return { error: 'not_open' };
  return change(() => takeBackSupportAccess(id.data));
}
