'use server';

import { SubscriptionError } from '@credalent/billing';
import { log } from '@credalent/observability';
import { WorkspaceError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { changeCompanyOwner, giveMorePlaces, platformOperator, previewMorePlaces } from '@/server/operator';
import {
  changeOwnerSchema,
  givePlacesSchema,
  previewPlacesSchema,
  type OwnerRefusal,
  type OwnerResult,
  type PlacesGiven,
  type PlacesPreview,
  type PlacesResult,
} from '../domain/company.ts';

// A company's places and its owner, from its people page (AIV-P2-205). Each action checks the policy (a 403 for a role
// that may not), validates its input and calls server/operator, which checks again and decides whether the change is
// applied or only asked of a second person. An expected refusal comes back as its word; nothing else is told.

/** The name only: an error can quote a reason or an address (AGENTS.md 1.2). */
const failed = (error: unknown) =>
  log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'company change failed');

async function places<T>(work: () => Promise<T>): Promise<PlacesResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof SubscriptionError) return { ok: false, error: error.code, seats: error.seatsInUse };
    failed(error);
    return { ok: false, error: 'failed' };
  }
}

/** What giving the company this many places would do. Writes nothing. */
export async function previewPlacesAction(input: unknown): Promise<PlacesResult<PlacesPreview>> {
  await platformOperator('places.give');
  const parsed = previewPlacesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'members_invalid' };
  return places(() => previewMorePlaces(parsed.data.workspaceId, parsed.data.members));
}

/** "Save 12 places": given at once by an operator Owner, asked of a second person by an Admin. */
export async function givePlacesAction(input: unknown): Promise<PlacesResult<PlacesGiven>> {
  await platformOperator('places.give');
  const parsed = givePlacesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'reason_required' };
  const result = await places(async () => ((await giveMorePlaces(parsed.data)) === 'waiting' ? 'waiting' : 'given'));
  // 'layout': the people page shows the places, and the home lists a request that waits.
  if (result.ok) revalidatePath('/ops', 'layout');
  return result;
}

const OWNER_REFUSALS: readonly string[] = [
  'status_conflict',
  'no_owner',
  'not_admin',
  'undo_open',
  'owner_change_waiting',
  'owner_not_told',
  'reason_required',
  'not_found',
] satisfies (OwnerRefusal | 'not_found')[];

/** "Ask a second person": nothing changes until a second operator Owner agrees. */
export async function askOwnerChangeAction(input: unknown): Promise<OwnerResult> {
  await platformOperator('company.owner');
  const parsed = changeOwnerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'reason_required' };
  try {
    await changeCompanyOwner(parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof WorkspaceError && OWNER_REFUSALS.includes(error.code))
      return { ok: false, error: error.code as OwnerRefusal | 'not_found' };
    failed(error);
    return { ok: false, error: 'failed' };
  }
  revalidatePath('/ops', 'layout');
  return { ok: true };
}
