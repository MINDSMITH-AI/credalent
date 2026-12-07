'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getInterviewJoin } from '@/server/interviews';
import { publicEntry } from '@/server/publicEntry';
import { consentSchema, type ConsentResult } from '../domain/consent.ts';
import { joinAllowed } from './limit.ts';
import { toJoinView } from './loadJoin.ts';

/**
 * The candidate's answers on a transcript, live tasks and extra time (AIV-P1-200). Next's server actions refuse a
 * cross-site post (their Origin check), so no cookie is needed. The answers, the token and the candidate reach no log
 * (AGENTS.md 1.2).
 */
export const recordConsent = publicEntry(
  "the link's token is the only credential: it records answers for its own interview only, in its workspace",
  async (input: unknown): Promise<ConsentResult> => {
    if (!(await joinAllowed())) return { status: 'limited' };
    const parsed = consentSchema.safeParse(input);
    if (!parsed.success) return { status: 'gone' };
    const { token, version, ...answers } = parsed.data;
    try {
      const saved = await getInterviewJoin().recordConsent(token, version, answers);
      return saved ? { status: 'saved', page: toJoinView(saved.page), taken: saved.taken } : { status: 'gone' };
    } catch (error) {
      unstable_rethrow(error);
      log.error(
        { area: 'interview-join', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'interview consent not recorded',
      );
      return { status: 'failed' };
    }
  },
);
