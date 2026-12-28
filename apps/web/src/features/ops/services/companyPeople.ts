'use server';

import { log } from '@credalent/observability';
import { WorkspaceError } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { platformOperator, resendCompanyInvitation, sendSignInHelp } from '@/server/operator';
import {
  resendInvitationSchema,
  signInHelpSchema,
  type PeopleSendError,
  type PeopleSendResult,
} from '../domain/companyPeople.ts';

// A company's people: the two sends (AIV-P2-204). Each checks the policy (Owner, Admin, Support; a 403 for anyone
// else), validates its input and calls server/operator, which checks it again. The member or invitation is looked for
// in the workspace the page is of, under that workspace's tenant policy: one of another workspace is not found.

async function sendOf(
  send: () => Promise<'sent' | Exclude<PeopleSendError, 'gone' | 'busy' | 'failed'>>,
): Promise<PeopleSendResult> {
  try {
    const result = await send();
    return result === 'sent' ? { ok: true } : { ok: false, error: result };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof WorkspaceError && (error.code === 'not_found' || error.code === 'invitation_invalid'))
      return { ok: false, error: 'gone' };
    // The name only: an error can quote an address (AGENTS.md 1.2).
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'people send failed');
    return { ok: false, error: 'failed' };
  }
}

/** "Help to sign in": one email with the sign-in page's address to a member of that workspace. */
export async function helpToSignInAction(input: unknown): Promise<PeopleSendResult> {
  await platformOperator('company.people');
  const parsed = signInHelpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'gone' };
  return sendOf(() => sendSignInHelp(parsed.data.workspaceId, parsed.data.userId));
}

/** "Send again": the invitation's new link goes to the invited address; the operator is given nothing of it. */
export async function resendCompanyInvitationAction(input: unknown): Promise<PeopleSendResult> {
  await platformOperator('company.people');
  const parsed = resendInvitationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'gone' };
  return sendOf(() => resendCompanyInvitation(parsed.data.workspaceId, parsed.data.invitationId));
}
