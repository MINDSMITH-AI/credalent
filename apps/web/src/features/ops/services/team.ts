'use server';

import { OperatorError, type OperatorErrorCode } from '@credalent/ops';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import {
  changeOperatorRole,
  inviteOperators,
  pauseOperator,
  platformOperator,
  removeOperator,
  resendOperatorInvitation,
  signOutOperator,
  takeBackOperatorInvitation,
} from '@/server/operator';
import type { InvitationResult } from '../domain/team.ts';
import { inviteSchema, lastDayProblem, type InviteResult } from '../domain/teamInvite.ts';
import {
  changeRoleSchema,
  invitationIdSchema,
  operatorIdSchema,
  pauseSchema,
  removeSchema,
  type PersonError,
  type PersonResult,
} from '../domain/teamPerson.ts';

// The operator team's writes (AIV-P2-202, AIV-P2-203). Each checks the policy, validates its input with the feature's
// schema and calls server/operator, which checks the action the change needs; the team module then applies the team
// rules for the person who acts. A refusal by those rules is a 403; a refusal by the state of the team (two Owners,
// open work, an invitation already used) comes back as a value so the page can say that nothing changed.

// The team rules' refusals: who the caller is, never what they typed.
const FORBIDDEN: readonly OperatorErrorCode[] = [
  'role_refused',
  'owner_only',
  'self',
  'configured_owner',
  'second_person',
];
const PERSON_ERRORS: Partial<Record<OperatorErrorCode, PersonError>> = {
  two_owners: 'two_owners',
  unchanged: 'unchanged',
  not_found: 'gone',
  receiver_gone: 'receiver_gone',
  hand_over_first: 'hand_over_first',
};

/** The team module's refusal as the page's word for it; 403 for a refusal by the team rules; null for anything else. */
function refusal(error: unknown): OperatorErrorCode | null {
  unstable_rethrow(error);
  if (!(error instanceof OperatorError)) {
    // The name only: an error can quote an address (AGENTS.md 1.2).
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'team change failed');
    return null;
  }
  if (FORBIDDEN.includes(error.code)) forbidden();
  return error.code;
}

async function person(change: () => Promise<unknown>): Promise<PersonResult> {
  try {
    const waiting = (await change()) === 'waiting';
    revalidatePath('/ops', 'layout');
    return { ok: true, waiting };
  } catch (error) {
    const code = refusal(error);
    return { ok: false, error: (code && PERSON_ERRORS[code]) ?? 'failed' };
  }
}

/** "Send invitation" and "Ask a second person to agree" on the add-people preview. */
export async function inviteOperatorsAction(input: unknown): Promise<InviteResult> {
  await platformOperator('team.manage');
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'input' };
  if (parsed.data.lastDay && lastDayProblem(parsed.data.lastDay, new Date())) return { ok: false, error: 'past' };
  try {
    const invited = await inviteOperators(parsed.data);
    revalidatePath('/ops', 'layout');
    return invited === 'waiting' ? { ok: true, waiting: true } : { ok: true, waiting: false, people: invited };
  } catch (error) {
    return { ok: false, error: refusal(error) === 'already_on_team' ? 'on_team' : 'failed' };
  }
}

async function invitation(input: unknown, change: (invitationId: string) => Promise<InvitationResult | void>) {
  const { invitationId } = invitationIdSchema.parse(input);
  try {
    const result = (await change(invitationId)) ?? { ok: true as const, link: null };
    revalidatePath('/ops/team');
    return result;
  } catch (error) {
    return {
      ok: false as const,
      error: refusal(error) === 'invitation_invalid' ? ('gone' as const) : ('failed' as const),
    };
  }
}

/** "Send again": a new link, and the old one ends. */
export async function resendInvitationAction(input: unknown): Promise<InvitationResult> {
  await platformOperator('team.manage');
  return invitation(input, resendOperatorInvitation);
}

/** "Take back": the link stops working at once. */
export async function takeBackInvitationAction(input: unknown): Promise<InvitationResult> {
  await platformOperator('team.manage');
  return invitation(input, takeBackOperatorInvitation);
}

/** "Save the change" on a person's role. */
export async function changeRoleAction(input: unknown): Promise<PersonResult> {
  await platformOperator('team.manage');
  const { operatorId, role } = changeRoleSchema.parse(input);
  return person(() => changeOperatorRole(operatorId, role));
}

/** "Pause access" and "Resume access". */
export async function pauseAction(input: unknown): Promise<PersonResult> {
  await platformOperator('team.manage');
  const { operatorId, paused } = pauseSchema.parse(input);
  return person(() => pauseOperator(operatorId, paused));
}

/** "Sign out everywhere". */
export async function signOutAction(input: unknown): Promise<PersonResult> {
  await platformOperator('team.manage');
  const { operatorId } = operatorIdSchema.parse(input);
  return person(() => signOutOperator(operatorId));
}

/** "Remove from team" and "Hand over and remove". */
export async function removeAction(input: unknown): Promise<PersonResult> {
  await platformOperator('team.manage');
  const { operatorId, toUserId } = removeSchema.parse(input);
  return person(() => removeOperator(operatorId, toUserId));
}
