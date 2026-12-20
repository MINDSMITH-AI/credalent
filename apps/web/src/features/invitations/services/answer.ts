'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getInvitationPage } from '@/server/invitations';
import { publicEntry } from '@/server/publicEntry';
import { answerSchema, type AcceptView } from '../domain/invitation.ts';
import { inviteAllowed } from './limit.ts';

/** Null: the answer was not saved, and nothing changed. No token or name reaches a log (AGENTS.md 1.2). */
async function answer(input: unknown, how: 'accept' | 'decline'): Promise<AcceptView | null> {
  if (!(await inviteAllowed())) return { status: 'limited' };
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { status: 'gone' };
  try {
    const { token, consent } = parsed.data;
    const page = getInvitationPage();
    return how === 'accept' ? await page.accept(token, consent) : await page.decline(token);
  } catch (error) {
    unstable_rethrow(error);
    log.error(
      { area: 'invitations', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'invitation answer not saved',
    );
    return null;
  }
}

export const acceptInvite = publicEntry(
  "the link's token is the only credential: it adds only its own person to its own job, with their consent tick",
  async (input: unknown) => answer(input, 'accept'),
);

export const declineInvite = publicEntry(
  "the link's token is the only credential: it changes only that invitation's state",
  async (input: unknown) => answer(input, 'decline'),
);
