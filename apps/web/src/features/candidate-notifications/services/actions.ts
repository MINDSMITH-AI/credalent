'use server';

import { log } from '@credalent/observability';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { askAsMe, clearMyNotification, markMyNotificationsRead } from '@/server/candidateNotifications';
import { setMyEmailChoice } from '@/server/candidateMutes';
import { candidateSite } from '@/server/flags';
import { sessionEntry } from '@/server/publicEntry';
import { choiceInput, idInput, questionInput, type ActionResult, type AskResult } from '../domain/notifications.ts';

// The notifications page's actions (AIV-P2-193, AIV-P2-194). Each is closed in the pilot before any input is read, acts
// for the candidate session's account only, and logs the error's type alone (AGENTS.md 1.2).
const failed = (area: string, error: unknown) =>
  log.error({ area, 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');

async function act(userId: string | null, work: (userId: string) => Promise<unknown>): Promise<ActionResult> {
  if (!userId) return 'failed';
  try {
    await work(userId);
    return 'ok';
  } catch (error) {
    failed('candidate-notifications', error);
    return 'failed';
  }
}

export const markAllRead = sessionEntry("marks only the signed-in candidate's own rows", async () => {
  candidateSite();
  return act(await getCandidateSessionUserId(), markMyNotificationsRead);
});

export const clearNotification = sessionEntry(
  "clears or restores a row only within the signed-in candidate's account",
  async (id: unknown, undo: boolean): Promise<ActionResult> => {
    candidateSite();
    const parsed = idInput.safeParse(id);
    if (!parsed.success) return 'failed';
    const session = await getCandidateSessionUserId();
    return act(session, (userId) => clearMyNotification(userId, parsed.data, undo === true));
  },
);

export const setEmailChoice = sessionEntry(
  "changes only the signed-in candidate's own email switches",
  async (input: unknown): Promise<ActionResult> => {
    candidateSite();
    const parsed = choiceInput.safeParse(input);
    if (!parsed.success) return 'failed';
    const session = await getCandidateSessionUserId();
    return act(session, (userId) => setMyEmailChoice(userId, parsed.data.subject, parsed.data.email));
  },
);

export const askQuestion = sessionEntry(
  "stores a question under the signed-in candidate's own account",
  async (input: unknown): Promise<AskResult> => {
    // SAFETY: mutation check: this guard removed -> "every action answers not found while the pilot runs" failed
    candidateSite();
    const parsed = questionInput.safeParse(input);
    const userId = await getCandidateSessionUserId();
    if (!parsed.success || !userId) return { state: 'failed' };
    try {
      const asked = await askAsMe(userId, parsed.data);
      return 'retryAt' in asked ? { state: 'limited', retryAt: asked.retryAt } : { state: 'sent' };
    } catch (error) {
      failed('candidate-question', error);
      return { state: 'failed' };
    }
  },
);
