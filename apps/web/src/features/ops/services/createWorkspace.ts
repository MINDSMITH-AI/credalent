'use server';

import { WorkspaceError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { createWorkspaceForCustomer, newWorkspaceNameTaken, platformOperator } from '@/server/operator';
import { newWorkspaceSchema, type NewWorkspaceRequest } from '../domain/newWorkspace.ts';

/** The preview's check (AIV-P5-056): the input is valid and the name free. Writes nothing. Operators only. */
export async function previewNewWorkspace(request: NewWorkspaceRequest): Promise<{ taken: boolean }> {
  await platformOperator('workspaces.set_up');
  return { taken: await newWorkspaceNameTaken(newWorkspaceSchema.parse(request).name) };
}

/** Creates the workspace on trial and invites its admin. Operators only; anyone else gets a 403 and nothing is made. */
export async function createNewWorkspace(
  request: NewWorkspaceRequest,
): Promise<{ ok: true; link: string | null; emailed: boolean } | { ok: false; error: 'taken' }> {
  await platformOperator('workspaces.set_up');
  const input = newWorkspaceSchema.parse(request);
  try {
    const created = await createWorkspaceForCustomer(input);
    revalidatePath('/ops/workspaces');
    return { ok: true, ...created };
  } catch (error) {
    if (error instanceof WorkspaceError && error.code === 'name_taken') return { ok: false, error: 'taken' };
    throw error;
  }
}
